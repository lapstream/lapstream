const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, resultRoute } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { run, query } = require("../db/db");

// A race's result over HTTP (routes/raceResults.js): every hand change is a typed-in result on
// the race, started from a copy of what it shows, and the feed's record is never changed
// (docs/design/slot-races.md).

// A finished race in its slot. Ace flew three timed laps; Bee two, and the race director
// credited a third with no time, so the feed's count for both is 3.
function creditedRace(name) {
  const event = raceStore.createEvent({ name });
  const session = raceStore.listSessions(event.id)[0];
  const heat = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: "Heat 1" });
  run("UPDATE heats SET finishedAt = '2026-11-09T12:00:00Z' WHERE id = @id", { id: heat.id });
  formatWithRaces(raceStore, event.id, session.id, [heat.id]);
  const ace = raceStore.createPilot({ name: `${name} Ace` });
  const bee = raceStore.createPilot({ name: `${name} Bee` });
  [
    [ace, [30, 31, 32], 1],
    [bee, [33, 34], 2],
  ].forEach(([pilot, laps, feedPosition]) => {
    laps.forEach((lapTime, i) =>
      run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, @lapTime, @lapNumber)", {
        pilotId: pilot.id,
        heatId: heat.id,
        lapTime,
        lapNumber: i + 1,
      })
    );
    run("INSERT INTO results (pilotId, heatId, scoredLaps, feedPosition) VALUES (@pilotId, @heatId, 3, @feedPosition)", {
      pilotId: pilot.id,
      heatId: heat.id,
      feedPosition,
    });
  });
  return { event, heat, ace, bee };
}

test("a typed-in result starts from a copy of what counts, so a one-lap fix changes that lap alone", async () => {
  const { heat, ace, bee } = creditedRace("Copy");
  const route = resultRoute(heat.id);
  const copy = (await request(server).get(`${route}/copy`)).body.data;
  assert.deepStrictEqual(
    copy.results,
    [
      { pilotId: ace.id, laps: [30, 31, 32], didNotStart: false },
      { pilotId: bee.id, laps: [33, 34, null], didNotStart: false },
    ],
    "the credited lap is in the copy, as a lap with no time"
  );

  copy.results[0].laps[1] = 30.5;
  const saved = await request(server).put(route).send(copy);
  assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
  const [typed] = raceStore.getHeatResults(heat.id).history;
  assert.strictEqual(typed.source, "manual");
  assert.deepStrictEqual(typed.changes, [{ name: ace.name, kind: "lap", lapNumber: 2, fromMs: 31000, toMs: 30500 }]);
  assert.deepStrictEqual(
    query("SELECT lapTime FROM laps WHERE heatId = @id AND pilotId = @pilotId ORDER BY lapNumber", { id: heat.id, pilotId: ace.id }).map((l) => l.lapTime),
    [30, 31, 32],
    "the feed's record is as it came"
  );
});

test("a typed-in race is typed over and restored, and has no timing feed to go back to", async () => {
  const event = raceStore.createEvent({ name: "Typed in" });
  const session = raceStore.listSessions(event.id)[0];
  const pilot = raceStore.createPilot({ name: "Typed in Ace" });
  const heat = raceStore.createHeat({ eventId: event.id, sessionId: session.id, source: "manual" });
  const first = raceStore.saveResultVersion(heat.id, { source: "manual", entries: [{ pilotId: pilot.id, laps: [{ lapTime: 30 }, { lapTime: 31 }] }] });
  const route = resultRoute(heat.id);

  const copy = await request(server).get(`${route}/copy`);
  assert.deepStrictEqual(copy.body.data.results, [{ pilotId: pilot.id, laps: [30, 31], didNotStart: false }]);
  const feed = await request(server).post(`${route}/use-feed`);
  assert.strictEqual(feed.status, 400);
  assert.match(feed.body.error.message, /timing feed has no record/);
  assert.ok(raceStore.getHeatResults(heat.id).history.every((entry) => entry.source === "manual"), "its history has no timing feed entry");

  assert.strictEqual((await request(server).put(route).send({ results: [{ pilotId: pilot.id, laps: [30, 30] }] })).status, 200);
  assert.notStrictEqual(raceStore.currentVersion(heat.id).id, first.versionId);
  assert.strictEqual((await request(server).post(`${route}/restore`).send({ versionId: first.versionId })).status, 200);
  assert.strictEqual(raceStore.currentVersion(heat.id).restoredFrom, first.versionId, "the first result counts again");
  const restored = await request(server).get(`${route}/copy`);
  assert.deepStrictEqual(restored.body.data.results, [{ pilotId: pilot.id, laps: [30, 31], didNotStart: false }]);
});

test("a race in no slot keeps its corrections, and they count nowhere", async () => {
  const { event, heat, ace } = creditedRace("Unslotted");
  run("DELETE FROM slot_races WHERE heatId = @id", { id: heat.id });
  const before = raceStore.getStandings(event.id).totalsByPilot[String(ace.id)];
  const saved = await request(server).put(resultRoute(heat.id)).send({ results: [{ pilotId: ace.id, laps: [25, 25, 25, 25] }] });
  assert.strictEqual(saved.status, 200, JSON.stringify(saved.body));
  assert.strictEqual(raceStore.getHeatResults(heat.id).results[0].laps, 4, "the race shows its correction");
  assert.deepStrictEqual(raceStore.getStandings(event.id).totalsByPilot[String(ace.id)], before, "and the event's figures don't take it");
});

test("a result is saved only on a race that exists", async () => {
  const { ace } = creditedRace("Refused");
  const typed = { results: [{ pilotId: ace.id, laps: [30] }] };
  assert.strictEqual((await request(server).put("/api/heats/999999/result").send(typed)).status, 404);
  assert.strictEqual((await request(server).put("/api/heats/nope/result").send(typed)).status, 400);
});
