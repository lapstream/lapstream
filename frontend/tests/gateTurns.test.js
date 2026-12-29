import { courseLine } from "@shared/trackLine.mjs";
import { describe, expect, it } from "vitest";
import { lineHeights, openingHeight, topHeight } from "../components/track/courseHeights";
import { howFlown } from "../components/track/coursePlan";
import { turnOptions } from "../components/track/gateTurns";
import { AT, GATE, around, upright } from "./middleGate";

const pass = (obstacle, over = {}) => ({ obstacle, level: 1, flown: "through", ...over });
// A lap that comes from the left, `from` degrees round it, to a gate in the middle that faces along the map, through it as each of
// `turns` says, and on to `to` degrees round it.
function planOf(turns, { from = 180, to = 0, high = 1 } = {}) {
  const obstacles = [upright("from", around(from), { orientation: from + 180 }), upright("g", AT, { high }), upright("next", around(to), { orientation: to })];
  return { course: [pass("from"), ...turns.map((turn) => pass("g", turn)), pass("next"), { controlPoint: [0.5, 0.95] }], obstacles, loneTimingPoints: [] };
}

// Where the line crosses the plane the middle gate stands in, near it, in flying order: which way, and "through" an opening's
// level, "over" it, "left" or "right" of it as the pilot flies, or "its frame".
function crossings(plan, width) {
  const line = courseLine(plan, 1);
  const gate = plan.obstacles[1];
  const heights = lineHeights(plan, line, { width, gate: GATE });
  const placed = line.outline.samples.map(([x, y], idx) => [((x - AT[0]) * width) / GATE, ((y - AT[1]) * width) / GATE, heights[idx]]);
  return placed.flatMap(([x, y, height], idx) => {
    if (!idx || placed[idx - 1][0] < 0 === x < 0 || Math.abs(y) > 5) return [];
    const way = x < 0 ? "back" : "on";
    if (Math.abs(y) > 0.75) return [`${way}, ${y > 0 === (way === "on") ? "right" : "left"}`];
    if (height > topHeight(gate, GATE) + 0.2 * GATE) return [`${way}, over`];
    const level = Array.from({ length: gate.high }, (_, at) => at + 1).find((each) => Math.abs(openingHeight(gate, each, GATE) - height) < 0.3 * GATE && Math.abs(y) < 0.3);
    return [level ? `${way}, through ${level}` : "its frame"];
  });
}

// The line knows the gates only by the map, so ones wider than a fifteenth of it can be clipped.
describe.each([24, 40, 100])("the line at a gate on %i m", (width) => {
  const lapOf = (turn, over) => crossings(planOf([turn], over), width);

  it.each([
    [{ entered: "left" }, ["on, left", "back, through 1"]],
    [{ entered: "right" }, ["on, right", "back, through 1"]],
    [{ entered: "over" }, ["on, over", "back, through 1"]],
    // A turn to the left has the gate on the pilot's left as they come back, and themselves right of it.
    [{ exited: "left" }, ["on, through 1", "back, right"]],
    [{ exited: "right" }, ["on, through 1", "back, left"]],
    [{ exited: "over" }, ["on, through 1", "back, over"]],
  ])("turns back as asked, wherever the lap comes from and goes: %o", (turn, crossed) => {
    for (const from of [140, 180.5, 220]) {
      for (const to of [150, 179.5, 210]) expect(lapOf(turn, { from, to })).toEqual(crossed);
    }
  });

  it("does both for a lap that goes on", () => {
    expect(lapOf({ entered: "over", exited: "over" })).toEqual(["on, over", "back, through 1", "on, over"]);
    expect(lapOf({ entered: "over", exited: "left" })).toEqual(["on, over", "back, through 1", "on, right"]);
  });

  it("comes out of one gate of a stack before it goes back through the other, up or down", () => {
    for (const levels of [[2, 1], [1, 2]]) {
      const plan = planOf(levels.map((level) => ({ level })), { from: 175, to: 190, high: 2 });
      expect(crossings(plan, width)).toEqual([`on, through ${levels[0]}`, `back, through ${levels[1]}`]);
      const { outline } = courseLine(plan, 1);
      expect(Math.max(...outline.samples.filter(([, y]) => y < 0.6).map(([x]) => x)), "clear of the frame").toBeGreaterThan(0.5 + 0.02);
    }
  });

  it("flies a gate again the same way round the side asked for, by either pass, or over it", () => {
    const again = (first, second) => crossings(planOf([{ level: 2, ...first }, { level: 1, ...second }], { high: 2 }), width);
    const [out, back] = ["on, through 2", "on, through 1"];
    expect(again({}, {})).toEqual([out, "back, left", back]);
    expect(again({ exited: "left" }, {})).toEqual([out, "back, right", back]);
    expect(again({}, { entered: "right" })).toEqual([out, "back, right", back]);
    expect(again({}, { entered: "over" })).toEqual([out, "back, over", back]);
  });
});

describe("what a gate's turns are called", () => {
  const words = (turn, over) => howFlown(planOf([turn], over), 1, 1);

  it("is as on a track walk", () => {
    expect(words({})).toBe("Fly straight through it.");
    expect(words({}, { to: 170 })).toMatch(/^Fly through it, then a reverse exit on the (left|right)\.$/);
    expect(words({ entered: "over", exited: "left" })).toBe("Split-S entry, then a reverse exit on the left.");
    expect(words({ entered: "right" }, { high: 2 })).toMatch(/^Reverse entry on the right, through the bottom gate, then a /);
    expect(words({ exited: "over" }, { to: 170 })).toBe("Fly through it, then a reverse split-S exit.");
  });

  it("offers with one of them set only what goes with it for the other", () => {
    const offered = (turn, field) => turnOptions(planOf([turn]), 1, field, 1).filter(([value, , off]) => value && !off).map(([value]) => value);
    expect(offered({}, "exited")).toEqual(["straight", "left", "right", "over"]);
    expect(offered({ entered: "straight" }, "exited")).toEqual(["straight"]);
    expect(offered({ entered: "left" }, "exited")).toEqual(["left", "right", "over"]);
    expect(offered({ entered: "left" }, "entered")).toEqual(["straight", "left", "right", "over"]);
  });
});
