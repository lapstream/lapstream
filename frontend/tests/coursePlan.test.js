import { withTimersMoved } from "@shared/timingPoints.mjs";
import { courseLine, nearestOnOutline } from "@shared/trackLine.mjs";
import { describe, expect, test } from "vitest";
import { asTheyStand, facingTheLap, howFlown, indexOnLine, kindName, moveTarget, notFlown, passName, timingPointsWith, withFlownAgain, withObstacle, withPassAt, withPlaced, withPointReplaced, withSwapped, withoutEntry, withoutPasses } from "../components/track/coursePlan";

// What the Track page does to a course (docs/design/track-page.md, 4 to 7).

const gate = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 0, high: 1, ...over });
const pass = (id, over = {}) => ({ obstacle: id, level: 1, flown: "through", ...over });
const point = (x, y) => ({ controlPoint: [x, y] });
// The start gate, a control point, a two-high gate with a timing point at its top, a control point, and a flag.
const PLAN = {
  course: [pass("start"), point(0.2, 0.2), pass("two", { level: 2, timingPoint: "a" }), point(0.8, 0.2), pass("flag", { flown: "clockwise" })],
  obstacles: [gate("start", [0.5, 0.8]), gate("two", [0.5, 0.2], { high: 2 }), { ...gate("flag", [0.8, 0.8]), kind: "flag" }],
  loneTimingPoints: [{ id: "b", at: [0.8, 0.5] }],
};
const ids = ({ course }) => course.map((entry) => entry.obstacle ?? "point");

test("the arrows change each entry over with the next, and never move the start", () => {
  expect(moveTarget(PLAN, 2, 1)).toBe(3);
  expect(ids(withSwapped(PLAN, 2, 3))).toEqual(["start", "point", "point", "two", "flag"]);
  expect([moveTarget(PLAN, 0, 1), moveTarget(PLAN, 1, -1), moveTarget(PLAN, 4, 1)]).toEqual([null, null, null]);
});

describe("taking an entry away", () => {
  test("takes its obstacle too, unless the lap flies it again", () => {
    expect(withoutEntry(PLAN, 2).obstacles.map(({ id }) => id)).toEqual(["start", "flag"]);
    const twice = withFlownAgain(PLAN, 2);
    expect(withoutEntry(twice, 2).obstacles).toEqual(PLAN.obstacles);
  });

  test("leaves the start/finish line where it was when the start gate goes", () => {
    expect(withoutEntry(PLAN, 0).course[0]).toEqual({ controlPoint: [0.5, 0.8] });
  });

  test("leaves no timing point on the start/finish line", () => {
    const next = withoutEntry({ ...PLAN, course: [point(0.1, 0.5), ...PLAN.course.slice(2)], obstacles: PLAN.obstacles.slice(1) }, 0);
    expect(next.course[0]).toEqual({ obstacle: "two", level: 2, flown: "through" });
  });
});

describe("an obstacle that isn't part of the lap", () => {
  test("stands where it did when every pass of it goes, and the others stay in the lap", () => {
    const left = withoutPasses(withFlownAgain(PLAN, 2), "two");
    expect(ids(left)).toEqual(["start", "point", "point", "flag"]);
    expect(left.obstacles).toEqual(PLAN.obstacles);
    expect(notFlown(left).map(({ id }) => id)).toEqual(["two"]);
  });

  test("is still there after another is removed", () => {
    const left = withoutPasses(PLAN, "flag");
    expect(withoutEntry(left, 2).obstacles.map(({ id }) => id)).toEqual(["start", "flag"]);
  });

  test("leaves the start/finish line where it was when it was the start gate", () => {
    expect(withoutPasses(PLAN, "start").course[0]).toEqual({ controlPoint: [0.5, 0.8] });
  });

  test("goes back into the lap where the line is nearest to it", () => {
    const left = withoutPasses(PLAN, "two");
    const line = courseLine(left, 1);
    const index = indexOnLine(line, nearestOnOutline(line.outline, [0.5, 0.2]));
    expect(ids(withPassAt(left, "two", index))).toEqual(ids(PLAN));
  });
});

test("flying a stack again takes the next gate up, and without the timing point, which is one place in the lap", () => {
  expect(withFlownAgain(PLAN, 2).course.at(-1)).toEqual(pass("two"));
});

test("a stack made lower takes the passes above it down", () => {
  expect(withObstacle(PLAN, "two", { high: 1 }).course[2].level).toBe(1);
});

test("a gate put on a control point takes its place in the lap", () => {
  const next = withPointReplaced(PLAN, 1, { kind: "gate", high: 3 }, { id: "new", orientation: 90 });
  expect(ids(next)).toEqual(["start", "new", "two", "point", "flag"]);
  expect(next.obstacles.at(-1)).toMatchObject({ at: [0.2, 0.2], orientation: 90, high: 3 });
});

test("a timer moved with its obstacle has a new place, still known by its first part", () => {
  expect(timingPointsWith(PLAN, { kind: "obstacle", id: "two" })).toEqual(["a"]);
  const { plan, now } = withTimersMoved(PLAN, ["a"]);
  expect(plan.course[2].timingPoint).toBe(now.get("a"));
  expect(now.get("a")).toMatch(/^a-\w+$/);
  expect(plan.loneTimingPoints).toEqual(PLAN.loneTimingPoints);
});

describe("obstacles put down one after another", () => {
  const lay = (kind, places) => places.reduce((plan, at, index) => withPlaced(plan, { kind, high: 1 }, { index, at, id: String(index) }), { course: [], obstacles: [], loneTimingPoints: [] });
  const turned = (kind, places) => facingTheLap(lay(kind, places), places.map((_, idx) => String(idx)), 1);

  test("gates face the way the lap goes past them", () => {
    const { obstacles } = turned("gate", [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]]);
    expect(obstacles.map(({ orientation }) => orientation)).toEqual([225, 315, 45, 135]);
  });

  test("a new flag is as tall as the last one, and a gate isn't", () => {
    const first = withObstacle(lay("flag", [[0.2, 0.8]]), "0", { tall: 4 });
    const next = withPlaced(withPlaced(first, { kind: "gate" }, { index: 1, at: [0.2, 0.2], id: "gate" }), { kind: "flag" }, { index: 2, at: [0.8, 0.2], id: "flag" });
    expect(next.obstacles.map(({ tall }) => tall)).toEqual([4, undefined, 4]);
  });

  test("flags are on the inside of the turn, whichever way the lap goes, and lean over the line", () => {
    const square = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]];
    const waysOf = (places) => turned("flag", places).course.map(({ flown }) => flown);
    expect(waysOf(square)).toEqual(Array(4).fill("clockwise"));
    expect(waysOf(square.toReversed())).toEqual(Array(4).fill("anticlockwise"));
    const plan = turned("flag", square);
    const outwards = asTheyStand(plan, courseLine(plan, 1), 1).map(({ orientation }) => Math.floor(orientation / 90));
    expect(outwards, "towards their corners").toEqual([1, 2, 3, 0]);
  });

  test("two are flown round, not back through each other", () => {
    const { outline } = courseLine(turned("gate", [[0.2, 0.5], [0.8, 0.5]]), 1);
    const heights = outline.samples.map(([, y]) => y);
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.05);
  });
});

test("an obstacle goes by its name, or by what it is, and which gate of a stack", () => {
  expect(kindName(PLAN.obstacles[1])).toBe("Double gate");
  expect(passName(PLAN, PLAN.course[2])).toBe("Double gate, top");
  expect(passName(withObstacle(PLAN, "two", { name: "Tower" }), pass("two"))).toBe("Tower, bottom");
  expect(howFlown(PLAN, 2)).toBe("Fly straight through the top gate.");
});
