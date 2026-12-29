import { Vector3 } from "three";
import { flagHeight, openingHeight } from "../components/track/courseHeights";
import { passIndexes } from "../components/track/coursePlan";
import { onGround, placeOnLine } from "../components/track/sceneShapes";

// Flying a course's line in the pilots' view: where each stop is, and what is seen from any place on the way.

// How far ahead of an obstacle its stop is, and how far on the pilot looks, in gate openings.
const STAND_OFF = 4;
// The most of the way back to the last obstacle a stop goes, so that the one it is for is always the next.
const SHARE = 0.6;
// A stop looking down more steeply than this is on top of its obstacle, where the line goes over it to come back through.
const TOO_STEEP = (50 * Math.PI) / 180;
// Where else such a stop can be, as shares of the way it would be from its obstacle.
const NEARER = [0.8, 0.7, 0.6, 0.5, 0.4, 0.3];
// How fast the lap can be flown, in gate openings a second: 2, 4.5 and 7.5 m/s with outdoor gates. All are far slower than
// a race, as it is for learning the way round.
const SPEEDS = { slow: 1.4, normal: 3, fast: 5 };
// How far over the line the camera is, in gate openings, or it would be inside it.
const OVER = 0.2;

const wrapped = (along) => ((along % 1) + 1) % 1;

// The middle of what is flown at a `pass` of the course: the opening, or the flag.
function middleOf({ obstacle: id, level }, { obstacles }, area) {
  const obstacle = obstacles.find((one) => one.id === id);
  const { gate } = area.size;
  return onGround(area, obstacle.at, obstacle.kind === "flag" ? obstacle.raised + flagHeight(obstacle, gate) / 2 : openingHeight(obstacle, level, gate));
}

const headingOf = ({ x, z }) => Math.atan2(z, x);
const climbOf = ({ x, y, z }) => Math.atan2(y, Math.hypot(x, z));

// `share` (0..1) of the way round from looking one way to looking another, by the shorter way and with the horizon level.
export function turnedTo(from, to, share) {
  const round = Math.atan2(Math.sin(headingOf(to) - headingOf(from)), Math.cos(headingOf(to) - headingOf(from)));
  const heading = headingOf(from) + round * share;
  const climb = climbOf(from) + (climbOf(to) - climbOf(from)) * share;
  return new Vector3(Math.cos(climb) * Math.cos(heading), Math.sin(climb), Math.cos(climb) * Math.sin(heading));
}

// The flight round a course with a line. Places round the lap are fractions of it.
//   - `stops`, one for each obstacle flown, in order: `{ index, along, gaze }`, its entry in the course, where the
//     camera stops to look at it, and which way that is;
//   - `ahead(along)`, which of the stops is for the next obstacle from there, or -1 with none on the course;
//   - `eyes(along)`, the camera there when flying: `{ eye, gaze }`, its place and the way it looks, on along the line;
//   - `metres`, how long the lap is on the ground, and `secondsAt(speed)`, how long flying it takes at one of SPEEDS.
export function flightOf({ plan, line, area, heights }) {
  const { size, aspect } = area;
  const metres = (line.outline.total * size.width) / aspect;
  const openings = (count) => (count * size.gate) / metres;
  const passes = passIndexes(plan);
  const alongs = passes.map((index) => line.alongs[index]);
  const placeAt = (along) => placeOnLine({ line, area, heights }, along);
  const eyeAt = (along) => placeAt(along).add(new Vector3(0, size.gate * OVER, 0));
  const stops = passes.map((index, at) => {
    const gap = wrapped(alongs[at] - alongs.at(at - 1)) || 1;
    const back = Math.min(openings(STAND_OFF), gap * SHARE);
    const middle = middleOf(plan.course[index], plan, area);
    const stopAt = (share) => {
      const along = wrapped(alongs[at] - back * share);
      return { index, along, gaze: middle.clone().sub(eyeAt(along)).normalize() };
    };
    const usual = stopAt(1);
    if (climbOf(usual.gaze) > -TOO_STEEP) return usual;
    return NEARER.map(stopAt).reduce((best, stop) => (climbOf(stop.gaze) > climbOf(best.gaze) ? stop : best), usual);
  });

  return {
    stops,
    metres,
    secondsAt: (speed) => metres / (SPEEDS[speed] * size.gate),
    ahead(along) {
      const from = alongs.map((there) => wrapped(there - along));
      return from.indexOf(Math.min(...from));
    },
    eyes(along) {
      const eye = eyeAt(along);
      const ahead = placeAt(along + openings(STAND_OFF)).add(new Vector3(0, (size.gate * OVER) / 2, 0));
      return { eye, gaze: ahead.sub(eye).normalize() };
    },
  };
}
