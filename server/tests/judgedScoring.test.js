const test = require("node:test");
const assert = require("node:assert");
const { adjustPilot, judgeLiveRace } = require("../services/judgedScoring");
const { buildCrossingsByPilot } = require("../services/lapModel");

// Judged mode's adjustments (docs/design/judging-penalties.md): a judged race's penalties on top
// of its timing figures, here as the race in progress is scored. The stored results and the
// standings are covered in judgedMode.test.js.

// Laps as the store reads them, numbered from 1.
const laps = (...times) => times.map((ms, i) => ({ lapNumber: i + 1, lapTimeMs: ms, timed: ms !== null }));
const penalty = (fields) => ({ id: 1, pilotId: 7, name: "Penalty", amount: null, lapNumber: null, lapTimeMs: null, withdrawnAt: null, ...fields });

test("a lap penalty finds its lap by the lap's time, after the feed renumbers", () => {
  // Struck as lap 3 (22.000); the race director then voided lap 1, so the feed calls it lap 2.
  const flown = [
    { lapNumber: 1, lapTimeMs: 21000 },
    { lapNumber: 2, lapTimeMs: 22000 },
    { lapNumber: 3, lapTimeMs: 20500 },
  ];
  const adjustment = adjustPilot(flown, [penalty({ kind: "lap", lapNumber: 3, lapTimeMs: 22000 })]);
  assert.deepStrictEqual([...adjustment.struck], [flown[1]]);
  assert.strictEqual(adjustment.lapsOff, 1);
  assert.deepStrictEqual(adjustment.summary.list.map(({ lapNumber, status }) => ({ lapNumber, status })), [{ lapNumber: 2, status: "applied" }]);
});

test("two laps with the struck time: the one nearest the lap it named", () => {
  const flown = laps(22000, 21000, 22000);
  const adjustment = adjustPilot(flown, [penalty({ kind: "lap", lapNumber: 3, lapTimeMs: 22000 })]);
  assert.deepStrictEqual([...adjustment.struck], [flown[2]]);
});

test("a lap penalty whose lap the feed has since changed strikes nothing, and says so", () => {
  const adjustment = adjustPilot(laps(21000, 22100), [penalty({ kind: "lap", lapNumber: 2, lapTimeMs: 22000 })]);
  assert.strictEqual(adjustment.struck.size, 0);
  assert.strictEqual(adjustment.lapsOff, 0);
  assert.strictEqual(adjustment.summary.list[0].status, "lap-not-found");
});

test("seconds wait for the finish, and a withdrawn penalty counts for nothing", () => {
  const given = [penalty({ kind: "seconds", amount: 5 }), penalty({ id: 2, kind: "laps", amount: 1, withdrawnAt: "2026-10-11T10:00:00Z" })];
  const during = adjustPilot(laps(21000), given, { finished: false });
  assert.deepStrictEqual(
    { addedMs: during.addedMs, lapsOff: during.lapsOff, ...during.summary, list: during.summary.list.map((p) => p.status) },
    { addedMs: 0, lapsOff: 0, secondsAdded: 0, secondsPending: 5, disqualified: false, list: ["pending"] }
  );
  const after = adjustPilot(laps(21000), given, { finished: true });
  assert.strictEqual(after.addedMs, 5000);
  assert.strictEqual(after.summary.secondsAdded, 5);
  assert.strictEqual(adjustPilot(laps(21000), [given[1]]), null, "only a withdrawn one: no adjustments");
});

// A live field: each pilot's laps as the feed maps them, their totals, and their crossings.
function liveRace(lapTimesByPilot) {
  const lapsByPilot = {};
  const totalsByPilot = {};
  Object.entries(lapTimesByPilot).forEach(([pilotId, times], i) => {
    lapsByPilot[pilotId] = times.map((ms, n) => ({ pilotId, idx: n + 1, lapTimeMs: ms, sectors: [] }));
    totalsByPilot[pilotId] = {
      laps: times.length,
      totalTimeMs: times.reduce((sum, ms) => sum + ms, 0),
      bestLapMs: Math.min(...times),
      position: i + 1,
    };
  });
  return { lapsByPilot, totalsByPilot, crossingsByPilot: buildCrossingsByPilot(lapsByPilot) };
}
const headsUp = { rankingMode: "race_result", scoringLaps: 3, raceDistance: 10 };
const qualifying = { rankingMode: "consecutive", scoringLaps: 3, raceDistance: null };

test("a race that isn't judged comes back exactly as the feed has it", () => {
  const race = liveRace({ a: [20000, 20000], b: [21000] });
  const judged = judgeLiveRace({ ...race, penalties: null, format: headsUp, finished: false });
  assert.strictEqual(judged.totalsByPilot, race.totalsByPilot);
  assert.strictEqual(judged.lapsByPilot, race.lapsByPilot);
  assert.strictEqual(judged.crossingsByPilot, race.crossingsByPilot);
  assert.strictEqual(judged.placeByPilot, null);
  assert.deepStrictEqual(judged.adjustmentsByPilot, {});
});

test("heads-up: a lap off puts a pilot behind whoever reached that many laps first", () => {
  // `a` is a lap up on track, but a lap off leaves them on 4 at 100s, and `b` reached 4 at 96s.
  const race = liveRace({ a: [20000, 20000, 20000, 20000, 20000], b: [24000, 24000, 24000, 24000] });
  const judged = judgeLiveRace({
    ...race,
    penalties: [penalty({ pilotId: "a", kind: "laps", amount: 1 })],
    format: headsUp,
    finished: false,
  });
  assert.deepStrictEqual(judged.placeByPilot, { a: 2, b: 1 });
  assert.strictEqual(judged.totalsByPilot.a.laps, 4);
  assert.strictEqual(judged.totalsByPilot.a.position, 2);
  assert.strictEqual(race.totalsByPilot.a.laps, 5, "the feed's totals are left alone");
  assert.deepStrictEqual(judged.adjustmentsByPilot.a.timing, { laps: 5, totalTimeMs: 100000, bestLapMs: 20000 });
  assert.strictEqual(judged.adjustmentsByPilot.a.lapsOff, 1);
  assert.ok(!("b" in judged.adjustmentsByPilot), "only penalised pilots have adjustments");
  // Gaps compare the two at their 4th judged lap: `a` got there on their 5th crossing.
  assert.deepStrictEqual(judged.crossingsByPilot.a.lapLineMs, [40000, 60000, 80000, 100000]);
  assert.deepStrictEqual(race.crossingsByPilot.a.lapLineMs, [20000, 40000, 60000, 80000, 100000], "the track keeps the real crossings");
});

test("qualifying: a struck lap leaves a hole no window spans, and is nobody's best", () => {
  const race = liveRace({ a: [20000, 19000, 20000, 25000], b: [21000, 21000, 21000] });
  const judged = judgeLiveRace({
    ...race,
    penalties: [penalty({ pilotId: "a", kind: "lap", lapNumber: 2, lapTimeMs: 19000 })],
    format: qualifying,
    finished: false,
  });
  assert.deepStrictEqual(judged.placeByPilot, { a: 2, b: 1 }, "laps 1, 3, 4 hold no three in a row");
  assert.deepStrictEqual(judged.lapsByPilot.a.map((lap) => lap.idx), [1, 3, 4]);
  assert.strictEqual(judged.totalsByPilot.a.laps, 3);
  assert.strictEqual(judged.totalsByPilot.a.bestLapMs, 20000);
  assert.strictEqual(judged.totalsByPilot.a.totalTimeMs, 84000, "a struck lap's time was still flown");
  assert.deepStrictEqual([...judged.struck], ["a:2"]);
});

test("qualifying: seconds go on the window at the finish, pending until then", () => {
  const race = liveRace({ a: [20000, 20000, 20000], b: [21000, 21000, 21000] });
  const penalties = [penalty({ pilotId: "a", kind: "seconds", amount: 5 })];
  const during = judgeLiveRace({ ...race, penalties, format: qualifying, finished: false });
  assert.deepStrictEqual(during.placeByPilot, { a: 1, b: 2 });
  assert.strictEqual(during.adjustmentsByPilot.a.secondsPending, 5);
  assert.deepStrictEqual(during.scorePenaltyMsByPilot, {});

  const after = judgeLiveRace({ ...race, penalties, format: qualifying, finished: true });
  assert.deepStrictEqual(after.placeByPilot, { a: 2, b: 1 }, "65s against 63s");
  assert.deepStrictEqual(after.scorePenaltyMsByPilot, { a: 5000 });
  assert.strictEqual(after.totalsByPilot.a.totalTimeMs, 65000);
});

test("a disqualified pilot is listed last and scores nothing", () => {
  const race = liveRace({ a: [20000, 20000, 20000], b: [21000, 21000], c: [] });
  const judged = judgeLiveRace({
    ...race,
    penalties: [penalty({ pilotId: "a", kind: "dq" })],
    format: headsUp,
    finished: false,
  });
  assert.deepStrictEqual(judged.placeByPilot, { a: 3, b: 1, c: 2 });
  assert.deepStrictEqual(
    { laps: judged.totalsByPilot.a.laps, totalTimeMs: judged.totalsByPilot.a.totalTimeMs, bestLapMs: judged.totalsByPilot.a.bestLapMs },
    { laps: 0, totalTimeMs: null, bestLapMs: null }
  );
  assert.deepStrictEqual(judged.lapsByPilot.a, []);
  assert.deepStrictEqual(judged.crossingsByPilot.a.times, []);
  assert.strictEqual(judged.adjustmentsByPilot.a.disqualified, true);
});
