import { SAMPLES_PER_SPAN } from "@shared/trackLine.mjs";

// How high things are in the 3D view, in metres, on a course whose gates have an opening `gate` metres across
// (the size given with the track). A stack's gates share the bar between them.

// How thick a gate's frame is, as a share of its opening: a foam sleeve round a pole.
export const FRAME = 0.14;

// How high the middle of the opening at `level` of an obstacle is.
export const openingHeight = ({ raised }, level, gate) => raised + gate * (FRAME + 0.5) + (level - 1) * gate * (1 + FRAME);

// How high the obstacle's top is: a flag is twice as tall as a gate's opening.
export function topHeight({ kind, high, raised }, gate) {
  return kind === "flag" ? gate * 2 : raised + gate * FRAME + high * gate * (1 + FRAME);
}

// Where a lap goes over the top it clears it by this share of the opening.
const CLEAR = 0.5;

const eased = (t) => t * t * (3 - 2 * t);

// How high the line is at each of its outline's samples. It goes through the middle of each opening, level, and
// changes height smoothly on the way to the next: nothing says how high a bend or a flag is passed. `line` is
// courseLine's, with an outline.
export function lineHeights({ course, obstacles }, { crossings, outline }, gate) {
  const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
  const known = crossings.flatMap((crossing, idx) => {
    if (!crossing) return [];
    const { obstacle: id, level } = course[crossing.entry];
    const obstacle = byId.get(id);
    const middle = openingHeight(obstacle, level, gate);
    const over = topHeight(obstacle, gate) + CLEAR * gate;
    return [{ along: outline.lengths[idx * SAMPLES_PER_SPAN], height: middle + (over - middle) * crossing.over }];
  });
  if (!known.length) return outline.samples.map(() => openingHeight({ raised: 0 }, 1, gate));
  // The lap is a loop, so the last known height leads on to the first, and back.
  const around = [{ ...known.at(-1), along: known.at(-1).along - outline.total }, ...known, { ...known[0], along: known[0].along + outline.total }];
  let next = 1;
  return outline.lengths.map((along) => {
    while (around[next].along < along) next += 1;
    const [from, to] = [around[next - 1], around[next]];
    const way = to.along - from.along;
    return from.height + (to.height - from.height) * eased(way > 0 ? (along - from.along) / way : 1);
  });
}
