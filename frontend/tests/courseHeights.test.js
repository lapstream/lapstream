import { courseLine, SAMPLES_PER_SPAN } from "@shared/trackLine.mjs";
import { describe, expect, it } from "vitest";
import { lineHeights, openingHeight, topHeight } from "../components/track/courseHeights";

const GATE = 1.5;
const obstacle = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 0, high: 1, raised: 0, ...over });
const pass = (id, over = {}) => ({ obstacle: id, level: 1, flown: "through", ...over });
// A square lap with `entries` in its top side, flown left to right: its line, and the height at each point.
function lap(entries, obstacles) {
  const [a, b, c, d] = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]].map((bend) => ({ bend }));
  const plan = { course: [a, b, ...entries, c, d], obstacles, loneTimingPoints: [] };
  const line = courseLine(plan, 1);
  const heights = lineHeights(plan, line, GATE);
  return { heights, atEntry: (entry) => heights[line.marks[entry] * SAMPLES_PER_SPAN], line };
}

describe("lineHeights", () => {
  it("goes through the middle of the opening flown, however high the gate stands", () => {
    const tower = obstacle("t", [0.4, 0.2], { high: 3 });
    const raised = obstacle("r", [0.65, 0.2], { raised: 2 });
    const { atEntry } = lap([pass("t", { level: 3 }), pass("r")], [tower, raised]);
    expect(atEntry(2)).toBeCloseTo(openingHeight(tower, 3, GATE), 5);
    expect(atEntry(3)).toBeCloseTo(openingHeight(raised, 1, GATE), 5);
    expect(openingHeight(raised, 1, GATE) - openingHeight(obstacle("g", [0, 0]), 1, GATE)).toBeCloseTo(2, 5);
  });

  it("clears the top of a gate it goes over, then comes back through the opening", () => {
    const gate = obstacle("g", [0.5, 0.2], { high: 2 });
    const { heights, atEntry } = lap([pass("g", { flown: "over" })], [gate]);
    expect(Math.max(...heights)).toBeGreaterThan(topHeight(gate, GATE));
    expect(atEntry(2)).toBeCloseTo(openingHeight(gate, 1, GATE), 5);
  });

  it("never goes higher or lower between two gates than they are", () => {
    const [low, high] = [obstacle("l", [0.35, 0.2]), obstacle("h", [0.65, 0.2], { raised: 3 })];
    const { heights, line } = lap([pass("l"), pass("h")], [low, high]);
    expect(heights).toHaveLength(line.outline.samples.length);
    expect(Math.min(...heights)).toBeCloseTo(openingHeight(low, 1, GATE), 5);
    expect(Math.max(...heights)).toBeCloseTo(openingHeight(high, 1, GATE), 5);
    expect(heights[0]).toBeCloseTo(heights.at(-1), 5);
  });

  it("is level on a course with nothing to fly through", () => {
    expect(new Set(lap([], []).heights).size).toBe(1);
  });
});
