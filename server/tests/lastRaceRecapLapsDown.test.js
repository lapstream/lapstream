const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();

// The recap's gap to the winner in a heads-up race, for a pilot who did not complete the
// winner's laps. Their total time is SHORTER than the winner's, so a time gap comes out
// negative -- the D1 final (13 Sep 2026) put "+null" on air for exactly this shape.

const raceStore = require("../services/raceStore");
const { run } = require("../db/db");
const { formatWithRaces } = require("./formatFixture");

const LAPS = {
  WINNER: [33.1, 32.2, 32.3],
  SECOND: [40.0, 55.1, 55.0],
  // Two laps of three: a total well under the winner's.
  SHORT: [35.0, 33.7],
  // Crashed out on the start: no laps, no time.
  DNS: [],
};

let eventId;

test("seed a race-scored heat with a pilot a lap down", async () => {
  const eventRes = await request(server).post("/api/events").send({ name: "Laps Down Event" });
  eventId = eventRes.body.data.id;
  await request(server).post(`/api/events/${eventId}/activate`);

  const sessions = await request(server).get(`/api/sessions?eventId=${eventId}`);
  const sessionId = sessions.body.data[0].id;

  const heat = await request(server)
    .post("/api/heats")
    .send({ eventId, sessionId, source: "feed", label: "D1 Mains", heatNumber: 1 });
  const heatId = heat.body.data.id;
  formatWithRaces(raceStore, eventId, sessionId, [heatId], { rankingMode: "race_result", raceDistance: 3 });

  for (const [name, laps] of Object.entries(LAPS)) {
    const pilot = await request(server).post("/api/pilots").send({ name, code: name.slice(0, 3) });
    const pilotId = pilot.body.data.id;
    laps.forEach((lapTime, idx) =>
      run(
        `INSERT INTO laps (pilotId, heatId, lapTime, lapNumber)
         VALUES (@pilotId, @heatId, @lapTime, @lapNumber)`,
        { pilotId, heatId, lapTime, lapNumber: idx + 1 }
      )
    );
    run(
      `INSERT INTO results (pilotId, heatId, totalTime, bestLap, scoredLaps)
       VALUES (@pilotId, @heatId, @totalTime, @bestLap, @scoredLaps)`,
      {
        pilotId,
        heatId,
        totalTime: laps.reduce((a, b) => a + b, 0),
        bestLap: laps.length ? Math.min(...laps) : null,
        scoredLaps: laps.length,
      }
    );
  }
  run("UPDATE heats SET finishedAt = @finishedAt WHERE id = @heatId", {
    heatId,
    finishedAt: "2026-09-13T11:23:26.257Z",
  });
});

test("a pilot laps down is behind by laps, never by a negative time", () => {
  const recap = raceStore.getLastRaceRecap(eventId);
  const byName = Object.fromEntries(recap.pilots.map((p) => [p.name, p]));

  assert.deepStrictEqual(
    recap.pilots.map((p) => p.name),
    ["WINNER", "SECOND", "SHORT", "DNS"],
    "laps outrank time"
  );

  assert.strictEqual(byName.SECOND.lapsDown, 0);
  assert.match(byName.SECOND.gapDisplay, /^\+\d+\.\d{3}$/, "a finisher keeps a time gap");

  assert.strictEqual(byName.SHORT.lapsDown, 1);
  assert.strictEqual(byName.SHORT.gapMs, null, "no time gap for a pilot laps down");
  assert.strictEqual(byName.SHORT.gapDisplay, "+1 lap");

  assert.strictEqual(byName.DNS.gapDisplay, null, "no time, no gap to state");

  recap.pilots.forEach((p) => {
    assert.ok(!String(p.gapDisplay).includes("+null"), `${p.name} never reads "+null"`);
  });
});
