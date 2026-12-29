const test = require("node:test");
const assert = require("node:assert");
const { SAMPLES_PER_PLACE, courseLine, turnsOf } = require("../shared/trackLine.mjs");

// The line worked out from a course (docs/design/track-page.md, 6 to 8). Places are on a square drawing area.

const CORNERS = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]];
const corners = CORNERS.map((controlPoint) => ({ controlPoint }));
const obstacle = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 0, high: 1, ...over });
const pass = (id, over = {}) => ({ obstacle: id, level: 1, flown: "through", ...over });
const lineOf = (course, obstacles = [], loneTimingPoints = []) => courseLine({ course, obstacles, loneTimingPoints }, 1);
// The square with `entries` in its top side, which is flown left to right.
const inTopSide = (entries, obstacles) => lineOf([...corners.slice(0, 2), ...entries, ...corners.slice(2)], obstacles);
// Which way the line is going at an entry's own place, as [right, down], each -1, 0 or 1.
function heading({ outline: { samples }, marks }, entry) {
  const at = marks[entry] * SAMPLES_PER_PLACE;
  const [from, to] = [samples.at(at ? at - 1 : -2), samples[at + 1]];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  return [to[0] - from[0], to[1] - from[1]].map((d) => (Math.abs(d) < length * 0.1 ? 0 : Math.sign(d)));
}

test("a course of control points alone is the line through them", () => {
  const { places, marks } = lineOf(corners);
  assert.deepStrictEqual(marks.map((mark) => places[mark].at), CORNERS);
});

test("the line goes straight through a gate that stands across the lap, the way it is set to", () => {
  const facing = (orientation, flown) => heading(inTopSide([pass("g", { flown })], [obstacle("g", [0.5, 0.2], { orientation })]), 2);
  assert.deepStrictEqual(facing(90, "through"), [0, 1]);
  assert.deepStrictEqual(facing(90, "back"), [0, -1]);
});

// A lap that comes from the left, through a gate in the middle, and goes on to `next`.
const pastGate = (flown, next, orientation = 0) => lineOf([{ controlPoint: [0.1, 0.5] }, pass("g", { flown }), ...next], [obstacle("g", [0.5, 0.5], { orientation })]);
// How often the line goes through the opening of that gate, or its frame.
const timesThrough = ({ outline: { samples } }) => samples.filter(([x, y], idx) => idx && x < 0.5 !== samples[idx - 1][0] < 0.5 && Math.abs(y - 0.5) < 0.035).length;

test("a gate is flown the way the lap goes, however it was put down", () => {
  const on = [{ controlPoint: [0.9, 0.5] }, { controlPoint: [0.5, 0.9] }];
  for (const flown of ["through", "back"]) {
    for (const orientation of [0, 40, 180, 320]) {
      const line = pastGate(flown, on, orientation);
      assert.ok(heading(line, 1)[0] > 0, `${flown} at ${orientation}`);
      assert.strictEqual(timesThrough(line), 1);
    }
  }
});

test("a point put over a gate, or beyond it, turns the gate to be flown back", () => {
  const back = { controlPoint: [0.1, 0.7] };
  for (const point of [{ controlPoint: [0.5, 0.5], height: 3 }, { controlPoint: [0.6, 0.45], height: 3 }]) {
    const line = lineOf([{ controlPoint: [0.1, 0.3] }, point, pass("g"), back], [obstacle("g", [0.5, 0.5])]);
    assert.ok(heading(line, 2)[0] < 0);
  }
});

test("where the lap turns back at a gate it is flown as it is set to, and never back through", () => {
  const plan = (flown) => ({ course: [{ controlPoint: [0.1, 0.5] }, pass("g", { flown }), { controlPoint: [0.1, 0.51] }], obstacles: [obstacle("g", [0.5, 0.5])] });
  assert.deepStrictEqual(turnsOf(plan("through"), 1)[1], { entered: "straight", exited: "right" });
  assert.deepStrictEqual(turnsOf(plan("back"), 1)[1], { entered: "left", exited: "straight" });
  for (const [flown, way] of [["through", 1], ["back", -1]]) {
    const line = lineOf(plan(flown).course, plan(flown).obstacles);
    assert.strictEqual(Math.sign(heading(line, 1)[0]), way);
    assert.strictEqual(timesThrough(line), 1, flown);
  }
});

test("a gate level with the flag before it is flown one way however it is turned a little, whatever its entry", () => {
  const row = [obstacle("in", [0.5, 0.45]), obstacle("f", [0.5, 0.5], { kind: "flag" })];
  for (const entered of [undefined, "straight", "left", "right", "over"]) {
    for (const orientation of [155, 170, 175, 180, 185, 190, 205]) {
      const course = [{ controlPoint: [0.1, 0.4] }, pass("in"), pass("f", { flown: "anticlockwise", round: true }), pass("out", { entered }), { controlPoint: [0.1, 0.7] }];
      const line = lineOf(course, [...row, obstacle("out", [0.5, 0.55], { orientation })]);
      assert.strictEqual(heading(line, 3)[0], -1, `${entered} at ${orientation}`);
    }
  }
});

test("the lap starts at the first obstacle itself, not on the way in to it", () => {
  const { points, marks, outline } = lineOf([pass("g"), ...corners.slice(1, 3)], [obstacle("g", [0.5, 0.8], { orientation: 180 })]);
  assert.strictEqual(marks[0], 0);
  assert.deepStrictEqual(points[0], [0.5, 0.8]);
  assert.deepStrictEqual(outline.samples[0], [0.5, 0.8]);
});

// How many times the whole lap goes round the place `[x, y]`, clockwise as seen from above.
function turnsRound({ outline: { samples } }, [x, y]) {
  const angles = samples.map((sample) => Math.atan2(sample[1] - y, sample[0] - x));
  const turned = angles.slice(1).reduce((sum, angle, idx) => sum + Math.atan2(Math.sin(angle - angles[idx]), Math.cos(angle - angles[idx])), 0);
  return Math.round(turned / (2 * Math.PI)) + 0; // never -0
}

test("a flag is passed on the side it is set to, whichever way it stands, or looped round", () => {
  const at = [0.5, 0.2];
  const lap = (over) => [0, 90, 200].map((orientation) => turnsRound(inTopSide([pass("f", over)], [obstacle("f", at, { kind: "flag", orientation })]), at));
  // The lap itself is clockwise, so what is on the right is inside it.
  assert.deepStrictEqual(lap({ flown: "clockwise" }), [1, 1, 1]);
  assert.deepStrictEqual(lap({ flown: "anticlockwise" }), [0, 0, 0]);
  assert.deepStrictEqual(lap({ flown: "clockwise", round: true }), [2, 2, 2]);
  assert.deepStrictEqual(lap({ flown: "anticlockwise", round: true }), [-1, -1, -1]);
});

test("a figure of eight, through a gate and round the flag beside it each way, has no extra turn in it", () => {
  const [low, high] = [[0.3, 0.62], [0.7, 0.4]];
  const obstacles = [
    obstacle("in", [0.33, 0.6], { orientation: 60 }),
    obstacle("low", low, { kind: "flag" }),
    obstacle("high", high, { kind: "flag" }),
    obstacle("out", [0.67, 0.42], { orientation: 60 }),
  ];
  const line = lineOf([{ controlPoint: [0.2, 0.2] }, pass("in"), pass("low", { flown: "clockwise", round: true }), pass("high", { flown: "anticlockwise", round: true }), pass("out"), { controlPoint: [0.8, 0.9] }, { controlPoint: [0.05, 0.9] }], obstacles);
  const between = (from, to, [x, y]) => {
    const angles = line.outline.samples.slice(line.marks[from] * SAMPLES_PER_PLACE, line.marks[to] * SAMPLES_PER_PLACE + 1).map((point) => Math.atan2(point[1] - y, point[0] - x));
    return angles.slice(1).reduce((sum, angle, idx) => sum + Math.atan2(Math.sin(angle - angles[idx]), Math.cos(angle - angles[idx])), 0) / (2 * Math.PI);
  };
  const [first, second] = [between(1, 3, low), between(2, 4, high)];
  assert.ok(first > 0.5 && first < 1.1, `clockwise, and once at most: ${first}`);
  assert.ok(second < -0.5 && second > -1.1, `then the other way: ${second}`);
});

test("the line goes as far from a flag as is asked", () => {
  const at = [0.5, 0.2];
  const furthest = (over) => {
    const { places, marks } = inTopSide([pass("f", { flown: "clockwise", round: true, ...over })], [obstacle("f", at, { kind: "flag" })]);
    const beside = places[marks[2]].at;
    return Math.hypot(beside[0] - at[0], beside[1] - at[1]);
  };
  assert.ok(furthest({ reach: 0.08 }) > furthest() * 2);
});

test("two gates close together keep to their own halves of the way between them", () => {
  const { outline, marks } = inTopSide([pass("a"), pass("b")], [obstacle("a", [0.48, 0.2]), obstacle("b", [0.52, 0.2])]);
  const along = outline.samples.slice(marks[2] * SAMPLES_PER_PLACE, marks[3] * SAMPLES_PER_PLACE + 1).map(([x]) => x);
  assert.deepStrictEqual(along, [...along].sort((a, b) => a - b), "never back on itself");
});

test("a gate flown again the same way is come round to, not backed out of", () => {
  const line = inTopSide([pass("g"), pass("g", { level: 2 })], [obstacle("g", [0.5, 0.2], { high: 2 })]);
  const { outline, marks } = line;
  const between = outline.samples.slice(marks[2] * SAMPLES_PER_PLACE, marks[3] * SAMPLES_PER_PLACE);
  assert.ok(between.some(([, y]) => Math.abs(y - 0.2) > 0.03));
  assert.deepStrictEqual([heading(line, 2), heading(line, 3)], [[1, 0], [1, 0]]);
});

test("a timing point is at its own pass, though the lap comes through that gate twice", () => {
  const gate = obstacle("g", [0.5, 0.2]);
  const course = [...corners.slice(0, 2), pass("g"), ...corners.slice(2), pass("g", { flown: "back", timingPoint: "second" })];
  const { timingPoints, marks, places } = lineOf(course, [gate], [{ id: "early", at: [0.2, 0.5] }]);
  assert.deepStrictEqual(timingPoints.map(({ id }) => id), ["early", "second"], "in the order the lap meets them");
  assert.ok(timingPoints[1].along > 0.6, "near the end, not at the first pass");
  assert.deepStrictEqual(places[marks[2]].at, places[marks[5]].at);
});

test("the line bends one way only between gates that stand round a circle", () => {
  const round = [0, 60, 120, 180, 240, 300].map((degrees) => {
    const angle = (degrees * Math.PI) / 180;
    return obstacle(`g${degrees}`, [0.5 + 0.3 * Math.cos(angle), 0.5 + 0.3 * Math.sin(angle)], { orientation: (degrees + 90) % 360 });
  });
  const { samples } = lineOf(round.map(({ id }) => pass(id)), round).outline;
  const from = samples.map(([x, y]) => Math.hypot(x - 0.5, y - 0.5));
  assert.ok(Math.max(...from) - Math.min(...from) < 0.005, "no bulge at a gate");
});

test("one obstacle, or two control points, is no loop", () => {
  assert.strictEqual(lineOf([pass("g")], [obstacle("g", [0.5, 0.5])], [{ id: "a", at: [0.5, 0.5] }]).outline, null);
  assert.deepStrictEqual(lineOf(corners.slice(0, 2), [], [{ id: "a", at: [0.5, 0.5] }]).timingPoints, []);
});
