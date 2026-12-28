const test = require("node:test");
const assert = require("node:assert");
const { courseLine } = require("../shared/trackLine.mjs");

// The line worked out from a course (docs/design/track-page.md, 6 to 8). Places are on a square drawing area.

const CORNERS = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]];
const bends = CORNERS.map((bend) => ({ bend }));
const obstacle = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 0, high: 1, ...over });
const pass = (id, over = {}) => ({ obstacle: id, level: 1, flown: "through", ...over });
const lineOf = (course, obstacles = [], loneTimingPoints = []) => courseLine({ course, obstacles, loneTimingPoints }, 1);
// The square with `entries` in its top side, which is flown left to right.
const inTopSide = (entries, obstacles) => lineOf([...bends.slice(0, 2), ...entries, ...bends.slice(2)], obstacles);
// Which way the line is going at an entry's own place, as [right, down], each -1, 0 or 1.
function heading({ points, marks }, entry) {
  const [from, to] = [-1, 1].map((step) => points[(marks[entry] + step + points.length) % points.length]);
  return [to[0] - from[0], to[1] - from[1]].map((d) => (Math.abs(d) < 0.01 ? 0 : Math.sign(d)));
}

test("a course of bends alone is the line through them", () => {
  assert.deepStrictEqual(lineOf(bends).points, CORNERS);
});

test("the line goes through a gate the way it faces, or back the other way", () => {
  const facing = (orientation, flown) => heading(inTopSide([pass("g", { flown })], [obstacle("g", [0.5, 0.2], { orientation })]), 2);
  assert.deepStrictEqual(facing(0, "through"), [1, 0]);
  assert.deepStrictEqual(facing(0, "back"), [-1, 0]);
  assert.deepStrictEqual(facing(90, "through"), [0, 1]);
  assert.strictEqual(facing(0, "over")[0], -1, "over the top, then back through");
});

test("the lap starts at the first obstacle itself, not on the way in to it", () => {
  const { points, marks, outline } = lineOf([pass("g"), ...bends.slice(1, 3)], [obstacle("g", [0.5, 0.8], { orientation: 180 })]);
  assert.strictEqual(marks[0], 0);
  assert.deepStrictEqual(points[0], [0.5, 0.8]);
  assert.deepStrictEqual(outline.samples[0], [0.5, 0.8]);
});

test("a flag is passed on the side it is set to, whichever way it is come at", () => {
  const { points, marks } = inTopSide([pass("f")], [obstacle("f", [0.5, 0.25], { kind: "flag", orientation: 270 })]);
  assert.ok(points[marks[2]][1] < 0.25, "over the top of it");
  assert.deepStrictEqual(heading({ points, marks }, 2), [1, 0]);
  const other = lineOf([...bends].reverse().toSpliced(2, 0, pass("f")), [obstacle("f", [0.5, 0.25], { kind: "flag", orientation: 270 })]);
  assert.deepStrictEqual(heading(other, 2), [-1, 0]);
});

test("two gates close together keep to their own halves of the way between them", () => {
  const { points, marks } = inTopSide([pass("a"), pass("b")], [obstacle("a", [0.48, 0.2]), obstacle("b", [0.52, 0.2])]);
  const along = points.slice(marks[2] - 1, marks[3] + 2).map(([x]) => x);
  assert.deepStrictEqual(along, [...along].sort((a, b) => a - b), "never back on itself");
});

test("a gate flown again the same way is come round to, not backed out of", () => {
  const { points, marks } = inTopSide([pass("g"), pass("g", { level: 2 })], [obstacle("g", [0.5, 0.2], { high: 2 })]);
  const between = points.slice(marks[2] + 1, marks[3]);
  assert.ok(between.some(([, y]) => Math.abs(y - 0.2) > 0.03));
  assert.deepStrictEqual([heading({ points, marks }, 2), heading({ points, marks }, 3)], [[1, 0], [1, 0]]);
});

test("a timing point is at its own pass, though the lap comes through that gate twice", () => {
  const gate = obstacle("g", [0.5, 0.2]);
  const course = [...bends.slice(0, 2), pass("g"), ...bends.slice(2), pass("g", { flown: "back", timingPoint: "second" })];
  const { timingPoints, marks, points } = lineOf(course, [gate], [{ id: "early", at: [0.2, 0.5] }]);
  assert.deepStrictEqual(timingPoints.map(({ id }) => id), ["early", "second"], "in the order the lap meets them");
  assert.ok(timingPoints[1].along > 0.6, "near the end, not at the first pass");
  assert.deepStrictEqual(points[marks[2]], points[marks[5]]);
});

test("one obstacle, or two bends, is no loop", () => {
  assert.strictEqual(lineOf([pass("g")], [obstacle("g", [0.5, 0.5])], [{ id: "a", at: [0.5, 0.5] }]).outline, null);
  assert.deepStrictEqual(lineOf(bends.slice(0, 2), [], [{ id: "a", at: [0.5, 0.5] }]).timingPoints, []);
});
