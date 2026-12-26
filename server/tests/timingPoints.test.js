const test = require("node:test");
const assert = require("node:assert");
const { placeSplits, withTimingPoints } = require("../services/timing/timingPoints");

// Which of the track map's timing points each split timer stands at (docs/design/split-timing.md, 9).

test("split timers fill the timing points in course order, and one too many has none", () => {
  assert.deepStrictEqual(placeSplits([null, null], ["a", "b", "c"]), ["a", "b"]);
  assert.deepStrictEqual(placeSplits([null, null, null], ["a", "b"]), ["a", "b", null]);
  assert.deepStrictEqual(placeSplits([null], []), [null]);
});

test("a timer stays at its point whatever is drawn or left empty around it", () => {
  assert.deepStrictEqual(placeSplits(["a", "c"], ["a", "b", "c"]), ["a", "c"], "an empty point between them");
  assert.deepStrictEqual(placeSplits(["a", "c"], ["new", "a", "b", "c"]), ["a", "c"], "a point drawn before them");
});

test("a timer goes with its point when both have moved, though points before it are empty", () => {
  assert.deepStrictEqual(placeSplits(["b"], ["a", "b-2nd", "c"]), ["b-2nd"]);
  assert.deepStrictEqual(placeSplits(["b-2nd"], ["a", "b-3rd", "c"]), ["b-3rd"]);
  assert.deepStrictEqual(placeSplits(["b-2nd"], ["a", "b", "c"]), ["b"], "and back, undone");
});

test("a timer whose point has gone takes a free one between its neighbours', never one past them", () => {
  assert.deepStrictEqual(placeSplits(["a", "gone", "c"], ["a", "b", "c"]), ["a", "b", "c"]);
  assert.deepStrictEqual(placeSplits(["a", "gone", "c"], ["a", "c", "d"]), ["a", null, "c"]);
});

test("two timers never have one point, and points out of order aren't kept", () => {
  assert.deepStrictEqual(placeSplits(["b", "b"], ["a", "b", "c"]), ["b", "c"]);
  assert.deepStrictEqual(placeSplits(["c", "a"], ["a", "b", "c"]), ["c", null]);
});

test("the start/finish timer has no timing point, and with no track map nor has any", () => {
  const timers = [{ type: "laprf", timingPoint: "a" }, { type: "fpvgate" }];
  assert.deepStrictEqual(withTimingPoints(timers, ["a"]), [{ type: "laprf" }, { type: "fpvgate", timingPoint: "a" }]);
  assert.deepStrictEqual(withTimingPoints([timers[1], timers[0]], null), [{ type: "fpvgate" }, { type: "laprf" }]);
  assert.deepStrictEqual(withTimingPoints([], ["a"]), []);
});
