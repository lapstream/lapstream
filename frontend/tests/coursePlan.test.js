import { withTimersMoved } from "@shared/timingPoints.mjs";
import { courseLine } from "@shared/trackLine.mjs";
import { describe, expect, test } from "vitest";
import { facingTheLap, howFlown, kindName, moveTarget, passName, timingPointsWith, withBendReplaced, withFlownAgain, withObstacle, withPlaced, withSwapped, withoutEntry } from "../components/track/coursePlan";

// What the Track page does to a course (docs/design/track-page.md, 4 to 7).

const gate = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 0, high: 1, ...over });
const pass = (id, over = {}) => ({ obstacle: id, level: 1, flown: "through", ...over });
const bend = (x, y) => ({ bend: [x, y] });
// The start gate, a bend, a two-high gate with a timing point at its top, a bend, and a flag.
const PLAN = {
  course: [pass("start"), bend(0.2, 0.2), pass("two", { level: 2, timingPoint: "a" }), bend(0.8, 0.2), pass("flag")],
  obstacles: [gate("start", [0.5, 0.8]), gate("two", [0.5, 0.2], { high: 2 }), { ...gate("flag", [0.8, 0.8]), kind: "flag" }],
  loneTimingPoints: [{ id: "b", at: [0.8, 0.5] }],
};
const ids = ({ course }) => course.map((entry) => entry.obstacle ?? "bend");

test("the arrows change passes over and leave the bends where they are, and never move the start", () => {
  expect(moveTarget(PLAN, 2, 1)).toBe(4);
  expect(ids(withSwapped(PLAN, 2, 4))).toEqual(["start", "bend", "flag", "bend", "two"]);
  expect([moveTarget(PLAN, 0, 1), moveTarget(PLAN, 2, -1), moveTarget(PLAN, 4, 1)]).toEqual([null, null, null]);
  // On a traced start/finish the first obstacle has nothing before it to change with.
  const traced = { ...PLAN, course: [bend(0.5, 0.9), ...PLAN.course.slice(1)] };
  expect(moveTarget(traced, 2, -1)).toBeNull();
});

describe("taking an entry away", () => {
  test("takes its obstacle too, unless the lap flies it again", () => {
    expect(withoutEntry(PLAN, 2).obstacles.map(({ id }) => id)).toEqual(["start", "flag"]);
    const twice = withFlownAgain(PLAN, 2);
    expect(withoutEntry(twice, 2).obstacles).toEqual(PLAN.obstacles);
  });

  test("leaves the start/finish line where it was when the start gate goes", () => {
    expect(withoutEntry(PLAN, 0).course[0]).toEqual({ bend: [0.5, 0.8] });
  });

  test("leaves no timing point on the start/finish line", () => {
    const next = withoutEntry({ ...PLAN, course: [bend(0.1, 0.5), ...PLAN.course.slice(2)], obstacles: PLAN.obstacles.slice(1) }, 0);
    expect(next.course[0]).toEqual({ obstacle: "two", level: 2, flown: "through" });
  });
});

test("flying a stack again takes the next gate up, and without the timing point, which is one place in the lap", () => {
  expect(withFlownAgain(PLAN, 2).course.at(-1)).toEqual(pass("two"));
});

test("a stack made lower takes the passes above it down", () => {
  expect(withObstacle(PLAN, "two", { high: 1 }).course[2].level).toBe(1);
});

test("a gate put on a bend takes its place in the lap", () => {
  const next = withBendReplaced(PLAN, 1, { kind: "gate", high: 3 }, { id: "new", orientation: 90 });
  expect(ids(next)).toEqual(["start", "new", "two", "bend", "flag"]);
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

  test("flags are passed on the outside of the turn", () => {
    const { obstacles } = turned("flag", [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]]);
    expect(obstacles.map(({ orientation }) => orientation)).toEqual([135, 225, 315, 45]);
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
  expect(howFlown(PLAN, PLAN.course[2], "left")).toBe("Fly straight through the top gate.");
});
