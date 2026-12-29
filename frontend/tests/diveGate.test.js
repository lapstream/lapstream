import { gateKey, passesOf } from "@shared/leaderTrail.mjs";
import { courseLine } from "@shared/trackLine.mjs";
import { describe, expect, it } from "vitest";
import { lightGates } from "../components/lights/lightGates";
import { lineHeights, openingHeight } from "../components/track/courseHeights";
import { comingTo, facingTheLap, howFlown, withDiveFlown, withObstacle } from "../components/track/coursePlan";
import { sidesOf } from "../components/track/diveGate";

const GATE = 1.5;
const AT = [0.5, 0.5];
const around = (degrees, far = 0.25) => [AT[0] + Math.cos((degrees * Math.PI) / 180) * far, AT[1] + Math.sin((degrees * Math.PI) / 180) * far];
// A lap that comes from the left to a dive gate in the middle, which faces right, and goes on to `next` degrees round it, on a
// square `width` metres wide.
function planOf(flown, over = {}, next = 0) {
  const upright = (id, at, orientation) => ({ id, kind: "gate", name: "", at, orientation, high: 1, raised: 0 });
  const obstacles = [upright("from", around(180), 0), { id: "dive", kind: "dive", name: "", at: AT, orientation: 0, high: 1, raised: 0, ...over }, upright("next", around(next), next)];
  const passes = [["from", "through"], ["dive", flown], ["next", "through"]].map(([obstacle, way]) => ({ obstacle, level: 1, flown: way }));
  return { course: [...passes, { controlPoint: [0.5, 0.95] }], obstacles, loneTimingPoints: [] };
}

// Where the line goes in and out of the space under the dive gate's top, in flying order: "top", or which side.
function waysThrough(plan, width) {
  const line = courseLine(plan, 1);
  const dive = plan.obstacles[1];
  const heights = lineHeights(plan, line, { width, gate: GATE });
  const placed = line.outline.samples.map(([x, y], idx) => [((x - AT[0]) * width) / GATE, ((y - AT[1]) * width) / GATE, heights[idx]]);
  const top = (x) => openingHeight(dive, 1, GATE) + (dive.rise ?? 0) * x;
  const within = ([x, y]) => Math.abs(x) < 0.5 && Math.abs(y) < 0.5;
  const inside = (place) => within(place) && place[2] < top(place[0]);
  return placed.flatMap((place, idx) => {
    const before = placed[idx - 1];
    if (!before || inside(place) === inside(before)) return [];
    const [out, there] = inside(place) ? [before, place] : [place, before];
    if (within(out)) return ["top"];
    // Clear of the frame along the top of that side, and of the legs beside it.
    const [x, y, height] = there;
    if (height > top(x) - 0.15 * GATE || Math.min(Math.abs(x), Math.abs(y)) > 0.35) return ["its frame"];
    return [((Math.round((Math.atan2(y, x) * 2) / Math.PI) % 4) + 4) % 4];
  });
}

describe("the line through a dive gate", () => {
  // The line knows the gates only by the map, so ones wider than a fifteenth of it can be clipped.
  const shapes = { flat: {}, sloped: { rise: 1 }, low: { tall: 1 } };
  for (const [shape, over] of Object.entries(shapes)) {
    for (const width of [24, 40, 100]) {
      it(`drops in through the top and out of the side set, ${shape}, on ${width} m`, () => {
        for (const side of [0, 1, 2, 3]) {
          for (const next of [0, 90, 180.5, 270]) expect(waysThrough(planOf("down", { ...over, side }, next), width), `side ${side}, on to ${next}`).toEqual(["top", side]);
        }
      });

      it(`goes in by the side set and climbs out of the top, ${shape}, on ${width} m`, () => {
        for (const side of [0, 1, 2, 3]) {
          for (const next of [0, 90, 180.5, 270]) expect(waysThrough(planOf("up", { ...over, side }, next), width), `side ${side}, on to ${next}`).toEqual([side, "top"]);
        }
      });
    }
  }

  it("leaves by the side nearest the next obstacle where any will do", () => {
    expect([0, 90, 270].map((next) => waysThrough(planOf("down", {}, next), 40)[1])).toEqual([0, 1, 3]);
  });
});

describe("what a dive gate's sides are called", () => {
  const sideCalled = (plan, words) => sidesOf(plan.obstacles[1], plan.course[1].flown, comingTo(plan, 1, 1)).find(([, called]) => called === words)[0];

  it("goes by the way the lap comes to it, however the gate itself is turned", () => {
    for (const orientation of [0, 90, 180, 270]) {
      const plan = planOf("down", { orientation });
      const right = { ...plan, obstacles: plan.obstacles.with(1, { ...plan.obstacles[1], side: sideCalled(plan, "On your right") }) };
      expect(howFlown(right, 1, 1)).toBe("Drop down through the top, then leave on your right.");
      // Down the map is to the right of a drone flying across it.
      expect(waysThrough(right, 40)).toEqual(["top", 1]);
    }
  });

  it("keeps the high side ahead flown down, and facing the pilot flown up", () => {
    const down = facingTheLap(planOf("down", { rise: 1, side: 0, orientation: 135 }), ["dive"], 1);
    expect(howFlown(down, 1, 1)).toBe("Drop down through the top, then leave straight on.");
    const up = withDiveFlown(down, 1, "up");
    expect(howFlown(up, 1, 1)).toBe("Go in by the side facing you, then climb out of the top.");
    expect(facingTheLap(up, ["dive"], 1).obstacles).toEqual(up.obstacles);
  });
});

describe("a dive gate's lights", () => {
  it("can be one on the top and one on the side it has to be left by, and both follow the leader", () => {
    const open = planOf("down");
    expect(lightGates(open).filter(({ at }) => at.obstacle === "dive").map(({ label }) => label)).toEqual(["2. Dive gate"]);
    const plan = withObstacle(open, "dive", { side: 0 });
    expect(lightGates(plan).filter(({ at }) => at.obstacle === "dive").map(({ label }) => label)).toEqual(["2. Dive gate, top", "2. Dive gate, exit"]);
    const flown = passesOf(plan, courseLine(plan, 1));
    expect(flown.map(gateKey)).toEqual(["from:1", "dive:1", "dive:2", "next:1"]);
    expect(flown[1].along).toBe(flown[2].along);
  });
});
