const test = require("node:test");
const assert = require("node:assert");
const { computePaceByPilot, computePositionByPilot, computeSectorTiming } = require("../services/raceDeltas");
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

test("without timing points in use there are no sector estimates", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, [[12, 10, 8], [10, 10, 10]]) } });
  assert.strictEqual(pace.a.sectorEstimatesMs, null);
  assert.strictEqual(pace.a.sectorSource, null);
});

test("each sector takes the pilot's usual share of the predicted lap", () => {
  const laps = [[12, 10, 8], [10, 10, 5], [10, 10, 5], [10, 10, 5]];
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, laps) }, raceLapsByPilot: { a: race([[11, 10, 6]]) }, markerSectors: 3 });
  assert.strictEqual(pace.a.sectorSource, "pilot");
  // Lap 2 leans half on lap 1 less the allowance: (25 + 25.5) / 2 = 25.25s, split 2:2:1.
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10100, 10100, 5050]);
  assert.ok(Math.abs(sum(pace.a.sectorEstimatesMs) - pace.a.estimateMs) <= 2, "the sectors add up to the lap");
});

test("on lap 1 the start allowance is all in sector 1", () => {
  const laps = [[12, 10, 8], [10, 10, 10], [10, 10, 10], [10, 10, 10]];
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, laps) }, markerSectors: 3 });
  assert.strictEqual(pace.a.estimateMs, 30000 + ALLOWANCE);
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

test("a pilot with one or two laps through the sectors blends toward the field's shares", () => {
  const field = { b: heat(1, [[10, 10, 10], [10, 10, 10], [10, 10, 10]]) };
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: { ...field, a: heat(2, [[10, 10, 10], [20, 5, 5]]) },
    raceLapsByPilot: { a: race([[10, 10, 10]]) },
    markerSectors: 3,
  });
  assert.strictEqual(pace.a.sectorSource, "blended");
  const [first] = pace.a.sectorEstimatesMs.map((ms) => ms / sum(pace.a.sectorEstimatesMs));
  // Half their own two-thirds share in sector 1, half the field's third.
  assert.ok(Math.abs(first - (0.5 * (2 / 3) + 0.5 * (1 / 3))) < 0.01, `sector 1 share ${first}`);
});

test("before anyone has a flying lap through the sectors, the lap 1s' shares less the allowance", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], raceLapsByPilot: { b: race([[11.5, 10, 10]]) }, markerSectors: 3 });
  assert.strictEqual(pace.a.sectorSource, "first-laps");
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

test("with no splits anywhere the sectors share the lap evenly", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], directorEstimateMs: 30000, markerSectors: 3 });
  assert.strictEqual(pace.a.sectorSource, "even");
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

test("a lap missing a split doesn't count toward the shares", () => {
  const laps = heat(1, [[10, 10, 10], [10, 10, 10], [10, 10, 10], [10, 10, 10]]);
  laps[2].sectorsMs = [20000, null, 10000];
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: laps }, markerSectors: 3 });
  assert.deepStrictEqual(pace.a.sectorEstimatesMs, [10000 + ALLOWANCE, 10000, 10000]);
});

// Where a pilot is, with timing points in use, from these laps (in seconds per split) at `nowMs`.
function crossingsAt(laps, { markerSectors = 3, nowMs = 1_100_000, raceStartMs = 1_000_000 } = {}) {
  const lapsData = race(laps);
  return computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings(lapsData) },
    raceStartMs,
    nowMs,
    startType: "heads_up",
    markerSectors,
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
    markerSectors: 3,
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
    markerSectors: 3,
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
  assert.strictEqual(crossingsAt([[10, 10, 10]], { markerSectors: 0 }), null);
});
