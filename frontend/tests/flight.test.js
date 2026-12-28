import { courseLine } from "@shared/trackLine.mjs";
import { describe, expect, it } from "vitest";
import { lineHeights } from "../components/track/courseHeights";
import { flightOf } from "../viewer/flight";

const AREA = { aspect: 1.5, size: { width: 60, gate: 1.5 } };
const OBSTACLES = [["a", 0.5, 0.8, 180], ["b", 0.2, 0.5, 270], ["c", 0.5, 0.2, 0], ["d", 0.56, 0.2, 0]].map(([id, x, y, orientation]) => ({ id, kind: "gate", name: "", at: [x, y], orientation, high: 1, raised: 0 }));

function flightRound(course) {
  const plan = { obstacles: OBSTACLES, course, loneTimingPoints: [] };
  const line = courseLine(plan, AREA.aspect);
  return { line, flight: flightOf({ plan, line, area: AREA, heights: lineHeights(plan, line, AREA.size.gate) }) };
}
const passes = (...ids) => ids.map((obstacle) => ({ obstacle, level: 1, flown: "through" }));

describe("flying the course", () => {
  it("stops before each obstacle, after the last one, however close they are", () => {
    const { flight } = flightRound([...passes("a", "b"), { controlPoint: [0.25, 0.25] }, ...passes("c", "d")]);
    expect(flight.stops.map(({ index }) => index)).toEqual([0, 1, 3, 4]);
    expect(flight.stops.map(({ along }) => flight.ahead(along))).toEqual([0, 1, 2, 3]);
  });

  it("goes on to the next one once past the last, and round to the first", () => {
    const { line, flight } = flightRound(passes("a", "b", "c"));
    expect(line.alongs.map((along) => flight.ahead(along + 0.01))).toEqual([1, 2, 0]);
  });

  it("can fly a line with nothing standing on it", () => {
    const { flight } = flightRound([[0.2, 0.2], [0.8, 0.2], [0.5, 0.8]].map((controlPoint) => ({ controlPoint })));
    expect(flight.stops).toEqual([]);
    expect(flight.ahead(0.5)).toBe(-1);
    expect(flight.eyes(0.999).eye.toArray().every(Number.isFinite)).toBe(true);
  });
});
