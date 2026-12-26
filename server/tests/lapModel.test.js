const test = require("node:test");
const assert = require("node:assert");
const {
  buildCrossings,
  buildCrossingsByPilot,
  crossingTimesByPilot,
  groupLapsByPilot,
} = require("../services/lapModel");
const { crossingTimesFromLaps } = require("../services/raceDeltas");

// A lap with evenly split sectors summing to the lap time, which is the invariant the
// crossing maths relies on.
function lapWithSectors(idx, lapTimeMs, sectorCount) {
  const each = lapTimeMs / sectorCount;
  return {
    idx,
    lapTimeMs,
    sectors: Array.from({ length: sectorCount }, (_, i) => ({
      idx: i + 1,
      lapIdx: idx,
      sectorTimeMs: each,
    })),
  };
}

test("groupLapsByPilot buckets by pilot and orders by lap number", () => {
  const grouped = groupLapsByPilot([
    { pilotId: "a", idx: 3, lapTimeMs: 30000 },
    { pilotId: "b", idx: 1, lapTimeMs: 40000 },
    { pilotId: "a", idx: 1, lapTimeMs: 20000 },
    { pilotId: "a", idx: 2, lapTimeMs: 25000 },
  ]);
  assert.deepStrictEqual(Object.keys(grouped).sort(), ["a", "b"]);
  assert.deepStrictEqual(
    grouped.a.map((l) => l.idx),
    [1, 2, 3],
    "out-of-order input must be sorted, because bestConsecutive relies on adjacency"
  );
});

test("groupLapsByPilot drops laps with no pilot id rather than bucketing them", () => {
  // These used to reach the overlays as an "undefined" tile.
  const grouped = groupLapsByPilot([
    { idx: 1, lapTimeMs: 20000 },
    { pilotId: null, idx: 1, lapTimeMs: 20000 },
    { pilotId: "a", idx: 1, lapTimeMs: 20000 },
  ]);
  assert.deepStrictEqual(Object.keys(grouped), ["a"]);
});

test("groupLapsByPilot coerces numeric pilot ids to strings", () => {
  const grouped = groupLapsByPilot([{ pilotId: 7, idx: 1, lapTimeMs: 20000 }]);
  assert.deepStrictEqual(Object.keys(grouped), ["7"]);
});

test("crossings accumulate across laps and label each with its lap and sector", () => {
  const crossings = buildCrossings([
    lapWithSectors(1, 21000, 3),
    lapWithSectors(2, 18000, 3),
  ]);
  assert.deepStrictEqual(crossings.times, [7000, 14000, 21000, 27000, 33000, 39000]);
  assert.deepStrictEqual(crossings.lapOf, [1, 1, 1, 2, 2, 2]);
  assert.deepStrictEqual(crossings.sectorOf, [1, 2, 3, 1, 2, 3]);
});

test("the final sector of a lap IS the lap line and is not counted twice", () => {
  // Sector times sum to the lap time, so pushing a separate lap-line boundary would
  // put two crossings at the same instant and make every gap off by one.
  const crossings = buildCrossings([lapWithSectors(1, 30000, 3)]);
  assert.strictEqual(crossings.times.length, 3);
  assert.strictEqual(crossings.times.at(-1), 30000);
});

// Splits can sum a float step past their lap. Taken as summed, the line read as a split into the
// next lap and moved a pilot up a place on track (a mock race after race frame 1c, 14 Nov).
test("the final sector is crossed at the lap's own time, whatever its splits sum to", () => {
  assert.ok(10000.1 + 20000.2 > 30000.3, "the premise: these sum past the lap");
  const lap = { idx: 1, lapTimeMs: 30000.3, sectors: [10000.1, 20000.2].map((ms, i) => ({ idx: i + 1, sectorTimeMs: ms })) };
  const crossings = buildCrossings([lap]);
  assert.deepStrictEqual(crossings.times, [10000.1, 30000.3]);
  assert.deepStrictEqual(crossings.lapLineMs, [30000.3]);
});

test("a lap with no sector data contributes a single lap-line crossing", () => {
  const crossings = buildCrossings([{ idx: 1, lapTimeMs: 30000, sectors: [] }]);
  assert.deepStrictEqual(crossings.times, [30000]);
  assert.deepStrictEqual(crossings.lapOf, [1]);
  assert.deepStrictEqual(crossings.sectorOf, [null], "null sector means lap-line only");
});

test("sector timing can start part way through a race without corrupting the total", () => {
  // Mixed input: lap 1 has splits, lap 2 does not. The base must still advance by the
  // full lap time in both cases or every later crossing drifts.
  const crossings = buildCrossings([
    lapWithSectors(1, 21000, 3),
    { idx: 2, lapTimeMs: 18000, sectors: [] },
  ]);
  assert.deepStrictEqual(crossings.times, [7000, 14000, 21000, 39000]);
  assert.deepStrictEqual(crossings.sectorOf, [1, 2, 3, null]);
});

test("a lap still in progress contributes its banked sectors but does not advance the base", () => {
  // No lapTimeMs yet: the pilot is mid-lap. Their crossed sector timers must still count, or
  // positions freeze at the lap line until the lap completes.
  const crossings = buildCrossings([
    lapWithSectors(1, 21000, 3),
    { idx: 2, lapTimeMs: null, sectors: [{ idx: 1, sectorTimeMs: 6000 }] },
  ]);
  assert.deepStrictEqual(crossings.times, [7000, 14000, 21000, 27000]);
  assert.deepStrictEqual(crossings.lapOf, [1, 1, 1, 2]);
});

test("sectors with no usable time are skipped without shifting later crossings", () => {
  const crossings = buildCrossings([
    {
      idx: 1,
      lapTimeMs: 21000,
      sectors: [
        { idx: 1, sectorTimeMs: 7000 },
        { idx: 2, sectorTimeMs: null },
        { idx: 3, sectorTimeMs: 14000 },
      ],
    },
  ]);
  assert.deepStrictEqual(crossings.times, [7000, 21000]);
  assert.deepStrictEqual(crossings.sectorOf, [1, 3]);
});

test("empty and missing input produce empty crossings rather than throwing", () => {
  const empty = { times: [], lapOf: [], sectorOf: [], lapLineMs: [], completedMs: 0, completedLaps: 0 };
  assert.deepStrictEqual(buildCrossings([]), empty);
  assert.deepStrictEqual(buildCrossings(null), empty);
});

test("completedMs and completedLaps count only laps that actually finished", () => {
  // A lap in progress has banked sectors but no lap time. Counting it would move the
  // lap-start anchor into a lap the pilot has not finished, dropping their marker.
  const crossings = buildCrossings([
    { idx: 1, lapTimeMs: 21000, sectors: [{ idx: 1, sectorTimeMs: 7000 }, { idx: 2, sectorTimeMs: 14000 }] },
    { idx: 2, lapTimeMs: 18000, sectors: [] },
    { idx: 3, lapTimeMs: null, sectors: [{ idx: 1, sectorTimeMs: 6000 }] },
  ]);
  assert.strictEqual(crossings.completedLaps, 2);
  assert.strictEqual(crossings.completedMs, 39000, "21000 + 18000; the partial lap adds nothing");
  assert.strictEqual(
    crossings.times.at(-1),
    45000,
    "the in-progress sector still produces a crossing at 39000 + 6000"
  );
});

test("lapLineMs keeps every lap line, even when a lap's final split was missed", () => {
  // Lap 1's last split never registered, so `times` has no crossing at its lap line --
  // a pilot ordered by counting `times` would be a lap down for the rest of the race.
  const crossings = buildCrossings([
    { idx: 1, lapTimeMs: 21000, sectors: [{ idx: 1, sectorTimeMs: 7000 }, { idx: 2, sectorTimeMs: 7000 }] },
    { idx: 2, lapTimeMs: 20000, sectors: [] },
    { idx: 3, lapTimeMs: null, sectors: [{ idx: 1, sectorTimeMs: 6000 }] },
  ]);
  assert.deepStrictEqual(crossings.times, [7000, 14000, 41000, 47000]);
  assert.deepStrictEqual(crossings.lapLineMs, [21000, 41000], "one per completed lap, none for lap 3");
});

test("crossingTimesByPilot puts each pilot's time at a timing point in the same place", () => {
  const byPilot = buildCrossingsByPilot({
    a: [lapWithSectors(1, 21000, 3)],
    b: [{ idx: 1, lapTimeMs: 24000, sectors: [] }],
  });
  assert.deepStrictEqual(crossingTimesByPilot(byPilot), {
    a: [7000, 14000, 21000],
    b: [null, null, 24000],
  });
  assert.deepStrictEqual(crossingTimesByPilot({ b: byPilot.b }), { b: [24000] }, "with no splits, the lap lines alone");
});

// A lap of three sectors on our own timers, its first split missed: how long the sectors either side
// of it took isn't known, but the second split still says how far into the lap it was.
const FIRST_SPLIT_MISSED = (idx, lapTimeMs, secondSplitMs) => ({
  idx,
  lapTimeMs,
  sectors: [
    { idx: 1, sectorTimeMs: null, intoLapMs: null },
    { idx: 2, sectorTimeMs: null, intoLapMs: secondSplitMs },
    ...(lapTimeMs === null ? [] : [{ idx: 3, sectorTimeMs: lapTimeMs - secondSplitMs, intoLapMs: lapTimeMs }]),
  ],
});

test("a split after a missed one is crossed at its own time", () => {
  const crossings = buildCrossings([lapWithSectors(1, 21000, 3), FIRST_SPLIT_MISSED(2, 20000, 13000), FIRST_SPLIT_MISSED(3, null, 12500)]);
  assert.deepStrictEqual(crossings.times, [7000, 14000, 21000, 34000, 41000, 53500]);
  assert.deepStrictEqual(crossings.sectorOf, [1, 2, 3, 2, 3, 2]);
});

test("a missed split leaves a gap in a pilot's times, not every later one against the wrong point", () => {
  const byPilot = buildCrossingsByPilot({
    a: [lapWithSectors(1, 21000, 3), lapWithSectors(2, 21000, 3)],
    b: [FIRST_SPLIT_MISSED(1, 24000, 16000), lapWithSectors(2, 21000, 3)],
  });
  assert.deepStrictEqual(crossingTimesByPilot(byPilot), {
    a: [7000, 14000, 21000, 28000, 35000, 42000],
    b: [null, 16000, 24000, 31000, 38000, 45000],
  });
});

test("raceDeltas.crossingTimesFromLaps still returns exactly the times array", () => {
  // It is now a wrapper over buildCrossings. Several callers use the old name, and the
  // gap maths depends on the values being unchanged.
  const laps = [lapWithSectors(1, 21000, 3), { idx: 2, lapTimeMs: 18000, sectors: [] }];
  assert.deepStrictEqual(crossingTimesFromLaps(laps), buildCrossings(laps).times);
  assert.deepStrictEqual(crossingTimesFromLaps(laps), [7000, 14000, 21000, 39000]);
});
