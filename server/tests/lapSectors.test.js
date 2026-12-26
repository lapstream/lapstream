const test = require("node:test");
const assert = require("node:assert");
const { sectorsOf, splitsInLap, splitsTiming } = require("../services/timing/lapSectors");
const { scoreSplits } = require("../services/timing/scoreSplits");

// A lap's sectors from the split timers' crossings (docs/design/split-timing.md): a missed split is a gap
// on either side of it, never a guess, and the sectors of a full lap add up to it.

const LINE = 100000;
// The split timers, one for each of `splitTimes`, scored for a race whose tone was at `toneAtMs` and whose pilot 7,
// on timer slot 1 of each, passed the line at `passes`.
const scored = (splitTimes, passes, toneAtMs = LINE - 10000) =>
  scoreSplits(
    splitTimes.map((times, idx) => ({ split: idx + 1, seats: [{ pilotId: 7, timerSlot: 1 }], crossings: times.map((crossedAtMs, at) => ({ id: at + 1, timerSlot: 1, crossedAtMs })) })),
    { score: { pilots: [{ pilotId: 7, finishedAtMs: null, passes: passes.map((atMs) => ({ atMs })) }], endsAtMs: null }, toneAtMs, changes: [] }
  );
// The sectors of a lap flown from the line at LINE, as [seconds, how far into the lap it ended].
const sectors = (splitTimes, { startMs = LINE, endMs = LINE + 30000 } = {}) =>
  sectorsOf({ startMs, endMs, passedAtMs: splitsInLap(scored(splitTimes, [LINE, ...(endMs === null ? [] : [endMs])]), 7, 1) }).map(({ seconds, intoLapSeconds }) => [seconds, intoLapSeconds]);

test("a lap through every split: each sector ends at one, the last at the line", () => {
  assert.deepStrictEqual(sectors([[LINE + 9000.4], [LINE + 21000]]), [[9, 9], [12, 21], [9, 30]]);
  assert.deepStrictEqual(sectors([]), [], "and no sectors with no split timers");
});

test("a missed split leaves the sectors either side of it with no time, and the rest as flown", () => {
  assert.deepStrictEqual(sectors([[], [LINE + 21000]]), [[null, null], [null, 21], [9, 30]]);
  assert.deepStrictEqual(sectors([[LINE + 9000], []]), [[9, 9], [null, null], [null, 30]]);
  assert.deepStrictEqual(sectors([[], []]), [[null, null], [null, null], [null, 30]]);
});

test("each split is its timer's first crossing in the lap after the split before, whatever else it saw", () => {
  const first = [LINE - 5000, LINE + 9000, LINE + 9700, LINE + 39000];
  const second = [LINE + 4000, LINE + 21000];
  assert.deepStrictEqual(sectors([first, second]), [[9, 9], [12, 21], [9, 30]]);
});

test("lap 1 of a heads-up race: sector 1 runs from the tone, and a split before the line isn't one", () => {
  assert.deepStrictEqual(sectors([[LINE - 1000, LINE + 9000], [LINE + 21000]], { startMs: LINE - 4000 }), [[13, 13], [12, 25], [9, 34]]);
});

test("the lap in progress has the sectors up to its last split so far", () => {
  const flying = { endMs: null };
  assert.deepStrictEqual(sectors([[], []], flying), []);
  assert.deepStrictEqual(sectors([[LINE + 9000], []], flying), [[9, 9]]);
  assert.deepStrictEqual(sectors([[], [LINE + 21000]], flying), [[null, null], [null, 21]]);
});

test("a race has sectors once a split timer has timed somebody in a lap", () => {
  assert.strictEqual(splitsTiming(scored([[LINE + 9000], []], [LINE])).length, 2);
  assert.deepStrictEqual(splitsTiming(scored([[LINE - 5000], []], [LINE])), [], "before the holeshot is in no lap");
  assert.deepStrictEqual(splitsTiming(scored([[], []], [LINE, LINE + 30000])), []);
});
