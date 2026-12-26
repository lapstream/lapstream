const test = require("node:test");
const assert = require("node:assert");
const { computeMarkerSplits, computePaceByPilot, computePositionByPilot, computeSectorTiming } = require("../services/raceDeltas");
const { buildCrossings } = require("../services/lapModel");

// Markers moving sector by sector: whether a track's do, each sector's predicted time, and the
// crossings a marker animates from (docs/track-map-calculations.md, "Timing points").

const ALLOWANCE = 1500;

// One heat of event history, as `standings.timedLapsByPilot` lists it, each lap given as its
// splits in seconds.
function heat(heatId, laps, sessionId = 1) {
  return laps.map((splits, i) => ({
    heatId,
    sessionId,
    lapNumber: i + 1,
    lapTimeMs: splits.reduce((sum, s) => sum + s, 0) * 1000,
    sectorsMs: splits.map((s) => s * 1000),
  }));
}

// The race in progress, as Laps with their sectors.
function race(laps) {
  return laps.map((splits, i) => ({
    idx: i + 1,
    lapTimeMs: splits.reduce((sum, s) => sum + s, 0) * 1000,
    sectors: splits.map((s, j) => ({ idx: j + 1, sectorTimeMs: s * 1000 })),
  }));
}

const sum = (values) => values.reduce((total, v) => total + v, 0);

// A marker corrected at both splits of a lap in three sectors, and one that runs past the first.
const EVERY_SPLIT = { sectors: 3, splits: [1, 2], timingPoints: ["p", "q"] };
const SECOND_SPLIT = { sectors: 3, splits: [2], timingPoints: ["q"] };

const points = (count) => Array.from({ length: count }, (_, idx) => `point-${idx}`);

test("timing points are used when there is one fewer than the sectors timed", () => {
  const known = (sectorCount) => ({ sectorCount, countKnown: true });
  assert.deepStrictEqual(computeSectorTiming({ sectorBoard: known(3), timingPoints: points(2) }), { sectors: 3, timingPoints: 2, inUse: true });
  assert.strictEqual(computeSectorTiming({ sectorBoard: known(3), timingPoints: points(3) }).inUse, false, "one too many");
  assert.strictEqual(computeSectorTiming({ sectorBoard: known(3), timingPoints: points(0) }).inUse, false, "none placed");
  assert.strictEqual(computeSectorTiming({ sectorBoard: known(0), timingPoints: points(2) }).inUse, false, "no sector timing");
  assert.strictEqual(computeSectorTiming({ sectorBoard: known(1), timingPoints: points(0) }).inUse, false, "the line alone is no sector timing");
});

test("a race uses the event's sector count until one of its own laps proves a count", () => {
  const standings = { bestSectors: { 1: {}, 2: {}, 3: {} } };
  const provisional = { sectorCount: 1, countKnown: false };
  assert.deepStrictEqual(computeSectorTiming({ sectorBoard: provisional, standings, timingPoints: points(2) }), { sectors: 3, timingPoints: 2, inUse: true });

  const proved = { sectorCount: 5, countKnown: true };
  assert.strictEqual(computeSectorTiming({ sectorBoard: proved, standings, timingPoints: points(2) }).inUse, false, "the track has changed");
});

test("on race control's timers the points are in use when a split timer stands at one, however many there are", () => {
  const timing = (raceTimingPoints) => computeSectorTiming({ standings: { bestSectors: { 1: {}, 2: {}, 3: {} } }, timingPoints: ["p", "q"], raceTimingPoints });
  assert.deepStrictEqual(timing(["p"]), { sectors: 2, timingPoints: 2, inUse: true });
  assert.strictEqual(timing([null, null]).inUse, false, "none stands at a point");
  assert.deepStrictEqual(timing([]), { sectors: 0, timingPoints: 2, inUse: false }, "no split timers this race, though an earlier one had them");
});

test("a marker is corrected at the splits that can say where its pilot is, each at its point on the map", () => {
  const splitsOf = (raceTimingPoints, workingSplits, timingPoints = ["p", "q", "r"]) =>
    computeMarkerSplits({ entrants: [{ id: "a", workingSplits }], sectorTiming: computeSectorTiming({ timingPoints, raceTimingPoints }), timingPoints, raceTimingPoints }).a;
  assert.deepStrictEqual(splitsOf(["p", "r"], [1, 2]), { sectors: 3, splits: [1, 2], timingPoints: ["p", "r"] }, "past a point with no timer");
  assert.deepStrictEqual(splitsOf(["p", "q", "r"], [1, 3]), { sectors: 4, splits: [1, 3], timingPoints: ["p", "r"] }, "past a quiet one");
  assert.deepStrictEqual(splitsOf(["p", null], [1, 2]), { sectors: 3, splits: [1], timingPoints: ["p"] }, "past one with no point");
  assert.deepStrictEqual(splitsOf(["p", "r"], [1, 2], ["r", "p"]).splits, [1], "never back round the lap, the map having changed");
  assert.strictEqual(splitsOf(["p", "q"], []), null, "with every split quiet it goes lap by lap");
});

test("another timing system's markers are corrected at every split, once the counts match", () => {
  const entrants = [{ id: "a" }];
  assert.deepStrictEqual(computeMarkerSplits({ entrants, sectorTiming: { sectors: 3, inUse: true }, timingPoints: ["p", "q"] }), { a: EVERY_SPLIT });
  assert.deepStrictEqual(computeMarkerSplits({ entrants, sectorTiming: { sectors: 4, inUse: false }, timingPoints: ["p", "q"] }), { a: null });
});

test("without timing points in use there are no sector estimates", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, [[12, 10, 8], [10, 10, 10]]) } });
  assert.strictEqual(pace.a.sectorEstimatesMs, null);
  assert.strictEqual(pace.a.sectorSource, null);
});

test("each sector takes the pilot's usual share of the predicted lap", () => {
  const laps = [[12, 10, 8], [10, 10, 5], [10, 10, 5], [10, 10, 5]];
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, laps) }, raceLapsByPilot: { a: race([[11, 10, 6]]) }, markerSplits: { a: EVERY_SPLIT } });
  assert.strictEqual(pace.a.sectorSource, "pilot");
  // Lap 2 leans half on lap 1 less the allowance: (25 + 25.5) / 2 = 25.25s, split 2:2:1.
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10100, 10100, 5050]);
  assert.ok(Math.abs(sum(pace.a.sectorEstimatesMs) - pace.a.estimateMs) <= 2, "the sectors add up to the lap");
});

test("on lap 1 the start allowance is all in sector 1", () => {
  const laps = [[12, 10, 8], [10, 10, 10], [10, 10, 10], [10, 10, 10]];
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, laps) }, markerSplits: { a: EVERY_SPLIT } });
  assert.strictEqual(pace.a.estimateMs, 30000 + ALLOWANCE);
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

test("a pilot with one or two laps through the sectors blends toward the field's shares", () => {
  const field = { b: heat(1, [[10, 10, 10], [10, 10, 10], [10, 10, 10]]) };
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: { ...field, a: heat(2, [[10, 10, 10], [20, 5, 5]]) },
    raceLapsByPilot: { a: race([[10, 10, 10]]) },
    markerSplits: { a: EVERY_SPLIT },
  });
  assert.strictEqual(pace.a.sectorSource, "blended");
  const [first] = pace.a.sectorEstimatesMs.map((ms) => ms / sum(pace.a.sectorEstimatesMs));
  // Half their own two-thirds share in sector 1, half the field's third.
  assert.ok(Math.abs(first - (0.5 * (2 / 3) + 0.5 * (1 / 3))) < 0.01, `sector 1 share ${first}`);
});

test("before anyone has a flying lap through the sectors, the lap 1s' shares less the allowance", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], raceLapsByPilot: { b: race([[11.5, 10, 10]]) }, markerSplits: { a: EVERY_SPLIT } });
  assert.strictEqual(pace.a.sectorSource, "first-laps");
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

test("with no splits anywhere the sectors share the lap evenly", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], directorEstimateMs: 30000, markerSplits: { a: EVERY_SPLIT } });
  assert.strictEqual(pace.a.sectorSource, "even");
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

test("a lap missing a split doesn't count toward the shares", () => {
  const laps = heat(1, [[10, 10, 10], [10, 10, 10], [10, 10, 10], [10, 10, 10]]);
  laps[2].sectorsMs = [20000, null, 10000];
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: laps }, markerSplits: { a: EVERY_SPLIT } });
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

test("past a split a marker isn't corrected at, the sectors either side of it are predicted as one, from laps that missed it too", () => {
  const laps = heat(1, [[12, 10, 8], [10, 10, 10], [10, 10, 10], [10, 10, 10]]);
  laps[1].sectorsMs = [null, null, 10000];
  const pace = computePaceByPilot({ pilotIds: ["a", "b"], eventLapsByPilot: { a: laps }, markerSplits: { a: SECOND_SPLIT, b: EVERY_SPLIT } });
  assert.strictEqual(pace.a.sectorSource, "pilot", "all three flying laps are of use to it");
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [20000 + ALLOWANCE, 10000]);
  assert.deepStrictEqual(pace.b.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000], "each pilot has their own");
});

// Where a pilot is, with timing points in use, from these laps (in seconds per split) at `nowMs`.
function crossingsAt(laps, { markerSplits = { a: EVERY_SPLIT }, nowMs = 1_100_000, raceStartMs = 1_000_000 } = {}) {
  const lapsData = race(laps);
  return computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings(lapsData) },
    raceStartMs,
    nowMs,
    startType: "heads_up",
    markerSplits,
  }).a.recentCrossings;
}

test("recent crossings are the last four, on the wall clock, the line as point 0", () => {
  assert.deepStrictEqual(crossingsAt([[10, 10, 10], [9, 9, 9]]), [
    { atMs: 1_030_000, laps: 1, point: 0 },
    { atMs: 1_039_000, laps: 1, point: 1 },
    { atMs: 1_048_000, laps: 1, point: 2 },
    { atMs: 1_057_000, laps: 2, point: 0 },
  ]);
});

test("the start counts as the first crossing, so a pilot on lap 1 has somewhere to run from", () => {
  const laps = [{ idx: 1, sectors: [{ idx: 1, sectorTimeMs: 10000 }] }];
  const recent = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings(laps) },
    raceStartMs: 1_000_000,
    nowMs: 1_015_000,
    startType: "heads_up",
    markerSplits: { a: EVERY_SPLIT },
  }).a.recentCrossings;
  assert.deepStrictEqual(recent, [
    { atMs: 1_000_000, laps: 0, point: 0 },
    { atMs: 1_010_000, laps: 0, point: 1 },
  ]);
});

test("a missed final split still ends the lap; another missed split is a sector timer with no crossing", () => {
  const laps = [
    { idx: 1, lapTimeMs: 30000, sectors: [{ idx: 1, sectorTimeMs: 10000 }, { idx: 2, sectorTimeMs: 10000 }] },
    { idx: 2, lapTimeMs: 30000, sectors: [{ idx: 2, sectorTimeMs: 20000 }, { idx: 3, sectorTimeMs: 10000 }] },
  ];
  const recent = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings(laps) },
    raceStartMs: 0,
    nowMs: 70_000,
    startType: "heads_up",
    markerSplits: { a: EVERY_SPLIT },
  }).a.recentCrossings;
  assert.deepStrictEqual(
    recent.map(({ atMs, laps: done, point }) => [atMs, done, point]),
    [
      [20_000, 0, 2],
      [30_000, 1, 0],
      [50_000, 1, 2],
      [60_000, 2, 0],
    ]
  );
});

test("there are no recent crossings unless timing points are in use", () => {
  assert.strictEqual(crossingsAt([[10, 10, 10]], { markerSplits: { a: null } }), null);
});

test("a crossing of a split the marker isn't corrected at is left out, and the rest are counted without it", () => {
  assert.deepStrictEqual(
    crossingsAt([[10, 10, 10], [9, 9, 9]], { markerSplits: { a: SECOND_SPLIT } }).map(({ laps, point }) => [laps, point]),
    [[0, 1], [1, 0], [1, 1], [2, 0]]
  );
});
