const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, resultRoute } = require("./testHarness");
const { formatWithRaces, handDrawnFormat } = require("./formatFixture");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { run, query } = require("../db/db");

// A slot's result over HTTP (routes/slotResults.js): every hand change is a typed-in result on
// the slot, started from a copy of what counts, and the feed's record is never changed
// (docs/design/results-on-slots.md).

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

test("a slot a typed-in result filled alone is typed over and restored, and has no timing feed to go back to", async () => {
  const event = raceStore.createEvent({ name: "Typed alone" });
  const session = raceStore.listSessions(event.id)[0];
  const pilot = raceStore.createPilot({ name: "Typed alone Ace" });
  raceStore.saveFormatVersion(event.id, handDrawnFormat(session.id, [[pilot.id]]));
  const slot = { eventId: event.id, slotKey: "group:1:0" };
  const first = raceStore.saveResultVersion(slot, { source: "manual", entries: [{ pilotId: pilot.id, laps: [{ lapTime: 30 }, { lapTime: 31 }] }] });
  const route = `/api/events/${event.id}/format/slots/group:1:0/result`;

  const copy = await request(server).get(`${route}/copy`);
  assert.deepStrictEqual(copy.body.data.results, [{ pilotId: pilot.id, laps: [30, 31], didNotStart: false }]);
  const feed = await request(server).post(`${route}/use-feed`);
  assert.strictEqual(feed.status, 400);
  assert.match(feed.body.error.message, /timing feed has no record/);

  assert.strictEqual((await request(server).put(route).send({ results: [{ pilotId: pilot.id, laps: [30, 30] }] })).status, 200);
  assert.notStrictEqual(raceStore.currentVersion(slot).id, first.versionId);
  assert.strictEqual((await request(server).post(`${route}/restore`).send({ versionId: first.versionId })).status, 200);
  assert.strictEqual(raceStore.currentVersion(slot).restoredFrom, first.versionId, "the first result counts again");
  const restored = await request(server).get(`${route}/copy`);
  assert.deepStrictEqual(restored.body.data.results, [{ pilotId: pilot.id, laps: [30, 31], didNotStart: false }]);
});

test("a result is saved only on a race of the event's format", async () => {
  const { event, ace } = creditedRace("Refused");
  const typed = { results: [{ pilotId: ace.id, laps: [30] }] };
  const madeUp = await request(server).put(`/api/events/${event.id}/format/slots/nowhere:1:0/result`).send(typed);
  assert.strictEqual(madeUp.status, 400);
  assert.match(madeUp.body.error.message, /isn't a race of this event's format/);
  assert.strictEqual(raceStore.currentVersion({ eventId: event.id, slotKey: "nowhere:1:0" }), null, "nothing saved");
  assert.strictEqual((await request(server).put("/api/events/999999/format/slots/group:1:0/result").send(typed)).status, 404);
});
