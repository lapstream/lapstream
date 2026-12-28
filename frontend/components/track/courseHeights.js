import { SAMPLES_PER_PLACE } from "@shared/trackLine.mjs";

// How high things are in the 3D view, in metres, on a course whose gates have an opening `gate` metres across
// (the size given with the track). A stack's gates share the bar between them.

// How thick a gate's frame is, as a share of its opening: a foam sleeve round a pole.
export const FRAME = 0.14;

// How high the middle of the opening at `level` of an obstacle is.
export const openingHeight = ({ raised }, level, gate) => raised + gate * (FRAME + 0.5) + (level - 1) * gate * (1 + FRAME);

// How high the obstacle's top is: a flag nobody has given a height is twice as tall as a gate's opening.
export function topHeight({ kind, high, raised, tall }, gate) {
  return kind === "flag" ? (tall ?? gate * 2) : raised + gate * FRAME + high * gate * (1 + FRAME);
}

// More than once round a flag, the line starts at this share of its height.
const UP_FLAG = 0.8;

// How high the line is where an `entry` of the course says, `over` being that of courseLine's place there, and whether it is
// `level`, as it is through an opening. Null for a control point nobody has given a height.
function knownHeight(entry, obstacle, over, gate) {
  if (entry.controlPoint) return entry.height === undefined ? null : { height: entry.height, level: false };
  if (obstacle.kind === "flag") return { height: topHeight(obstacle, gate) * UP_FLAG * over, level: false };
  return { height: openingHeight(obstacle, entry.level, gate), level: true };
}

// How far round each of the outline's samples is, in its units, with the way from each place to the next gone along at its
// own steady rate. Unlike the distance on the ground it goes on where the line turns straight back over itself, so that the
// turn is a curve up or down and not a point.
function alongSpans({ lengths }) {
  return lengths.map((length, idx) => {
    const start = idx - (idx % SAMPLES_PER_PLACE);
    const end = lengths[start + SAMPLES_PER_PLACE];
    return end === undefined ? length : lengths[start] + ((end - lengths[start]) * (idx - start)) / SAMPLES_PER_PLACE;
  });
}

// How steep the line is at the known height `at`, between `before` and `after`: level at a top or a bottom, and otherwise
// between how steep it is on either side, weighted so that it never overshoots them (Fritsch and Carlson's).
function steepness(before, at, after) {
  const [down, up] = [at.along - before.along, after.along - at.along];
  const [into, out] = [(at.height - before.height) / down, (after.height - at.height) / up];
  if (at.level || !(down > 0 && up > 0) || into * out <= 0) return 0;
  const [a, b] = [2 * up + down, up + 2 * down];
  return (a + b) / (a / into + b / out);
}

// How high the line is at each of its outline's samples. It goes through the middle of each opening, level, and through each
// control point at the height that has, and changes height smoothly on the way to the next: nothing says how high a flag is
// passed, unless the line goes more than once round it. `line` is courseLine's, with an outline.
export function lineHeights({ course, obstacles }, { places, outline }, gate) {
  const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
  const known = places.flatMap(({ entry, over }, mark) => {
    const height = over === undefined ? null : knownHeight(course[entry], byId.get(course[entry].obstacle), over, gate);
    return height ? [{ along: outline.lengths[mark * SAMPLES_PER_PLACE], ...height }] : [];
  });
  if (!known.length) return outline.samples.map(() => openingHeight({ raised: 0 }, 1, gate));
  // The lap is a loop, so the last known height leads on to the first, and back.
  const lapOn = (laps) => known.map((place) => ({ ...place, along: place.along + laps * outline.total }));
  const laps = [-1, 0, 1].flatMap(lapOn);
  const around = laps.map((place, idx) => ({ ...place, steep: idx && laps[idx + 1] ? steepness(laps[idx - 1], place, laps[idx + 1]) : 0 }));
  let next = 1;
  return alongSpans(outline).map((along) => {
    while (around[next].along < along) next += 1;
    const [from, to] = [around[next - 1], around[next]];
    const way = to.along - from.along;
    if (!(way > 0)) return to.height;
    const t = (along - from.along) / way;
    const eased = t * t * (3 - 2 * t);
    return from.height + (to.height - from.height) * eased + way * t * (1 - t) * (from.steep * (1 - t) - to.steep * t);
  });
}
