import { Vector3 } from "three";
import { passIndexes } from "../components/track/coursePlan";
import { onGround } from "../components/track/sceneShapes";
import { pointAlong } from "@/lib/trackPath";

// Flying a course's line in the pilots' view: where each stop is, and what is seen from any place on the way.

// How far ahead of an obstacle its stop is, and how far on the pilot looks, in gate openings.
const STAND_OFF = 4;
// The most of the way back to the last obstacle a stop goes, so that the one it is for is always the next.
const SHARE = 0.6;
// Slow enough to follow by eye, in gate openings a second: 7 m/s with outdoor gates.
const PACE = 4.5;
// How far over the line the camera is, in gate openings, or it would be inside it.
const OVER = 0.2;

const wrapped = (along) => ((along % 1) + 1) % 1;

// The flight round a course with a line. Places round the lap are fractions of it.
//   - `stops`, one for each obstacle flown, in order: `{ index, along }`, its entry in the course and where the camera
//     stops to look at it;
//   - `ahead(along)`, which of the stops is for the next obstacle from there, or -1 with none on the course;
//   - `eyes(along)`, the camera there: `{ eye, target }`, the two places as Vector3s;
//   - `metres`, how long the lap is on the ground, and `seconds`, how long flying it takes.
export function flightOf({ plan, line, area, heights }) {
  const { size, aspect } = area;
  const metres = (line.outline.total * size.width) / aspect;
  const openings = (count) => (count * size.gate) / metres;
  const passes = passIndexes(plan);
  const alongs = passes.map((index) => line.alongs[index]);
  const stops = passes.map((index, at) => {
    const gap = wrapped(alongs[at] - alongs.at(at - 1)) || 1;
    return { index, along: wrapped(alongs[at] - Math.min(openings(STAND_OFF), gap * SHARE)) };
  });

  const placeAt = (along) => {
    const { x, y, from, share } = pointAlong(line.outline, along);
    const height = heights[from] + (heights[from + 1] - heights[from]) * share;
    return onGround(area, [x / aspect, y], height);
  };
  return {
    stops,
    metres,
    seconds: metres / (PACE * size.gate),
    ahead(along) {
      const from = alongs.map((there) => wrapped(there - along));
      return from.indexOf(Math.min(...from));
    },
    eyes(along) {
      const up = new Vector3(0, size.gate * OVER, 0);
      return { eye: placeAt(along).add(up), target: placeAt(along + openings(STAND_OFF)).add(up.multiplyScalar(0.5)) };
    },
  };
}
