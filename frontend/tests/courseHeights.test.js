import { courseLine, SAMPLES_PER_PLACE } from "@shared/trackLine.mjs";
import { describe, expect, it } from "vitest";
import { FLAG_HEIGHTS, flagHeight, lineHeights, openingHeight, topHeight } from "../components/track/courseHeights";

const GATE = 1.5;
const obstacle = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 0, high: 1, raised: 0, ...over });
const pass = (id, over = {}) => ({ obstacle: id, level: 1, flown: "through", ...over });
// A square lap with `entries` in its top side, flown left to right: its line, and the height at each point.
function lap(entries, obstacles) {
  const [a, b, c, d] = [[0.2, 0.8], [0.2, 0.2], [0.8, 0.2], [0.8, 0.8]].map((controlPoint) => ({ controlPoint }));
  const plan = { course: [a, b, ...entries, c, d], obstacles, loneTimingPoints: [] };
  const line = courseLine(plan, 1);
  const heights = lineHeights(plan, line, { width: 40, gate: GATE });
  return { heights, atEntry: (entry) => heights[line.marks[entry] * SAMPLES_PER_PLACE], line };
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

  it("goes through a control point at its height, and past one with none on the way to the next", () => {
    const [low, high] = [obstacle("l", [0.3, 0.2]), obstacle("h", [0.7, 0.2])];
    const { atEntry } = lap([pass("l"), { controlPoint: [0.45, 0.2] }, { controlPoint: [0.55, 0.2], height: 6 }, pass("h")], [low, high]);
    expect(atEntry(4)).toBeCloseTo(6, 5);
    expect(atEntry(3)).toBeGreaterThan(openingHeight(low, 1, GATE));
    expect(atEntry(3)).toBeLessThan(6);
  });

  it("turns up or down in a curve where the line goes straight back over itself", () => {
    const gate = obstacle("g", [0.5, 0.2]);
    const [over, beyond] = [{ controlPoint: [0.5, 0.2], height: 4 }, { controlPoint: [0.6, 0.2], height: 2.5 }];
    const { heights, line } = lap([over, beyond, pass("g", { flown: "back" })], [gate]);
    const tip = line.marks[3] * SAMPLES_PER_PLACE;
    const steep = (idx) => Math.abs(heights[idx + 1] - heights[idx]) / (line.outline.lengths[idx + 1] - line.outline.lengths[idx]);
    expect(steep(tip), "nearly straight down at the end of it").toBeGreaterThan(steep(tip - SAMPLES_PER_PLACE / 2) * 4);
  });

  it("comes down round a flag from above the gates beside it, never climbing on the way", () => {
    const flag = { ...obstacle("f", [0.5, 0.2]), kind: "flag" };
    const gate = obstacle("g", [0.5, 0.17]);
    const { heights, line } = lap([pass("f", { flown: "clockwise", round: true }), pass("g")], [flag, gate]);
    const first = line.places.findIndex(({ entry }) => entry === 2) * SAMPLES_PER_PLACE;
    const down = heights.slice(first, line.marks[3] * SAMPLES_PER_PLACE + 1);
    expect(down[0]).toBeGreaterThan(topHeight(gate, GATE));
    expect(down.at(-1)).toBeCloseTo(openingHeight(gate, 1, GATE), 5);
    expect(down.every((height, idx) => !idx || height <= down[idx - 1] + 1e-9)).toBe(true);
  });

  it("never goes higher or lower between two gates than they are", () => {
    const [low, high] = [obstacle("l", [0.35, 0.2]), obstacle("h", [0.65, 0.2], { raised: 3 })];
    const { heights, line } = lap([pass("l"), pass("h")], [low, high]);
    expect(heights).toHaveLength(line.outline.samples.length);
    expect(Math.min(...heights)).toBeCloseTo(openingHeight(low, 1, GATE), 5);
    expect(Math.max(...heights)).toBeCloseTo(openingHeight(high, 1, GATE), 5);
    expect(heights[0]).toBeCloseTo(heights.at(-1), 5);
  });

  it("stands a flag on what raises it, and nothing under a gate changes with the flag's own size", () => {
    const flag = { ...obstacle("f", [0.5, 0.2]), kind: "flag" };
    expect(topHeight({ ...flag, raised: 2 }, GATE) - topHeight(flag, GATE)).toBeCloseTo(2, 5);
    expect(FLAG_HEIGHTS).toContain(flagHeight(flag, GATE));
    expect(FLAG_HEIGHTS).toContain(flagHeight(flag, 0.71));
  });

  it("is level on a course with nothing to fly through", () => {
    expect(new Set(lap([], []).heights).size).toBe(1);
  });
});
