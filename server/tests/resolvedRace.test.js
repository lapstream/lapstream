const test = require("node:test");
const assert = require("node:assert");
const { resolvedRaceOf } = require("../services/timing/resolvedRace");
const { TONE, at } = require("./madeUpRaceFixture");

// Race control's race as the resolved race the race ingest takes: its laps by the start type, its
// order, and who didn't start.

const seat = (pilotId, frequencyMhz) => ({ pilotId, callsign: `P${pilotId}`, name: `Pilot ${pilotId}`, number: String(pilotId), frequencyMhz });
const STAGED = {
  slotKey: "final:1:0",
  sessionId: 2,
  roundNumber: 1,
  heatInRound: 1,
  label: "A Final",
  className: "Open",
  seats: [seat(11, 5658), seat(12, 5732), seat(13, 5843)],
};
const passes = (...times) => times.map((atMs) => ({ atMs }));
// Pilot 11 crosses at 0:03, 0:33 and 1:03; pilot 12 at 0:04 and 0:36; pilot 13 never.
const SCORE = {
  pilots: [
    { pilotId: 11, passes: passes(at(0, 3), at(0, 33), at(1, 3)), finishedAtMs: null },
    { pilotId: 12, passes: passes(at(0, 4), at(0, 36)), finishedAtMs: null },
    { pilotId: 13, passes: [], finishedAtMs: null },
  ],
};
const status = (state) => ({ state, toneAtMs: TONE, score: SCORE });
const byPilot = (race) => Object.fromEntries(race.entrants.map((e) => [e.pilotId, e]));

test("a common start: lap 1 runs from the tone, the run from the grid in it", () => {
  const race = resolvedRaceOf({ staged: { ...STAGED, startType: "heads_up" }, status: status("racing"), heatId: 7 });
  assert.deepStrictEqual(race.race, {
    heatId: 7,
    sessionId: 2,
    slotKey: "final:1:0",
    roundNumber: 1,
    heatInRound: 1,
    label: "A Final",
    className: "Open",
    state: "racing",
    startedAtMs: TONE,
    timingPoints: [],
  });
  const { 11: first, 12: second } = byPilot(race);
  assert.deepStrictEqual(first.laps.map((lap) => lap.seconds), [33, 30]);
  assert.deepStrictEqual([first.scoredLaps, first.totalSeconds, first.startedAtMs], [2, 63, null]);
  assert.deepStrictEqual(second.laps.map((lap) => lap.seconds), [36]);
});

test("each from their own first crossing: lap 1 starts there, and so does their time", () => {
  const { 11: first, 12: second } = byPilot(resolvedRaceOf({ staged: { ...STAGED, startType: "lap_only" }, status: status("racing"), heatId: 7 }));
  assert.deepStrictEqual(first.laps.map((lap) => lap.seconds), [30, 30]);
  assert.deepStrictEqual([first.totalSeconds, first.startedAtMs], [60, at(0, 3)]);
  assert.deepStrictEqual([second.laps.map((lap) => lap.seconds), second.startedAtMs], [[32], at(0, 4)]);
});

test("the order is laps then who got there first; a pilot with no crossing didn't start once the race is over", () => {
  const racing = resolvedRaceOf({ staged: { ...STAGED, startType: "heads_up" }, status: status("racing"), heatId: 7 });
  assert.deepStrictEqual(racing.entrants.map((e) => [e.pilotId, e.position, e.didNotStart]), [
    [11, 1, false],
    [12, 2, false],
    [13, 3, false],
  ]);
  const ended = resolvedRaceOf({ staged: { ...STAGED, startType: "heads_up" }, status: status("ended"), heatId: 7 });
  assert.strictEqual(ended.race.state, "finished");
  assert.deepStrictEqual(byPilot(ended)[13], {
    pilotId: 13,
    callsign: "P13",
    name: "Pilot 13",
    number: "13",
    frequencyMhz: 5843,
    startedAtMs: null,
    scoredLaps: 0,
    totalSeconds: null,
    didNotStart: true,
    laps: [],
    speedTraps: [],
    pitStops: [],
    workingSplits: [],
    position: 3,
  });
});

test("a split timer can say where a pilot is while it works and has a timer slot for them, and after a silence once it has seen them again", () => {
  const split = (number, silences, { pilotIds = [11, 12, 13], seen = [] } = {}) => ({
    split: number,
    seats: pilotIds.map((pilotId) => ({ pilotId })),
    silences,
    score: { pilots: [{ pilotId: 11, passes: seen.map((atMs, idx) => ({ lap: idx + 1, atMs })) }] },
  });
  const silent = (fromMs, untilMs) => [{ fromMs, untilMs, stopped: false }];
  const splits = [
    split(1, [], { pilotIds: [12] }),
    split(2, silent(at(0, 20), null), { seen: [at(0, 10)] }),
    split(3, silent(at(0, 20), at(0, 50)), { seen: [at(0, 12), at(0, 55)] }),
    split(4, silent(TONE - 60000, TONE - 1000)),
  ];
  const race = resolvedRaceOf({ staged: { ...STAGED, startType: "heads_up", timingPoints: ["p", null, "q", "r"] }, status: { ...status("racing"), splits }, heatId: 7 });
  assert.deepStrictEqual(race.race.timingPoints, ["p", null, "q", "r"]);
  const { 11: seenAgain, 12: notYet } = byPilot(race);
  assert.deepStrictEqual([seenAgain.workingSplits, notYet.workingSplits], [[3, 4], [1, 4]]);
});

test("staged and armed show the line-up with nobody away", () => {
  const race = resolvedRaceOf({ staged: { ...STAGED, startType: "heads_up" }, status: { state: "staged", toneAtMs: null, score: null }, heatId: null });
  assert.deepStrictEqual([race.race.state, race.race.startedAtMs, race.race.heatId], ["staging", null, null]);
  assert.deepStrictEqual(race.entrants.map((e) => [e.pilotId, e.position, e.laps.length]), [
    [11, 1, 0],
    [12, 2, 0],
    [13, 3, 0],
  ]);
  assert.strictEqual(resolvedRaceOf({ staged: STAGED, status: { state: "armed", toneAtMs: null, score: null }, heatId: null }).race.state, "arming");
});
