const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { formatWithRaces } = require("./formatFixture");

// `GET /api/heats/:id/results` is the read path behind the Program page's results
// accordion, and the only place individual laps are exposed over HTTP.
//
// The case it exists for: the race director credits a pilot a lap the timing system
// missed. The feed reports that only as a bumped `Drivers[].Laps`, with no lap object and
// no time anywhere, so the endpoint has to report three laps and two times without
// pretending either number is wrong. Figures below are the officially published results
// for Bracket (Losers) 2-2 (30 Aug 2026).

const { run } = require("../db/db");

const LAPS = {
  SPIRALS: [28.969, 25.275, 25.726],
  BIGSPLASH: [30.09, 26.026, 25.736],
  // Lap 1 of 60.410 is two laps merged by a missed detection at the line; the RD credited the lap back.
  ZAP: [60.41, 25.576],
  MOXIE: [27.197, 66.236, 31.442],
};

let heatId;
const pilotIds = {};

test("seed a heat carrying a credited lap", async () => {
  const eventRes = await request(server).post("/api/events").send({ name: "Results Endpoint Event" });
  const eventId = eventRes.body.data.id;
  const sessions = await request(server).get(`/api/sessions?eventId=${eventId}`);
  const sessionId = sessions.body.data[0].id;

  const heat = await request(server)
    .post("/api/heats")
    .send({ eventId, sessionId, label: "Bracket (Losers) 2-2", heatNumber: 1 });
  heatId = heat.body.data.id;
  formatWithRaces(raceStore, eventId, sessionId, [heatId], { rankingMode: "race_result", raceDistance: 3 });

  for (const name of Object.keys(LAPS)) {
    const pilot = await request(server).post("/api/pilots").send({ name, code: name });
    pilotIds[name] = pilot.body.data.id;
    LAPS[name].forEach((lapTime, idx) =>
      run(
        `INSERT INTO laps (pilotId, heatId, lapTime, lapNumber)
         VALUES (@pilotId, @heatId, @lapTime, @lapNumber)`,
        { pilotId: pilotIds[name], heatId, lapTime, lapNumber: idx + 1 }
      )
    );
    run(
      `INSERT INTO results (pilotId, heatId, totalTime, bestLap, scoredLaps)
       VALUES (@pilotId, @heatId, @totalTime, @bestLap, 3)`,
      {
        pilotId: pilotIds[name],
        heatId,
        totalTime: LAPS[name].reduce((sum, t) => sum + t, 0),
        bestLap: Math.min(...LAPS[name]),
      }
    );
  }
  assert.ok(heatId);
});

test("results come back in official finishing order with the credited lap counted", async () => {
  const res = await request(server).get(`/api/heats/${heatId}/results`);
  assert.strictEqual(res.status, 200);
  const { results, format } = res.body.data;

  assert.strictEqual(format.rankingMode, "race_result");

  // Official: P1 3/1:19.970, P2 3/1:21.852, P3 3/1:25.986, P4 3/2:04.875.
  // ZAP is third on a credited third lap; counting the two lap rows alone would put ZAP fourth,
  // behind a pilot 39 seconds slower.
  assert.deepStrictEqual(
    results.map((r) => [r.position, r.name, r.laps, Number((r.totalTimeMs / 1000).toFixed(3))]),
    [
      [1, "SPIRALS", 3, 79.97],
      [2, "BIGSPLASH", 3, 81.852],
      [3, "ZAP", 3, 85.986],
      [4, "MOXIE", 3, 124.875],
    ]
  );
});

test("a credited lap counts for position and for nothing else", async () => {
  const res = await request(server).get(`/api/heats/${heatId}/results`);
  const zap = res.body.data.results.find((r) => r.name === "ZAP");

  assert.strictEqual(zap.laps, 3, "official count");
  assert.strictEqual(zap.lapsTimed, 2, "laps we hold a time for");
  assert.strictEqual(zap.lapsCredited, 3);
  assert.strictEqual(zap.discrepancy, "credited");
  assert.strictEqual(zap.lapList.length, 2, "no lap is invented to fill the gap");

  // Published average is 42.993 -- 85.986 over TWO timed laps, not three credited ones.
  assert.strictEqual(Number((zap.avgLapMs / 1000).toFixed(3)), 42.993);
  // Published fastest lap, which excludes the credited lap.
  assert.strictEqual(Number((zap.bestLapMs / 1000).toFixed(3)), 25.576);
  // "Top 3 Consecutive" is blank on the official table: two timed laps make no window.
  assert.strictEqual(zap.bestConsecMs, null);
  assert.deepStrictEqual(zap.bestConsecLapNumbers, []);

  // A pilot with three timed laps does get a window, and it names its laps.
  const spirals = res.body.data.results.find((r) => r.name === "SPIRALS");
  assert.strictEqual(Number((spirals.bestConsecMs / 1000).toFixed(3)), 79.97);
  assert.deepStrictEqual(spirals.bestConsecLapNumbers, [1, 2, 3]);
  assert.strictEqual(spirals.discrepancy, null);
});

test("the heat carries the mismatch count so the tree need not fetch every heat", async () => {
  const list = await request(server).get(`/api/heats/${heatId}`);
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.body.data.lapCountMismatches, 1, "one pilot's scored count disagrees with their laps");
});

test("a missing heat is a 404, not an empty result set", async () => {
  const res = await request(server).get("/api/heats/999999/results");
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.body.error.code, "NOT_FOUND");
});

test("'results' is not mistaken for a heat id", async () => {
  // /api/heats/:id/results is declared before /api/heats/:id; a non-numeric id on the
  // results route must be rejected rather than falling through to the list handler.
  const res = await request(server).get("/api/heats/notanid/results");
  assert.strictEqual(res.status, 400);
});
