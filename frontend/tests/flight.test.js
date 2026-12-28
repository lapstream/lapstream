import { courseLine } from "@shared/trackLine.mjs";
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { lineHeights } from "../components/track/courseHeights";
import { flightOf, turnedTo } from "../viewer/flight";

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

  it("faces each obstacle from its stop, on a turn too tight for the line to lead to it", () => {
    // "d" is just past "c" and faces back, so the line turns right round between them.
    const { flight } = flightRound([...passes("a", "b", "c"), { obstacle: "d", level: 1, flown: "back" }]);
    flight.stops.forEach(({ along, gaze }, at) => {
      const { eye } = flight.eyes(along);
      const [x, y] = OBSTACLES[at].at;
      const [toX, toZ] = [(x - 0.5) * AREA.size.width - eye.x, ((y - 0.5) * AREA.size.width) / AREA.aspect - eye.z];
      expect((gaze.x * toX + gaze.z * toZ) / (Math.hypot(gaze.x, gaze.z) * Math.hypot(toX, toZ))).toBeCloseTo(1);
    });
  });

  it("doesn't stop on top of a gate the line goes over before it comes back through", () => {
    // Up over "b" from behind, and back down to it: 4 openings before it is right above it.
    const over = [{ controlPoint: [0.2, 0.46], height: 4 }, { controlPoint: [0.2, 0.55], height: 3 }];
    const { flight } = flightRound([...passes("a", "c"), ...over, ...passes("b")]);
    expect(flight.stops[2].gaze.y).toBeGreaterThan(-Math.sin((50 * Math.PI) / 180));
    expect(flight.ahead(flight.stops[2].along)).toBe(2);
  });

  it("turns by the shorter way, with the horizon level", () => {
    const heading = (degrees) => new Vector3(Math.cos((degrees * Math.PI) / 180), 0, Math.sin((degrees * Math.PI) / 180));
    const half = turnedTo(heading(170), heading(-150), 0.5);
    expect(half.distanceTo(heading(-170))).toBeCloseTo(0);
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
