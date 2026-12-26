const test = require("node:test");
const assert = require("node:assert");
const {
  bestConsecutive,
  bestConsecutiveWindow,
  computeBattles,
  computeEventRecords,
  computeLapProgress,
  computePaceClusters,
  computePositionByPilot,
  computeRaceDeltas,
  consistencyOf,
  dressBoard,
  computeTotalRaceTime,
  computeGapHistory,
  formatRaceTime,
  lapBandsOf,
  raceLapOf,
  resolveTrackAxis,
  toneLaps,
} = require("../services/raceDeltas");
const { buildCrossings } = require("../services/lapModel");
const { buildCrossingsByPilot } = require("../services/lapModel");

// Helpers to build the shapes computeRaceDeltas expects.
function laps(...timesMs) {
  return timesMs.map((lapTimeMs, idx) => ({ idx: idx + 1, lapTimeMs }));
}

function standingsWith(bestLapsMs) {
  return {
    totalsByPilot: Object.fromEntries(
      Object.entries(bestLapsMs).map(([pilotId, bestLapMs]) => [pilotId, { bestLapMs }])
    ),
  };
}

test("event records name the holder of the minimum across every pilot in the event", () => {
  const records = computeEventRecords({
    standings: {
      scoringLaps: 3,
      totalsByPilot: {
        a: { bestLapMs: 31000, bestLapNumber: 4, bestConsecMs: 95000 },
        b: { bestLapMs: 29500, bestLapNumber: 2, bestConsecMs: 99000 },
      },
    },
  });
  assert.strictEqual(records.fastestLap.pilotId, "b");
  assert.strictEqual(records.fastestLap.ms, 29500);
  assert.strictEqual(records.fastestLap.lapNumber, 2);
  assert.strictEqual(records.fastestLap.display, "29.500");
  assert.strictEqual(records.fastestConsec.pilotId, "a");
  assert.strictEqual(records.fastestConsec.ms, 95000);
  assert.strictEqual(records.fastestConsec.display, "1:35.000");
});

test("event records are null when standings are missing or empty", () => {
  assert.deepStrictEqual(computeEventRecords(), { fastestLap: null, fastestConsec: null });
  assert.deepStrictEqual(computeEventRecords({ standings: { totalsByPilot: {} } }), {
    fastestLap: null,
    fastestConsec: null,
  });
});

// The reason the records exist rather than a bare pair of benchmark figures: standings
// only move when laps are written to the database, so a record set in the race on screen
// has to override them or the graphic names the wrong pilot.
test("a record set in the race in progress beats the persisted one", () => {
  const records = computeEventRecords({
    standings: { scoringLaps: 2, totalsByPilot: { a: { bestLapMs: 31000, bestLapNumber: 4 } } },
    raceRecordsByPilot: {
      b: {
        lapMs: 28000,
        lapNumber: 3,
        consecMs: 57000,
        consecLaps: [
          { idx: 3, lapTimeMs: 28000 },
          { idx: 4, lapTimeMs: 29000 },
        ],
      },
    },
  });
  assert.strictEqual(records.fastestLap.pilotId, "b");
  assert.strictEqual(records.fastestLap.lapNumber, 3);
  assert.deepStrictEqual(
    records.fastestConsec.laps.map((lap) => [lap.lapNumber, lap.display]),
    [
      [3, "28.000"],
      [4, "29.000"],
    ]
  );
  assert.strictEqual(records.fastestConsec.count, 2);
});

// A source that publishes an aggregate without the laps behind it cannot say which lap
// its best was, and a guessed number would be worse than none.
test("event records omit a lap number the source cannot supply", () => {
  const records = computeEventRecords({
    standings: { scoringLaps: 3, totalsByPilot: { a: { bestLapMs: 31000 } } },
  });
  assert.strictEqual(records.fastestLap.lapNumber, null);
});

test("the best consecutive window reports the laps it is made of", () => {
  const best = bestConsecutiveWindow(laps(30000, 40000, 10000, 11000, 12000), 3);
  assert.strictEqual(best.totalMs, 33000);
  assert.deepStrictEqual(
    best.laps.map((lap) => lap.idx),
    [3, 4, 5]
  );
});

test("battles pair each contested position with its holder and challenger", () => {
  const battles = computeBattles({
    order: ["1", "2", "3"],
    gapsByPilot: {
      1: { ahead: { display: "0.000" } },
      2: { ahead: { ms: 420, display: "-0.420" } },
      3: { ahead: { ms: 1800, display: "-1.800" } },
    },
    hasProgressByPilot: { 1: true, 2: true, 3: true },
  });
  assert.deepStrictEqual(battles, [
    { position: 1, aheadPilotId: "1", behindPilotId: "2", gapMs: 420, gapDisplay: "+0.420", band: "neck-and-neck" },
    { position: 2, aheadPilotId: "2", behindPilotId: "3", gapMs: 1800, gapDisplay: "+1.800", band: "close" },
  ]);
});

test("a battle's band says how close it is: neck and neck, close, clear, or none in between", () => {
  const bandAt = (ms) => computeBattles({ order: ["1", "2"], gapsByPilot: { 2: { ahead: { ms } } }, hasProgressByPilot: { 1: true, 2: true } })[0].band;
  assert.deepStrictEqual([999, 1000, 1999, 2000, 9999, 10000].map(bandAt), ["neck-and-neck", "close", "close", null, null, "clear"]);
  assert.strictEqual(bandAt(undefined), null, "no gap, no band");
});

// The raw gap's sign is not meaningful (two pilots are compared at the last boundary
// both have crossed), so a battle publishes a magnitude -- a bar sized from a negative
// value would render inverted.
test("a battle gap is a magnitude whichever way the raw figure lands", () => {
  const [battle] = computeBattles({
    order: ["1", "2"],
    gapsByPilot: { 2: { ahead: { ms: -250, display: "-0.250" } } },
    hasProgressByPilot: { 1: true, 2: true },
  });
  assert.strictEqual(battle.gapMs, 250);
  assert.strictEqual(battle.gapDisplay, "+0.250", "told as how far the challenger trails");
});

test("a battle with only the feed's own gap display re-signs it", () => {
  const [battle] = computeBattles({
    order: ["1", "2"],
    gapsByPilot: { 2: { ahead: { display: "-1.234" } } },
    hasProgressByPilot: { 1: true, 2: true },
  });
  assert.deepStrictEqual([battle.gapMs, battle.gapDisplay], [null, "+1.234"]);
});

// The leader, `a`, laps at 20s and has four done: the race clock is past 80s.
test("laps down counts only the laps the lap line proves the leader is ahead by", () => {
  const laps = (...seconds) => buildCrossings(seconds.map((s, i) => ({ idx: i + 1, lapTimeMs: s * 1000, sectors: [] })));
  const crossingsByPilot = { a: laps(20, 20, 20, 20), b: laps(30, 30), c: laps(50), d: laps(25, 25, 25), e: laps(35, 35) };
  const lapsDown = (startType) =>
    Object.fromEntries(
      Object.entries(computePositionByPilot({ pilotIds: Object.keys(crossingsByPilot), crossingsByPilot, startType, raceStartMs: 0, nowMs: 81000 })).map(
        ([pilotId, p]) => [pilotId, p.lapsDown]
      )
    );
  assert.deepStrictEqual(lapsDown("heads_up"), {
    a: 0,
    b: 1, // two laps to the leader's four: under three laps flown, so more than one behind
    c: 2, // one lap: under two flown
    d: 0, // three laps: a lap fewer, but the leader may not have caught them yet
    e: 1, // when they finished lap 2 at 70s, the leader had three done
  });
  assert.ok(Object.values(lapsDown("lap_only")).every((n) => n === null), "pilots who start apart lap nobody");
});

test("a pilot with no progress is in no battle", () => {
  const battles = computeBattles({
    order: ["1", "2", "3"],
    gapsByPilot: { 2: { ahead: { ms: 400, display: "-0.400" } }, 3: { ahead: { display: "-" } } },
    hasProgressByPilot: { 1: true, 2: true, 3: false },
  });
  assert.deepStrictEqual(
    battles.map((b) => b.position),
    [1]
  );
});

// The bug this whole module exists to fix: the benchmark must come from the event,
// not from whoever happens to be fastest in the race currently on screen.
test("the delta benchmark is the event best, not the current race best", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1", "2"],
    totalsByPilot: { 1: { bestLapMs: 34000, laps: 2 }, 2: { bestLapMs: 35000, laps: 2 } },
    lapsByPilot: { 1: laps(34000, 36000), 2: laps(35000, 37000) },
    // Someone went 30.0s in an earlier heat.
    standings: standingsWith({ 1: 34000, 2: 35000, 9: 30000 }),
  });

  assert.strictEqual(result.eventBest.lapMs, 30000);
  assert.strictEqual(result.pilotDelta["1"].lapDeltaMs, 4000);
  assert.strictEqual(result.pilotDelta["2"].lapDeltaMs, 5000);
});

test("nobody shows a zero delta when the event best beats everyone in this race", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1", "2"],
    totalsByPilot: { 1: { bestLapMs: 34000, laps: 1 }, 2: { bestLapMs: 35000, laps: 1 } },
    lapsByPilot: { 1: laps(34000), 2: laps(35000) },
    standings: standingsWith({ 9: 30000 }),
  });

  const deltas = Object.values(result.pilotDelta).map((d) => d.lapDeltaMs);
  assert.ok(
    deltas.every((d) => d > 0),
    `expected every delta above zero, got ${JSON.stringify(deltas)}`
  );
});

// Without standings there is no event history, so the race itself is the benchmark.
// This keeps a first heat (and the mock with no event) working.
test("falls back to the current race when no standings are supplied", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1", "2"],
    totalsByPilot: { 1: { bestLapMs: 34000, laps: 1 }, 2: { bestLapMs: 35000, laps: 1 } },
    lapsByPilot: { 1: laps(34000), 2: laps(35000) },
    standings: null,
  });

  assert.strictEqual(result.eventBest.lapMs, 34000, "fastest in this race becomes the benchmark");
  assert.strictEqual(result.pilotDelta["1"].lapDeltaMs, 0);
  assert.strictEqual(result.pilotDelta["2"].lapDeltaMs, 1000);
});

test("per-pilot figures stay scoped to the current race", () => {
  // The pilot went faster in an earlier heat (30s, in standings) than in this race
  // (34s). Their own side must reflect this race, so the delta is 34 - 30 = 4s.
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { bestLapMs: 34000, laps: 1 } },
    lapsByPilot: { 1: laps(34000) },
    standings: standingsWith({ 1: 30000 }),
  });
  assert.strictEqual(result.pilotDelta["1"].lapDeltaMs, 4000);
});

test("computes best and latest consecutive windows separately", () => {
  // Best 2-consec is 34+35=69000; latest 2-consec is 35+40=75000.
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { bestLapMs: 34000, laps: 3 } },
    lapsByPilot: { 1: laps(34000, 35000, 40000) },
    standings: null,
    scoringLaps: 2,
  });

  assert.strictEqual(result.pilotBestConsecutive["1"].bestConsecMs, 69000);
  assert.strictEqual(result.pilotDelta["1"].latestConsecDeltaMs, 75000 - 69000);
  assert.strictEqual(result.pilotDelta["1"].consecDeltaMs, 0);
});

// The window is a single configured number, so it can be anything -- 4 here, to prove
// nothing is pinned to the old fixed 1/2/3 set.
test("the scoring window can be any lap count, not just 1/2/3", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { bestLapMs: 30000, laps: 5 } },
    lapsByPilot: { 1: laps(30000, 31000, 32000, 33000, 34000) },
    standings: null,
    scoringLaps: 4,
  });
  // Quickest four back to back are laps 1-4: 30+31+32+33.
  assert.strictEqual(result.pilotBestConsecutive["1"].bestConsecMs, 126000);
  // The latest window is laps 2-5: 31+32+33+34.
  assert.strictEqual(result.pilotDelta["1"].latestConsecDeltaMs, 130000 - 126000);
  assert.strictEqual(result.scoringLaps, 4);
});

test("the consecutive window needs enough completed laps", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { bestLapMs: 34000, laps: 1 } },
    lapsByPilot: { 1: laps(34000) },
    standings: null,
    scoringLaps: 2,
  });
  assert.strictEqual(result.pilotBestConsecutive["1"], undefined);
  assert.strictEqual(result.pilotFlags["1"].hasConsec, false);
});

test("ignores laps that have not been completed yet", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { bestLapMs: 34000, laps: 1 } },
    lapsByPilot: { 1: [{ idx: 1, lapTimeMs: 34000 }, { idx: 2, lapTimeMs: null }] },
    standings: null,
  });
  assert.strictEqual(result.pilotFlags["1"].hasLaps, true);
  assert.strictEqual(result.pilotBestConsecutive["1"], undefined, "an in-progress lap is not a completed one");
});

test("marks a pilot matching the event best as a record", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { bestLapMs: 30000, laps: 2 } },
    lapsByPilot: { 1: laps(30000, 31000) },
    standings: {
      totalsByPilot: { 1: { bestLapMs: 30000, bestConsecMs: 61000 } },
    },
    scoringLaps: 2,
  });
  assert.strictEqual(result.pilotDelta["1"].bestConsecStatus, "record");
});

test("pilots with no laps produce no delta entry", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { laps: 0 } },
    lapsByPilot: {},
    standings: standingsWith({ 9: 30000 }),
  });
  assert.strictEqual(result.pilotDelta["1"], undefined);
  assert.strictEqual(result.pilotFlags["1"].hasLaps, false);
});

const { computeRaceGaps, crossingTimesFromLaps } = require("../services/raceDeltas");

test("crossingTimesFromLaps accumulates race time at each boundary", () => {
  const times = crossingTimesFromLaps([
    { lapTimeMs: 30000, sectors: [{ sectorTimeMs: 10000 }, { sectorTimeMs: 20000 }] },
    { lapTimeMs: null, sectors: [{ sectorTimeMs: 12000 }] },
  ]);
  // 10s and 30s into lap 1 (the second sector ends the lap), then 12s into lap 2.
  assert.deepStrictEqual(times, [10000, 30000, 42000]);
});

test("crossingTimesFromLaps handles laps with no sector data", () => {
  const times = crossingTimesFromLaps([{ lapTimeMs: 30000, sectors: [] }, { lapTimeMs: 31000, sectors: [] }]);
  assert.deepStrictEqual(times, [30000, 61000]);
});

test("gaps compare pilots at the last boundary both have crossed", () => {
  // b is a genuine 2s behind a at every shared boundary, and has crossed fewer.
  const gaps = computeRaceGaps({
    order: ["a", "b"],
    totalsByPilot: { a: { position: 1 }, b: { position: 2 } },
    hasProgressByPilot: { a: true, b: true },
    crossingTimesByPilot: { a: [10000, 20000, 30000], b: [12000, 22000] },
  });
  assert.strictEqual(gaps.a.leader.display, "0.000");
  assert.strictEqual(gaps.b.ahead.ms, 2000, "compared at boundary 2, not a's boundary 3");
  assert.strictEqual(gaps.b.ahead.display, "-2.000");
  assert.strictEqual(gaps.b.leader.display, "-2.000");
});

test("a gap is taken at the last point both have a time at, whichever of them missed one", () => {
  const gaps = computeRaceGaps({
    order: ["a", "b", "c"],
    totalsByPilot: { a: { position: 1 }, b: { position: 2 }, c: { position: 3 } },
    hasProgressByPilot: { a: true, b: true, c: true },
    crossingTimesByPilot: { a: [10000, null, 30000], b: [12000, 22000], c: [15000, 26000] },
  });
  assert.strictEqual(gaps.b.ahead.ms, 2000, "a missed the second, so at the first");
  assert.strictEqual(gaps.c.ahead.ms, 4000, "b and c both have the second");
  assert.strictEqual(gaps.c.leader.ms, 5000);
});

// The regression that made the mock's leader gap go negative: comparing each
// pilot at their own most recent boundary rather than a shared one.
test("a trailing pilot never shows a negative gap", () => {
  const gaps = computeRaceGaps({
    order: ["a", "b"],
    totalsByPilot: { a: { position: 1 }, b: { position: 2 } },
    hasProgressByPilot: { a: true, b: true },
    // a is much further along; naively differencing last crossings would give -25s.
    crossingTimesByPilot: { a: [10000, 20000, 30000, 40000], b: [15000] },
  });
  assert.ok(gaps.b.ahead.ms > 0, `expected a positive gap, got ${gaps.b.ahead.ms}`);
  assert.strictEqual(gaps.b.ahead.ms, 5000);
});

test("gaps fall back to total time when no crossing times are supplied", () => {
  const gaps = computeRaceGaps({
    order: ["a", "b"],
    totalsByPilot: { a: { position: 1, totalTimeMs: 60000 }, b: { position: 2, totalTimeMs: 63500 } },
    hasProgressByPilot: { a: true, b: true },
  });
  assert.strictEqual(gaps.b.ahead.ms, 3500);
  assert.strictEqual(gaps.b.ahead.display, "-3.500");
});

test("gap to the leader is at least the gap to the pilot ahead", () => {
  const gaps = computeRaceGaps({
    order: ["a", "b", "c"],
    totalsByPilot: { a: { position: 1 }, b: { position: 2 }, c: { position: 3 } },
    hasProgressByPilot: { a: true, b: true, c: true },
    crossingTimesByPilot: { a: [10000], b: [12000], c: [17000] },
  });
  assert.strictEqual(gaps.c.ahead.ms, 5000, "c is 5s behind b");
  assert.strictEqual(gaps.c.leader.ms, 7000, "c is 7s behind the leader");
});

test("pilots with no progress show a dash rather than a gap", () => {
  const gaps = computeRaceGaps({
    order: ["a", "b"],
    totalsByPilot: { a: { position: 1 }, b: { position: 2 } },
    hasProgressByPilot: { a: true, b: false },
    crossingTimesByPilot: { a: [10000], b: [] },
  });
  assert.strictEqual(gaps.b.ahead.display, "-");
  assert.strictEqual(gaps.b.leader.display, "-");
});

test("a gap with no figure behind it reads as a dash, never as a timing system's own text", () => {
  // Needs a pilot whose car-ahead is not the leader: when it is, the leader gap
  // deliberately reuses the ahead display.
  const gaps = computeRaceGaps({
    order: ["a", "b", "c"],
    totalsByPilot: { a: { position: 1 }, b: { position: 2 }, c: { position: 3 } },
    hasProgressByPilot: { a: true, b: true, c: true },
  });
  assert.strictEqual(gaps.c.leader.display, "-");
});

// The counter shows the lap being FLOWN, which is completed + 1 -- a pilot who has
// crossed the line twice is on their third lap. The cap matters most: without it a
// finished pilot reads "51/50", which looks like a bug on a broadcast.
test("lap progress counts the lap in flight and holds at the total when finished", () => {
  const progress = computeLapProgress({
    pilotIds: ["1", "2", "3"],
    totalsByPilot: { 1: { laps: 0 }, 2: { laps: 2 }, 3: { laps: 50 } },
    totalLaps: 50,
  });

  assert.strictEqual(progress["1"].display, "1/50", "a pilot yet to finish a lap is on lap 1");
  assert.strictEqual(progress["2"].display, "3/50", "two completed laps means they are on lap 3");
  assert.strictEqual(progress["3"].display, "50/50", "a finished pilot must not overrun the total");
  assert.strictEqual(progress["3"].finished, true);
  assert.strictEqual(progress["2"].finished, false);
});

// A timed race has no lap total, so there is no denominator to show. Inventing one
// would be worse than showing none.
test("lap progress omits the total when the race is not lap-limited", () => {
  const progress = computeLapProgress({
    pilotIds: ["1"],
    totalsByPilot: { 1: { laps: 4 } },
    totalLaps: null,
  });

  assert.strictEqual(progress["1"].display, "5");
  assert.strictEqual(progress["1"].totalLaps, null);
  assert.strictEqual(progress["1"].finished, false, "cannot be finished without a distance");
});

test("lap progress treats a missing or nonsense lap total as no total", () => {
  ["0", 0, -3, NaN, undefined].forEach((totalLaps) => {
    const progress = computeLapProgress({
      pilotIds: ["1"],
      totalsByPilot: { 1: { laps: 1 } },
      totalLaps,
    });
    assert.strictEqual(progress["1"].display, "2", `totalLaps ${String(totalLaps)}`);
    assert.strictEqual(progress["1"].totalLaps, null, `totalLaps ${String(totalLaps)}`);
  });
});

test("lap progress marks the final lap only while it is being flown", () => {
  const progress = computeLapProgress({
    pilotIds: ["1", "2", "3"],
    totalsByPilot: { 1: { laps: 48 }, 2: { laps: 49 }, 3: { laps: 50 } },
    totalLaps: 50,
  });
  assert.deepStrictEqual(
    ["1", "2", "3"].map((id) => progress[id].finalLap),
    [false, true, false]
  );
  const open = computeLapProgress({ pilotIds: ["1"], totalsByPilot: { 1: { laps: 49 } }, totalLaps: null });
  assert.strictEqual(open["1"].finalLap, false, "an open heat has no final lap");
});

// The lead lap, not the judged leader's: a penalty can rank a pilot first who is a lap down.
test("the race lap is the counter of whoever is furthest round", () => {
  const progress = computeLapProgress({
    pilotIds: ["1", "2"],
    totalsByPilot: { 1: { laps: 35 }, 2: { laps: 36 } },
    totalLaps: 80,
  });
  assert.strictEqual(raceLapOf(progress).display, "37/80");
  assert.strictEqual(raceLapOf({}), null);
});

test("lap bands rank a lap among all of them, in fifths, whatever the gaps", () => {
  // Ten laps, the last a crash: it takes the slowest band and leaves the rest spread out.
  const band = lapBandsOf([30, 31, 32, 33, 34, 35, 36, 37, 38, 95, null]);
  assert.deepStrictEqual([30, 31, 32, 33, 34, 35, 36, 37, 38, 95].map(band), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  assert.strictEqual(band(null), null);
  assert.strictEqual(lapBandsOf([30, 30, 40])(30), 1, "equal times share a band");
  assert.strictEqual(lapBandsOf([])(30), null);
});

test("the distance graphics draw one lap past ten laps", () => {
  assert.strictEqual(resolveTrackAxis(3), "race");
  assert.strictEqual(resolveTrackAxis(10), "race");
  assert.strictEqual(resolveTrackAxis(11), "lap");
  assert.strictEqual(resolveTrackAxis(80), "lap");
});

// A pilot with no totals entry yet must still get a row, or the counter pops in late.
test("lap progress covers pilots with no totals yet", () => {
  const progress = computeLapProgress({ pilotIds: ["7"], totalsByPilot: {}, totalLaps: 10 });
  assert.strictEqual(progress["7"].display, "1/10");
});

// "Consecutive" means flown back to back, so adjacency is judged on lap NUMBER, not array
// position. A missing lap -- voided by the race director, dropped by the timing system, or
// simply absent from the rows -- must break the run. Summing across a gap invents a
// best-N nobody flew, and because it is always too fast it always wins.
test("best-N-consecutive will not sum across a missing lap", () => {
  const laps = (...pairs) => pairs.map(([idx, lapTimeMs]) => ({ idx, lapTimeMs }));

  assert.strictEqual(
    bestConsecutive(laps([1, 30000], [2, 10000], [3, 10000], [4, 10000]), 3),
    30000,
    "three genuinely consecutive laps"
  );
  assert.strictEqual(
    bestConsecutive(laps([1, 10000], [2, 10000], [4, 10000]), 3),
    null,
    "lap 3 is missing, so there is no run of three"
  );
  assert.strictEqual(
    bestConsecutive(laps([1, 10000], [2, 10000], [4, 50000], [5, 50000], [6, 50000]), 3),
    150000,
    "a gap must not hide a valid run elsewhere in the list"
  );
  assert.strictEqual(
    bestConsecutive(laps([1, 10000], [2, 10000], [4, 10000], [5, 10000]), 2),
    20000,
    "shorter windows either side of a gap still count"
  );
});

// Callers pass laps from different places; neither ordering nor numbering is guaranteed.
test("best-N-consecutive sorts defensively and tolerates unnumbered laps", () => {
  assert.strictEqual(
    bestConsecutive([{ idx: 3, lapTimeMs: 10000 }, { idx: 1, lapTimeMs: 10000 }, { idx: 2, lapTimeMs: 10000 }], 3),
    30000,
    "input need not arrive sorted"
  );
  assert.strictEqual(
    bestConsecutive([{ lapTimeMs: 10000 }, { lapTimeMs: 10000 }, { lapTimeMs: 10000 }], 3),
    30000,
    "unnumbered laps fall back to array order rather than scoring nothing"
  );
  assert.strictEqual(
    bestConsecutive([{ lapNumber: 1, lapTimeMs: 10000 }, { lapNumber: 2, lapTimeMs: 10000 }], 2),
    20000,
    "database rows use lapNumber where feed laps use idx"
  );
  assert.strictEqual(
    bestConsecutive([{ idx: 1, lapTimeMs: 10000 }, { idx: 2, lapTimeMs: null }, { idx: 3, lapTimeMs: 10000 }], 2),
    null,
    "a lap with no time cannot be part of a window"
  );
});

// "TO PB" measures a pilot against THEMSELVES across the whole event, unlike every other
// delta row, which measures against the field. Their personal best includes the race in
// progress, so the value can never be negative -- you cannot be faster than your own best
// when your best counts what you are doing right now. 0.000 means "on your PB".
test("TO PB compares the pilot's race best against their own event best", () => {
  const laps = (...times) => times.map((lapTimeMs, i) => ({ idx: i + 1, lapTimeMs }));
  const run = (pb) =>
    computeRaceDeltas({
      pilotIds: ["1"],
      totalsByPilot: { 1: { laps: 2, bestLapMs: 30000 } },
      lapsByPilot: { 1: laps(30000, 31000) },
      standings: { totalsByPilot: { 1: { bestLapMs: pb } } },
    }).pilotDelta["1"];

  // A quicker lap in an earlier heat: they are off their best today.
  assert.strictEqual(run(28000).lapPbDeltaMs, 2000);
  assert.strictEqual(run(28000).lapPbStatus, "regular");

  // Equal is an achievement, not an event record: it must not borrow the record tone.
  assert.strictEqual(run(30000).lapPbDeltaMs, 0);
  assert.strictEqual(run(30000).lapPbStatus, "personal-best");

  // Standings holding a SLOWER time than this race must not produce a negative. Before the
  // benchmark became a minimum this read -2.000 while the same lap was coloured as the
  // event's fastest -- two figures that could not both be true.
  assert.strictEqual(run(32000).lapPbDeltaMs, 0, "never negative");
  assert.strictEqual(run(32000).lapPbStatus, "personal-best");
});

// A pilot in their first ever heat still has a personal best: whatever they have flown so
// far. So the row shows 0.000, not "-" -- they are, correctly, on their best.
test("TO PB works with no event history, and is absent only without a lap", () => {
  const laps = (...times) => times.map((lapTimeMs, i) => ({ idx: i + 1, lapTimeMs }));
  const withLaps = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { laps: 2, bestLapMs: 30000 } },
    lapsByPilot: { 1: laps(30000, 31000) },
    standings: null,
  }).pilotDelta["1"];
  assert.strictEqual(withLaps.lapPbDeltaMs, 0);
  assert.strictEqual(withLaps.lapPbStatus, "personal-best");

  // Another pilot's record is not this pilot's PB.
  const otherPilotOnly = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { laps: 2, bestLapMs: 30000 } },
    lapsByPilot: { 1: laps(30000, 31000) },
    standings: { totalsByPilot: { 99: { bestLapMs: 25000 } } },
  }).pilotDelta["1"];
  assert.strictEqual(otherPilotOnly.lapPbDeltaMs, 0);

  // No completed lap anywhere: there is genuinely no PB to show.
  const noLaps = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { laps: 0, bestLapMs: null } },
    lapsByPilot: { 1: [] },
    standings: null,
  }).pilotDelta["1"];
  assert.strictEqual(noLaps, undefined);
});

// The event benchmark must be the best of everything recorded AND the race in progress.
// As a fallback (standings winning outright) a pilot beating the event record showed a
// negative delta that never converged, because standings only move when laps are written.
test("event benchmark includes the race in progress, not just what is recorded", () => {
  const result = computeRaceDeltas({
    pilotIds: ["1"],
    totalsByPilot: { 1: { laps: 1, bestLapMs: 26871 } },
    lapsByPilot: { 1: [{ idx: 1, lapTimeMs: 26871 }] },
    standings: { totalsByPilot: { 1: { bestLapMs: 30768 }, 2: { bestLapMs: 30519 } } },
  });

  assert.strictEqual(result.eventBest.lapMs, 26871, "the lap just flown is the event best");
  assert.strictEqual(result.pilotDelta["1"].lapDeltaMs, 0, "so the delta is zero, not negative");
});

// --- computeGapHistory ------------------------------------------------------------

// A lap point on a track without sector timing, where the lap line is the only timing point.
const atLine = (lap, ms) => ({ lap, point: 1, ms });

test("computeGapHistory: each entrant's gap to whoever reached each lap line first", () => {
  // a leads lap 1 (30.0 against 30.5); b passes on lap 2 (61.5 against 63.0) and stays ahead
  // (93.5 against 94.0); c has flown one lap.
  const crossingsByPilot = buildCrossingsByPilot({
    a: laps(30000, 33000, 31000),
    b: laps(30500, 31000, 32000),
    c: laps(34000),
  });
  const history = computeGapHistory({ crossingsByPilot, startType: "heads_up", paceByPilot: { b: { estimateMs: 31000 } } });
  assert.strictEqual(history.pointsPerLap, 1);
  assert.deepStrictEqual(history.byPilot, {
    a: [atLine(1, 0), atLine(2, 1500), atLine(3, 500)],
    b: [atLine(1, 500), atLine(2, 0), atLine(3, 0)],
    c: [atLine(1, 4000)],
  });
  assert.strictEqual(history.capMs, 31000, "b leads at the furthest line: their lap beats a fifth of 93.5s");
});

test("computeGapHistory caps at a fifth of the leader's race time once that is more than a lap", () => {
  // b is the furthest round, on lap 6 at 126s, though a's laps are quicker.
  const crossingsByPilot = buildCrossingsByPilot({
    a: laps(20000, 20000, 20000, 20000, 20000),
    b: laps(21000, 21000, 21000, 21000, 21000, 21000),
  });
  const paceByPilot = { a: { estimateMs: 20000 }, b: { estimateMs: 21000 } };
  assert.strictEqual(computeGapHistory({ crossingsByPilot, startType: "heads_up", paceByPilot }).capMs, 25200);
});

test("computeGapHistory puts a point at every timing point, the last of them the lap line", () => {
  // Two sectors a lap. b is first through sector 1; a passes before the line, and is through
  // sector 1 of lap 2, which b has not reached.
  const crossingsByPilot = buildCrossingsByPilot({
    a: [
      { idx: 1, lapTimeMs: 30000, sectors: [{ idx: 1, sectorTimeMs: 14000 }, { idx: 2, sectorTimeMs: 16000 }] },
      { idx: 2, lapTimeMs: null, sectors: [{ idx: 1, sectorTimeMs: 15000 }] },
    ],
    b: [{ idx: 1, lapTimeMs: 31000, sectors: [{ idx: 1, sectorTimeMs: 13000 }, { idx: 2, sectorTimeMs: 18000 }] }],
  });
  const history = computeGapHistory({ crossingsByPilot, startType: "heads_up", sectorCount: 2 });
  assert.strictEqual(history.pointsPerLap, 2);
  assert.deepStrictEqual(history.byPilot, {
    a: [{ lap: 1, point: 1, ms: 1000 }, { lap: 1, point: 2, ms: 0 }, { lap: 2, point: 1, ms: 0 }],
    b: [{ lap: 1, point: 1, ms: 0 }, { lap: 1, point: 2, ms: 1000 }],
  });
});

test("computeGapHistory holds back sector timers until someone has finished a lap", () => {
  // Until then the sector count is a guess: two crossed looks like a two-sector track.
  const crossingsByPilot = buildCrossingsByPilot({
    a: [{ idx: 1, lapTimeMs: null, sectors: [{ idx: 1, sectorTimeMs: 14000 }] }],
    b: [{ idx: 1, lapTimeMs: null, sectors: [{ idx: 1, sectorTimeMs: 13000 }] }],
  });
  assert.deepStrictEqual(computeGapHistory({ crossingsByPilot, startType: "heads_up", sectorCount: 2 }), {
    pointsPerLap: 1,
    capMs: null,
    byPilot: { a: [], b: [] },
  });
});

test("computeGapHistory is null for lap_only: each pilot is on their own stopwatch", () => {
  const crossingsByPilot = buildCrossingsByPilot({ a: laps(30000), b: laps(31000) });
  assert.strictEqual(computeGapHistory({ crossingsByPilot, startType: "lap_only" }), null);
});

// --- computeTotalRaceTime / formatRaceTime -------------------------------------

test("formatRaceTime renders m:ss.mmm, dropping minutes below 60s", () => {
  assert.strictEqual(formatRaceTime(48213), "48.213");
  assert.strictEqual(formatRaceTime(98402), "1:38.402");
  assert.strictEqual(formatRaceTime(600000), "10:00.000");
  assert.strictEqual(formatRaceTime(null), null);
  assert.strictEqual(formatRaceTime(-1), null);
});

test("computeTotalRaceTime is empty for lap_only", () => {
  const out = computeTotalRaceTime({
    totalsByPilot: { a: { laps: 3, totalTimeMs: 90000 } },
    startType: "lap_only",
    lapQuota: 3,
  });
  assert.deepStrictEqual(out, {});
});

test("computeTotalRaceTime: heads_up total time, finisher vs DNF by lap quota", () => {
  const out = computeTotalRaceTime({
    totalsByPilot: {
      a: { laps: 3, totalTimeMs: 90431 },
      b: { laps: 3, totalTimeMs: 110401 },
      c: { laps: 1, totalTimeMs: 62904 },
    },
    startType: "heads_up",
    lapQuota: 3,
  });
  assert.strictEqual(out.a.ms, 90431);
  assert.strictEqual(out.a.display, "1:30.431");
  assert.strictEqual(out.a.lapsCompleted, 3);
  assert.strictEqual(out.a.finished, true);
  assert.strictEqual(out.c.finished, false, "1 lap of 3 is a DNF");
  assert.strictEqual(out.c.ms, 62904);
});

test("computeTotalRaceTime falls back to the leader's lap count when no quota is set", () => {
  const out = computeTotalRaceTime({
    totalsByPilot: {
      a: { laps: 3, totalTimeMs: 90000 },
      b: { laps: 2, totalTimeMs: 65000 },
    },
    startType: "heads_up",
    lapQuota: null,
  });
  assert.strictEqual(out.a.finished, true, "matches the leader");
  assert.strictEqual(out.b.finished, false, "one lap short of the leader");
});

// --- dressBoard --------------------------------------------------------------------
//
// Dresses a ranked board for the overlays: gaps, tone, pace groups, movement and the
// consistency line. Boards arrive already ranked -- the format's groups rank them -- so
// these hand it rows in board order rather than driving a race to reach them.

// Rows in board order, each `[pilotId, window in ms or null, laps]`.
function boardRows(...rows) {
  return rows.map(([pilotId, scoringMs, laps = 3]) => ({
    pilotId,
    scoringMs,
    achieved: scoringMs !== null,
    laps,
    bestLapMs: null,
  }));
}

// GAP and TO P1 on the tower are gaps along the BOARD, not inside the current heat -- a heat
// gap would compare pilots standing nowhere near each other and would be blank for everyone
// not flying.
test("a board's gaps are to the pilot one place above and to the leader", () => {
  const { rows } = dressBoard(boardRows(["1", 60000], ["2", 64000], ["3", 71000], ["4", null, 1]));
  const byId = Object.fromEntries(rows.map((row) => [row.pilotId, row]));
  assert.strictEqual(byId["1"].gapAheadDisplay, "0.000", "the leader leads by nothing");
  assert.strictEqual(byId["1"].leaderGapDisplay, "0.000");
  assert.strictEqual(byId["2"].gapAheadDisplay, "-4.000", "to the pilot one place above");
  assert.strictEqual(byId["2"].leaderGapDisplay, "-4.000");
  assert.strictEqual(byId["3"].gapAheadDisplay, "-7.000", "not -11.000: gap to P2, not P1");
  assert.strictEqual(byId["3"].leaderGapDisplay, "-11.000");
  assert.strictEqual(byId["4"].gapAheadDisplay, "-", "no qualifying window, no gap");
  assert.strictEqual(byId["4"].leaderGapDisplay, "-");
  assert.deepStrictEqual(rows.map((row) => row.position), [1, 2, 3, 4]);
});

// The tone the pilot grid paints its window-delta row with comes from here, so holding the
// board's best is decided server-side rather than by each overlay testing for zero.
test("the delta to the leader carries its tone, and a pilot with no figure has neither", () => {
  const { rows } = dressBoard(boardRows(["1", 61000], ["2", 65000], ["3", 80000], ["4", null, 4]));
  assert.deepStrictEqual(rows.map((row) => row.deltaDisplay), ["0.000", "+4.000", "+19.000", "-"]);
  assert.deepStrictEqual(rows.map((row) => row.status), ["record", "regular", "regular", null]);
});

// --- computePaceClusters -----------------------------------------------------------
//
// The field split by how far off the leader each pilot is, on a fixed scale. Input is a
// ranked board; only `pilotId`, `scoringMs` and `achieved` are read, so these build that
// shape directly rather than driving a whole race to reach it.

// Build a ranked board from times in seconds, fastest first.
function board(...secs) {
  return secs.map((sec, idx) => ({
    pilotId: String(idx + 1),
    scoringMs: sec === null ? null : Math.round(sec * 1000),
    achieved: sec !== null,
  }));
}

// A real single-class heat: 37 pilots covering 61-72s. This is the field the bands are
// tuned to, and the one that showed gap-finding could not work here -- its median gap is
// 0.2s and its largest is only 7.4x that, a continuum rather than a set of groups.
const HEAT_37 = board(
  61.442, 61.731, 62.048, 62.091, 62.294, 62.577, 62.767, 63.421, 63.557, 63.613, 63.719,
  64.451, 64.627, 64.986, 65.063, 65.636, 65.928, 66.466, 66.505, 66.617, 66.666, 66.764,
  67.108, 67.138, 67.616, 68.163, 68.556, 68.63, 68.713, 69.324, 69.441, 69.473, 69.575,
  69.597, 70.034, 70.253, 71.758
);

test("a real heat splits into readable bands", () => {
  const clusters = computePaceClusters(HEAT_37);
  assert.deepStrictEqual(
    clusters.map((cluster) => cluster.label),
    ["Leaders", "Front runners", "Contenders", "Chase pack", "Pursuit pack"]
  );
  assert.deepStrictEqual(clusters.map((cluster) => cluster.count), [6, 6, 12, 12, 1]);
});

// A mixed-ability championship field: the BDRA British Championships 2026 qualifying board
// (3-lap), 46.8s to 2:11. With the ladder stopping at 15% it put 21 of 23 pilots in one
// "Backmarkers" group; the wider bands split it into readable groups.
const BRITISH_CHAMPS_2026 = board(
  46.818, 51.411, 56.756, 56.849, 59.349, 59.416, 60.793, 61.211, 62.341, 63.224, 72.231,
  73.222, 79.15, 79.922, 80.079, 82.812, 85.604, 90.351, 94.533, 103.414, 106.108, 113.361,
  131.299
);

test("a wide championship field splits across the wider bands", () => {
  const clusters = computePaceClusters(BRITISH_CHAMPS_2026);
  assert.deepStrictEqual(
    clusters.map((cluster) => [cluster.label, cluster.count]),
    [
      ["Leaders", 1],
      ["Contenders", 1],
      ["Pursuit pack", 5],
      ["Rear pack", 5],
      ["Tail enders", 6],
      ["Backmarkers", 5],
    ]
  );
  assert.deepStrictEqual(clusters.map((cluster) => cluster.id), ["c1", "c3", "c5", "c6", "c7", "c8"]);
});

// The leader is 0% off themselves, so the first band always has someone in it.
test("a field with one band is all leaders", () => {
  const clusters = computePaceClusters(board(61.442, 61.5, 61.56, 61.7, 62.0));
  assert.strictEqual(clusters.length, 1);
  assert.strictEqual(clusters[0].label, "Leaders");
  assert.strictEqual(clusters[0].count, 5);
});

// The point of a fixed scale: nobody is captioned a backmarker for being 3% off the pace.
test("a close heat has no backmarkers", () => {
  const clusters = computePaceClusters(board(61.442, 61.6, 61.81, 62.05, 62.24, 62.48, 62.7, 62.91, 63.12));
  assert.ok(clusters.length > 1, "it still separates the field");
  assert.ok(!clusters.some((cluster) => cluster.label === "Backmarkers"));
});

// A band keeps its own place whether or not the ones before it are occupied, so a band's
// colour means the same thing in every race.
test("empty bands are dropped but the occupied ones keep their identity", () => {
  // 39.0s leader, then a pilot 6.8% back and one 16.1% back: bands 1, 3 and 5.
  const clusters = computePaceClusters(board(39.029, 41.672, 45.325));
  assert.deepStrictEqual(clusters.map((cluster) => cluster.id), ["c1", "c3", "c5"]);
  assert.deepStrictEqual(
    clusters.map((cluster) => cluster.label),
    ["Leaders", "Contenders", "Pursuit pack"]
  );
});

test("pilots with no qualifying time get their own trailing block", () => {
  const clusters = computePaceClusters(board(30, 30.2, 30.4, 45, 45.2, null, null));
  const last = clusters[clusters.length - 1];
  assert.strictEqual(last.id, "none");
  assert.strictEqual(last.label, "No time");
  assert.strictEqual(last.rangeDisplay, null);
  assert.deepStrictEqual(last.pilotIds, ["6", "7"]);
});

// Every row carries the id of the band it landed in, so an overlay colours a dot without
// joining two published lists itself.
test("each row is stamped with its pace group's id", () => {
  // 0%, 1.7%, 3.3% and 100% off the leader -- exactly double is still "Tail enders" (c7);
  // Backmarkers (c8) starts beyond it.
  const { rows, clusters } = dressBoard(boardRows(["1", 30000], ["2", 30500], ["3", 31000], ["4", 60000]));
  assert.deepStrictEqual(rows.map((row) => row.clusterId), ["c1", "c1", "c2", "c7"]);
  assert.deepStrictEqual(clusters.map((cluster) => cluster.pilotIds), [["1", "2"], ["3"], ["4"]]);
});

// --- movement ----------------------------------------------------------------------
//
// How many places the movement heat moved a pilot on the board: where they stood without it
// -- services/boards.js ranks the group a second time to find out -- against where they
// stand now.

test("places gained is where the pilot stood before the heat, less where they stand now", () => {
  const baselineByPilot = new Map([
    ["1", { position: 3, achieved: true }],
    ["2", { position: 1, achieved: true }],
    ["3", { position: 2, achieved: true }],
  ]);
  const { rows } = dressBoard(boardRows(["1", 60000], ["2", 70000], ["3", 75000]), { baselineByPilot });
  assert.deepStrictEqual(
    rows.map((row) => [row.pilotId, row.baselinePosition, row.placesGained]),
    [
      ["1", 3, 2],
      ["2", 1, -1],
      ["3", 2, -1],
    ]
  );
});

// With nothing finished there is no heat to have moved during. A zero here would read as
// "held station" when the truth is "unknown".
test("with no baseline there is no movement, not a zero", () => {
  const { rows } = dressBoard(boardRows(["1", 60000], ["2", 70000]));
  assert.deepStrictEqual(
    rows.map((row) => [row.placesGained, row.baselinePosition, row.enteredBoard]),
    [
      [null, null, false],
      [null, null, false],
    ]
  );
});

// A pilot setting their first valid window vaults from the bottom of the board. That is not
// "+3 places" -- they held no place to gain from -- and calling it that would put the day's
// biggest mover on someone who has simply arrived. They say so instead, so the pilots they
// displaced are not seen losing places for no visible reason.
test("a pilot with no place before the heat arrives rather than gaining places", () => {
  const baselineByPilot = new Map([
    ["1", { position: 3, achieved: false }],
    ["2", { position: 1, achieved: true }],
    ["3", { position: 2, achieved: true }],
    ["4", { position: 4, achieved: false }],
  ]);
  const { rows } = dressBoard(boardRows(["1", 60000], ["2", 70000], ["3", 75000], ["4", null, 1]), { baselineByPilot });
  const byId = Object.fromEntries(rows.map((row) => [row.pilotId, row]));
  assert.deepStrictEqual([byId["1"].placesGained, byId["1"].enteredBoard], [null, true]);
  assert.deepStrictEqual([byId["2"].placesGained, byId["2"].enteredBoard], [-1, false], "displaced, and it counts");
  assert.strictEqual(byId["3"].placesGained, -1);
  assert.deepStrictEqual([byId["4"].placesGained, byId["4"].enteredBoard], [null, false], "still unranked, so not an arrival");
});

// --- consistency spread -------------------------------------------------------------
//
// The line the form chart splits its quadrants at, and the flag that says a pilot's figure
// is not earned yet. Both exist because the same measure behaves completely differently at
// an event where pilots have flown forty laps and one where they have flown four -- see
// CONSISTENCY_SAMPLE_LAPS.

// A board of pilots with a lap count and a consistency figure each, dressed the way
// services/boards.js dresses one: `consistencyOf` decides which figures are provisional.
function boardWithConsistency(rows) {
  return dressBoard(
    rows.map(([pilotId, laps, pct], idx) => ({
      pilotId,
      scoringMs: 60000 + idx * 1000,
      achieved: true,
      laps,
      ...consistencyOf({ lapConsistencyPct: pct }, laps),
    }))
  );
}

test("the field's median comes from pilots with a real sample, not from lucky short ones", () => {
  // Three pilots with a full event behind them, and three who have flown four laps and
  // scored 100% because those four happened to be close together. Including the latter
  // would drag the line to 100 and push the entire real field into the bottom half.
  const board = boardWithConsistency([
    ["1", 40, 20],
    ["2", 40, 30],
    ["3", 40, 40],
    ["4", 4, 100],
    ["5", 4, 100],
    ["6", 4, 100],
  ]);

  assert.strictEqual(board.consistency.medianPct, 30);
  assert.strictEqual(board.consistency.sampled, 3);
  assert.strictEqual(board.consistency.plotted, 6);
  assert.strictEqual(board.consistency.thin, false);

  // And each row says for itself which kind of figure it is carrying.
  const provisional = board.rows
    .filter((row) => row.lapConsistencyProvisional)
    .map((row) => row.pilotId)
    .sort();
  assert.deepStrictEqual(provisional, ["4", "5", "6"]);
});

test("with nobody at a real sample yet the whole field draws the line, and says so", () => {
  // The first round of an event. There is still a line -- a chart with no divider is worse
  // than one drawn from thin data, because a viewer cannot tell the difference -- but
  // `thin` lets a graphic caption it honestly.
  const board = boardWithConsistency([
    ["1", 3, 33],
    ["2", 3, 67],
    ["3", 3, 100],
  ]);

  assert.strictEqual(board.consistency.medianPct, 67);
  assert.strictEqual(board.consistency.sampled, 3);
  assert.strictEqual(board.consistency.thin, true);
});

test("a field with no consistency figure at all has no line to draw", () => {
  const board = boardWithConsistency([
    ["1", 2, null],
    ["2", 2, null],
  ]);

  assert.strictEqual(board.consistency, null);
  assert.strictEqual(board.rows[0].lapConsistencyProvisional, false);
});

const { computeSectorRecords } = require("../services/raceDeltas");

// A pilot's laps as the sector board reads them, one array of split times per lap.
const splitLaps = (...laps) =>
  laps.map((times, i) => ({ idx: i + 1, sectors: times.map((ms, k) => ({ idx: k + 1, sectorTimeMs: ms })) }));

test("sector records keep the stored record unless this race is quicker, and add up to the ideal lap", () => {
  const lapsByPilot = { a: splitLaps([5000, 6000, 4000]), b: splitLaps([4900, 6100, 4100]) };
  const standings = { bestSectors: { 1: { ms: 4800, pilotId: "x" }, 2: { ms: 6000, pilotId: "x" } } };
  const records = computeSectorRecords({ pilotIds: ["a", "b"], lapsByPilot, standings });
  assert.deepStrictEqual(
    records.sectors.map((s) => [s.idx, s.ms, s.display, s.pilotId, s.setThisHeat]),
    [
      [1, 4800, "4.800", "x", false], // stored, quicker than the race
      [2, 6000, "6.000", "x", false], // the race only equals it: the first to set it keeps it
      [3, 4000, "4.000", "a", true], // nothing stored: this race's
    ]
  );
  assert.deepStrictEqual(records.idealLap, { ms: 14800, display: "14.800" });

  // A split saved mid-race is in the stored records too, and is still this heat's.
  const saved = computeSectorRecords({ pilotIds: ["b"], lapsByPilot, standings: { bestSectors: { 1: { ms: 4900, pilotId: "b" } } } });
  assert.strictEqual(saved.sectors[0].setThisHeat, true);
});

test("a sector nobody has timed holds nulls and leaves no ideal lap", () => {
  const records = computeSectorRecords({ standings: { bestSectors: { 1: { ms: 4800, pilotId: "x" }, 3: { ms: 4000, pilotId: "y" } } } });
  assert.deepStrictEqual(records.sectors[1], { idx: 2, ms: null, display: null, pilotId: null, setThisHeat: false });
  assert.strictEqual(records.idealLap, null);
  assert.deepStrictEqual(computeSectorRecords(), { sectors: [], idealLap: null });
});
// A pilot's laps as the adapters publish them: one flat list, each lap naming its pilot.
const pilotLaps = (pilotId, ...timesMs) => timesMs.map((lapTimeMs, i) => ({ pilotId, idx: i + 1, lapTimeMs }));

test("each lap is toned against the event record, then the pilot's own best, ties included", () => {
  const laps = [...pilotLaps("a", 31000, 30000, 30000, 32000), ...pilotLaps("b", 29000, 29500, 29000)];
  assert.deepStrictEqual(
    toneLaps(laps, 29000).map((lap) => [lap.pilotId, lap.lapTimeMs, lap.status]),
    [
      ["a", 31000, "regular"],
      ["a", 30000, "pilot-best"],
      ["a", 30000, "pilot-best"], // a tie is a best too, as on the sector board and the recap
      ["a", 32000, "regular"],
      ["b", 29000, "event-record"],
      ["b", 29500, "regular"],
      ["b", 29000, "event-record"],
    ]
  );
});

test("a quicker lap from an earlier heat keeps this race's fastest lap off the record tone", () => {
  assert.deepStrictEqual(
    toneLaps(pilotLaps("a", 30000, 31000), 28000).map((lap) => lap.status),
    ["pilot-best", "regular"]
  );
});

test("a lap with no time has no tone, and every lap keeps its other fields", () => {
  const toned = toneLaps([{ pilotId: "a", idx: 1, lapTimeMs: 30000, sectors: [] }, { pilotId: "a", idx: 2, lapTimeMs: null }], null);
  assert.deepStrictEqual(toned, [
    { pilotId: "a", idx: 1, lapTimeMs: 30000, sectors: [], status: "pilot-best", struck: false },
    { pilotId: "a", idx: 2, lapTimeMs: null, status: null, struck: false },
  ]);
});

test("the gap to the last place through: every pilot below the cut, to the same pilot, as a magnitude", () => {
  const { computeThroughGap } = require("../services/raceDeltas");
  const args = {
    order: ["a", "b", "c", "d"],
    places: 2,
    startType: "heads_up",
    hasProgressByPilot: { a: true, b: true, c: true, d: true },
    totalsByPilot: { a: { laps: 3 }, b: { laps: 3 }, c: { laps: 3 }, d: { laps: 2 } },
    crossingTimesByPilot: { a: [10000, 20000, 30000], b: [11000, 22000, 33000], c: [12000, 23000, 32500], d: [14000, 28000] },
  };
  const gaps = computeThroughGap(args);
  assert.strictEqual(gaps.places, 2);
  assert.deepStrictEqual(Object.keys(gaps.byPilot), ["c", "d"]);
  assert.deepStrictEqual(gaps.byPilot.c, { toPilotId: "b", position: 3, gapMs: 500, gapDisplay: "+0.500", band: "neck-and-neck", lapsDown: 0 });
  assert.strictEqual(gaps.byPilot.d.gapMs, 6000, "at the last boundary both crossed");
  assert.strictEqual(gaps.byPilot.d.lapsDown, 1);
  assert.strictEqual(computeThroughGap({ ...args, places: null }), null, "no cut");
  assert.strictEqual(computeThroughGap({ ...args, startType: "lap_only" }), null, "qualifying has no shared clock");
});
