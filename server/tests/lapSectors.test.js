const test = require("node:test");
const assert = require("node:assert");
const { sectorsOf, splitTimesOf } = require("../services/timing/lapSectors");

// A lap's sectors from the split timers' crossings (docs/design/split-timing.md): a missed split is a gap
// on either side of it, never a guess, and the sectors of a full lap add up to it.

const LINE = 100000;
// The sectors of a lap flown from the line at LINE, as [seconds, how far into the lap it ended].
const sectors = (splitTimes, { startMs = LINE, endMs = LINE + 30000 } = {}) =>
  sectorsOf({ startMs, fromMs: LINE, endMs, splitTimes }).map(({ seconds, intoLapSeconds }) => [seconds, intoLapSeconds]);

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

test("a pilot's splits are the crossings on their own timer slot at each timer, once any split was timed since the tone", () => {
  const split = (timerSlot, crossings) => ({ seats: [{ pilotId: 7, timerSlot }, { pilotId: 8, timerSlot: 6 }], crossings });
  const crossing = (timerSlot, crossedAtMs) => ({ timerSlot, crossedAtMs });
  const first = split(2, [crossing(6, 500), crossing(2, 3000), crossing(2, 1000), crossing(2, null)]);
  assert.deepStrictEqual(splitTimesOf([first, split(1, [])], 7, 600), [[1000, 3000], []]);
  assert.deepStrictEqual(splitTimesOf([split(2, [crossing(2, 500)]), split(1, [])], 7, 600), [], "nothing since the tone, so no sectors at all");
});
