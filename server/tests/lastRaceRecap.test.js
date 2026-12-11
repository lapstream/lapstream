const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, resultRoute } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");

bootServer();

// `raceStore.getLastRaceRecap()` — the block published as `derived.lastRace` and rendered
// by the race recap overlay.
//
// The behaviour worth pinning is which heat it picks. "The last race" is a chronological
// question, not a running-order one: heats are ordered on `finishedAt`, which
// `recordRaceFinish` stamps from the ingest clock because a race frame states no finish time of
// its own. Running order (session, round, heat number) would answer differently the moment
// a round is run out of sequence, a re-fly is slotted in, or the next session is activated
// before the previous one's last heat is recapped — all of which happen at a club event.

const raceStore = require("../services/raceStore");
const { run } = require("../db/db");

const LAPS = {
  // Winner on best-3. Their 31.876 is their own best but NOT the fastest of the race.
  VYPER: [34.812, 32.104, 31.876, 33.402],
  // Sets the fastest lap of the event on lap 4, from second place.
  NITRO: [34.009, 34.55, 33.201, 31.402],
  // Lap 2 is a cut gate, typed in below as credited with no time; it would otherwise be
  // their best.
  DRIFT: [38.22, 30.9, 37.115],
};

let eventId;
let sessionOne;
let sessionTwo;
const heats = {};
const pilotIds = {};

const server = require("../index.js");

function makeHeat(sessionId, label, heatNumber) {
  return raceStore.createHeat({ eventId, sessionId, source: "feed", label, heatNumber }).id;
}

test("seed an event with two sessions and three heats", async () => {
  const eventRes = await request(server).post("/api/events").send({ name: "Recap Event" });
  eventId = eventRes.body.data.id;
  // Creating an event does not activate it. `getLastRaceRecap()` with no argument
  // resolves the active event, the same way getStandings does, so the feed only carries
  // a recap once this event is the one being run.
  await request(server).post(`/api/events/${eventId}/activate`);

  sessionOne = raceStore.listSessions(eventId)[0].id;
  sessionTwo = raceStore.createSession(eventId, { name: "Session 2", orderNumber: 2 }).id;
  assert.ok(sessionTwo, "second session was created");

  heats.early = await makeHeat(sessionOne, "Q-1", 1);
  // Later in the running order (session 2) but finished first in wall-clock terms.
  heats.laterInOrder = await makeHeat(sessionTwo, "F-1", 1);
  // Earlier in the running order (session 1) but the last one actually flown.
  heats.lastFlown = await makeHeat(sessionOne, "Q-2", 2);
  // Still running: no finish stamp, so it must exclude itself.
  heats.running = await makeHeat(sessionTwo, "F-2", 2);

  for (const name of Object.keys(LAPS)) {
    const pilot = await request(server).post("/api/pilots").send({ name, code: name.slice(0, 3) });
    pilotIds[name] = pilot.body.data.id;
  }
});

test("seed laps, results and the typed-in fix", async () => {
  for (const [name, laps] of Object.entries(LAPS)) {
    laps.forEach((lapTime, idx) =>
      run(
        `INSERT INTO laps (pilotId, heatId, lapTime, lapNumber)
         VALUES (@pilotId, @heatId, @lapTime, @lapNumber)`,
        {
          pilotId: pilotIds[name],
          heatId: heats.lastFlown,
          lapTime,
          lapNumber: idx + 1,
        }
      )
    );
    run(
      `INSERT INTO results (pilotId, heatId, totalTime, bestLap, scoredLaps)
       VALUES (@pilotId, @heatId, @totalTime, @bestLap, @scoredLaps)`,
      {
        pilotId: pilotIds[name],
        heatId: heats.lastFlown,
        totalTime: laps.reduce((a, b) => a + b, 0),
        bestLap: Math.min(...laps),
        scoredLaps: laps.length,
      }
    );
  }

  // A lap on the heat that finished FIRST, so the event-wide best-lap query has something
  // outside the recapped heat to consider.
  run(
    `INSERT INTO laps (pilotId, heatId, lapTime, lapNumber)
     VALUES (@pilotId, @heatId, 33.5, 1)`,
    { pilotId: pilotIds.VYPER, heatId: heats.laterInOrder }
  );

  // Finish stamps, deliberately out of program order.
  const stamps = {
    [heats.laterInOrder]: "2026-09-07T10:00:00.000Z",
    [heats.early]: "2026-09-07T10:30:00.000Z",
    [heats.lastFlown]: "2026-09-07T11:00:00.000Z",
  };
  Object.entries(stamps).forEach(([id, finishedAt]) =>
    run("UPDATE heats SET finishedAt = @finishedAt WHERE id = @id", { id: Number(id), finishedAt })
  );

  // Drift's lap 2 is typed in as credited with no time. It is the quickest time in the whole
  // event, which is the point: a cut gate reads as a blinding lap, so this is the exact shape
  // that catches an event-best query reading the wrong laps. A typed-in result belongs to the
  // race of the format the race fills, so the event gets one first.
  formatWithRaces(raceStore, eventId, sessionOne, [heats.lastFlown]);
  const res = await request(server)
    .put(resultRoute(heats.lastFlown))
    .send({
      results: Object.entries(LAPS).map(([name, laps]) => ({
        pilotId: pilotIds[name],
        laps: name === "DRIFT" ? laps.map((t, idx) => (idx === 1 ? null : t)) : laps,
      })),
    });
  assert.strictEqual(res.status, 200, "the typed-in result was saved");
});

test("picks the chronologically last finished heat, across session boundaries", () => {
  const recap = raceStore.getLastRaceRecap(eventId);
  assert.ok(recap, "a recap was produced");
  assert.strictEqual(recap.heatId, heats.lastFlown);
  assert.strictEqual(recap.name, "Q-2", "named by the label its timing sent");
  // Session 2's F-1 sits later in the program but finished an hour earlier.
  assert.strictEqual(recap.sessionId, sessionOne);
});

test("a running heat is never recapped", () => {
  const recap = raceStore.getLastRaceRecap(eventId);
  assert.notStrictEqual(recap.heatId, heats.running, "the unfinished heat was excluded");
  assert.strictEqual(raceStore.getLastFinishedHeatId(eventId), heats.lastFlown);
});

// The heat the board's "+4 places" is measured against. Between heats there is no live
// heat -- a staged heat has no laps and no green flag -- so it falls back to the last one
// to finish, which is what keeps that heat's movement up until the next heat starts.
test("the movement heat is the running heat, else the last to finish", () => {
  assert.strictEqual(raceStore.getMovementHeatId(heats.running, eventId), heats.running);
  assert.strictEqual(raceStore.getMovementHeatId(null, eventId), heats.lastFlown);
});

test("the block is pre-formatted and pre-ranked", () => {
  const recap = raceStore.getLastRaceRecap(eventId);

  assert.strictEqual(recap.rankingMode, "consecutive");
  assert.strictEqual(recap.scoringLabel, "Best 3 consecutive");

  const positions = recap.pilots.map((p) => p.position);
  assert.deepStrictEqual(positions, [1, 2, 3], "ranked and positioned by the server");

  const leader = recap.pilots[0];
  assert.strictEqual(leader.gapMs, null, "P1 has no gap to itself");
  assert.strictEqual(leader.gapDisplay, null);

  const second = recap.pilots[1];
  assert.ok(second.gapMs > 0, "gap is a magnitude");
  assert.match(second.gapDisplay, /^\+\d+\.\d{3}$/, "gap carries its own leading +");
  assert.match(leader.scoringDisplay, /^\d+[:.]/, "scoring figure is a formatted string");
});

test("the fastest lap of the race is named, and is not the winner", () => {
  const recap = raceStore.getLastRaceRecap(eventId);
  assert.strictEqual(recap.fastestLap.name, "NITRO");
  assert.strictEqual(recap.fastestLap.lapNumber, 4);
  assert.strictEqual(recap.fastestLap.display, "31.402");
  assert.notStrictEqual(
    recap.fastestLap.pilotId,
    recap.pilots[0].pilotId,
    "the winner did not set it — the case the callout exists for"
  );
});

test("every lap carries a status the overlay does not have to work out", () => {
  const recap = raceStore.getLastRaceRecap(eventId);
  const byName = Object.fromEntries(recap.pilots.map((p) => [p.name, p]));

  const nitro = byName.NITRO.laps.find((l) => l.lapNumber === 4);
  assert.strictEqual(nitro.status, "event-record", "the event's fastest lap");

  const vyper = byName.VYPER.laps.find((l) => l.lapNumber === 3);
  assert.strictEqual(vyper.status, "regular", "their own best, but not the record");

  // The heat map: every timed lap of the race ranked together, in fifths. Of the ten timed
  // laps, 31.876 is the second quickest, 34.812 the eighth and 38.220 the slowest.
  assert.strictEqual(vyper.lapBand, 1);
  assert.strictEqual(byName.VYPER.laps.find((l) => l.lapNumber === 1).lapBand, 4);
  assert.strictEqual(byName.DRIFT.laps.find((l) => l.lapNumber === 1).lapBand, 5);
  assert.strictEqual(byName.NITRO.laps.find((l) => l.lapNumber === 4).lapBand, 1, "the record is in band 1 too");

  // The scoring window is marked on the laps it is made of, so a graphic can bracket them.
  const window = byName.VYPER.laps.filter((l) => l.inScoringWindow);
  assert.strictEqual(window.length, 3, "three laps make a best-3 window");
});

test("a lap typed in with no time stays visible, and stops being anybody's best", () => {
  const recap = raceStore.getLastRaceRecap(eventId);
  const drift = recap.pilots.find((p) => p.name === "DRIFT");

  const credited = drift.laps.find((l) => l.lapNumber === 2);
  assert.ok(credited, "the lap is still published rather than vanishing");
  assert.strictEqual(credited.timed, false);
  assert.strictEqual(credited.ms, null);
  assert.strictEqual(credited.lapBand, null, "no time, so no place on the heat map");

  assert.notStrictEqual(drift.bestLapMs, 30900, "the cut-gate time is not their best");
  assert.strictEqual(
    recap.fastestLap.name,
    "NITRO",
    "nor does it take the race's fastest lap from the pilot who really set it"
  );
});

test("no finished heat means no board at all", async () => {
  const other = await request(server).post("/api/events").send({ name: "Empty Event" });
  assert.strictEqual(
    raceStore.getLastRaceRecap(other.body.data.id),
    null,
    "renders nothing before the first race of an event, rather than an empty frame"
  );
});

// The wiring, not just the builder. `derived.lastRace` is published from the same
// database-sourced path as the boards and the records, so the result typed in during
// seeding -- which calls publishStandings -- is what puts it on the feed here.
test("the recap reaches the feed as derived.lastRace", async () => {
  const res = await request(server).get("/api/feed");
  const lastRace = res.body.data?.derived?.lastRace;

  assert.ok(lastRace, "the feed carries the block");
  assert.strictEqual(lastRace.heatId, heats.lastFlown);
  assert.strictEqual(lastRace.pilots.length, 3);
  assert.strictEqual(lastRace.fastestLap.name, "NITRO");
  // Ready to render: the overlay reads strings, not milliseconds it has to format.
  assert.strictEqual(typeof lastRace.pilots[0].scoringDisplay, "string");
  assert.strictEqual(typeof lastRace.scoringLabel, "string");
});

// The standing on the board the heat counted towards, which is what a QUALIFYING heat is
// actually for.
//
// A pilot's rank inside a consecutive heat depends largely on who they were drawn against,
// so it says little on its own; where the heat leaves them in qualifying says everything.
// The recap carries both, and the overlay shows the second only in that format -- a
// heads-up final is its own result.
test("each pilot carries where the heat leaves them on the board it counted towards", () => {
  assert.ok(
    raceStore.getLastRaceRecap(eventId).pilots.every((p) => p.boardPosition === null && p.placesGained === null),
    "with no format yet, a heat counts towards no board"
  );

  formatWithRaces(raceStore, eventId, sessionOne, [heats.lastFlown]);
  const alone = raceStore.getLastRaceRecap(eventId);
  assert.ok(alone.pilots.every((p) => p.boardPosition === null), "the group's only race: its board is the race");
  assert.strictEqual(alone.roundEnd, null, "the group's only race is no board of its own to tell");

  // With another race in the group, each pilot who set a window arrived on the board with this
  // one.
  formatWithRaces(raceStore, eventId, sessionOne, [heats.lastFlown, heats.early]);
  assert.deepStrictEqual(
    raceStore.getLastRaceRecap(eventId).pilots.map((p) => [p.name, p.boardPosition, p.placesGained, p.enteredBoard]),
    [
      ["VYPER", 1, null, true],
      ["NITRO", 2, null, true],
      ["DRIFT", 3, null, false],
    ]
  );
});

test("a heat that set the pilot's best window of the event is flagged", () => {
  const recap = raceStore.getLastRaceRecap(eventId);
  const byName = Object.fromEntries(recap.pilots.map((p) => [p.name, p]));

  // Their only window is the one they set here, so this heat is their event best.
  assert.strictEqual(byName.VYPER.isPersonalBest, true);
  assert.strictEqual(byName.NITRO.isPersonalBest, true);

  // Drift has no window at all -- the void leaves them two timed laps against a
  // best-of-three format -- so there is nothing for the flag to be true about.
  assert.strictEqual(byName.DRIFT.scoringMs, null, "no valid window");
  assert.strictEqual(
    byName.DRIFT.isPersonalBest,
    false,
    "a pilot with no window never claims a personal best"
  );
});

test("a later, slower heat does not claim a personal best", async () => {
  const heat2 = await makeHeat(sessionOne, "Q-3", 3);
  // Same pilots, comfortably slower: their event best still belongs to the earlier heat.
  for (const [name, laps] of Object.entries(LAPS)) {
    laps.forEach((lapTime, idx) =>
      run(
        `INSERT INTO laps (pilotId, heatId, lapTime, lapNumber)
         VALUES (@pilotId, @heatId, @lapTime, @lapNumber)`,
        {
          pilotId: pilotIds[name],
          heatId: heat2,
          lapTime: lapTime + 5,
          lapNumber: idx + 1,
        }
      )
    );
  }
  run("UPDATE heats SET finishedAt = @f WHERE id = @id", {
    id: heat2,
    f: "2026-09-07T12:00:00.000Z",
  });
  raceStore.fillSlot(eventId, "group:2:0", heat2);

  const recap = raceStore.getLastRaceRecap(eventId);
  const byName = Object.fromEntries(recap.pilots.map((p) => [p.name, p]));
  assert.strictEqual(recap.heatId, heat2, "the newer heat is the one recapped");

  assert.strictEqual(byName.VYPER.isPersonalBest, false, "slower than their earlier window");
  assert.strictEqual(byName.NITRO.isPersonalBest, false, "likewise");

  // Drift is the exception and worth pinning: their first heat produced no window at all,
  // so this slower one is nonetheless the best they have.
  assert.strictEqual(byName.DRIFT.isPersonalBest, true, "their first valid window");
  // Measured on this heat: the earlier windows still stand, and Drift arrives behind them.
  assert.deepStrictEqual(
    [byName.VYPER, byName.NITRO, byName.DRIFT].map((p) => [p.boardPosition, p.placesGained, p.enteredBoard]),
    [
      [1, 0, false],
      [2, 0, false],
      [3, null, true],
    ]
  );
  // The round's only race, so it ends round 2, with the board it leaves and the round's movement.
  assert.deepStrictEqual(
    [recap.roundEnd.round, recap.roundEnd.rows.map((row) => [row.name, row.position, row.placesGained, row.enteredBoard])],
    [
      2,
      [
        ["VYPER", 1, 0, false],
        ["NITRO", 2, 0, false],
        ["DRIFT", 3, null, true],
      ],
    ]
  );
});

// A race in no slot has no ranking (docs/design/format-graph.md), so it has nothing to recap: the
// board keeps the last race in a slot rather than show one it can't rank.
test("a race in no slot is never recapped", async () => {
  const shown = raceStore.getLastRaceRecap(eventId).heatId;
  const loose = await makeHeat(sessionOne, "Q-4", 4);
  run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, 33.1, 1)", { pilotId: pilotIds.VYPER, heatId: loose });
  run("UPDATE heats SET finishedAt = @f WHERE id = @id", { id: loose, f: "2026-09-07T13:00:00.000Z" });
  assert.strictEqual(raceStore.getLastFinishedHeatId(eventId), loose, "it is the last race to finish");

  assert.strictEqual(raceStore.getLastRaceRecap(eventId).heatId, shown, "the recap stays on the last race in a slot");
});
