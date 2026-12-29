import { SAMPLES_PER_PLACE } from "@shared/trackLine.mjs";
import { sideAngle } from "@shared/openings.mjs";

// How high things are in the 3D view, in metres, on a course whose gates have an opening `gate` metres across
// (the size given with the track). A stack's gates share the bar between them.

// A common racing gate's opening, for one nobody has measured.
export const USUAL_GATE = 1.5;
// How thick a gate's frame is, as a share of its opening: a foam sleeve round a pole.
export const FRAME = 0.14;

// The steps heights are set in: finer for indoor gates, which are small.
export const heightStep = (gate) => (gate >= 1 ? 0.5 : 0.1);
const inSteps = (metres, gate, round) => {
  const step = heightStep(gate);
  return Number((Math.max(1, round(metres / step)) * step).toFixed(1));
};

// The heights a flag can be: the usual sizes, from an indoor one to the tallest feather flag.
export const FLAG_HEIGHTS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6];
// How tall a flag is. One nobody has given a height is about twice as tall as a gate's opening.
export const flagHeight = ({ tall }, gate) => tall ?? FLAG_HEIGHTS.reduce((best, height) => (Math.abs(height - gate * 2) < Math.abs(best - gate * 2) ? height : best));

// How high a dive gate's top is, at its low side if it slopes.
export const diveHeight = ({ tall }, gate) => tall ?? inSteps(gate * 1.25, gate, Math.round);
// How much higher its high side is to begin with.
export const usualRise = (gate) => inSteps(gate / 2, gate, Math.ceil);
// How high its top is `share` of a gate from its middle towards the high side.
const slopeAt = (obstacle, share, gate) => diveHeight(obstacle, gate) + (obstacle.rise ?? 0) * (0.5 + share);

// How high the middle of the opening at `level` of an obstacle is, a dive gate's being its top.
export const openingHeight = (obstacle, level, gate) =>
  obstacle.kind === "dive" ? slopeAt(obstacle, 0, gate) : obstacle.raised + gate * (FRAME + 0.5) + (level - 1) * gate * (1 + FRAME);

// How high the obstacle's top is.
export function topHeight(obstacle, gate) {
  if (obstacle.kind === "flag") return obstacle.raised + flagHeight(obstacle, gate);
  if (obstacle.kind === "dive") return slopeAt(obstacle, 0.5, gate);
  return obstacle.raised + gate * FRAME + obstacle.high * gate * (1 + FRAME);
}

// More than once round a flag, the line starts at this share of its height.
const UP_FLAG = 0.8;

// How high the line is where an `entry` of the course says, `over` being that of courseLine's place there, and whether it is
// `level`, as it is through an upright opening. Null for a control point nobody has given a height.
function knownHeight(entry, obstacle, over, gate) {
  if (entry.controlPoint) return entry.height === undefined ? null : { height: entry.height, level: false };
  if (obstacle.kind === "flag") return { height: obstacle.raised + flagHeight(obstacle, gate) * UP_FLAG * over, level: false };
  if (obstacle.kind === "dive") return { height: over ? topHeight(obstacle, gate) + gate * DIVE.over : openingHeight(obstacle, 1, gate), level: Boolean(over) };
  return { height: over ? topHeight(obstacle, gate) + gate * OVER_GATE : openingHeight(obstacle, entry.level, gate), level: true };
}

// How far over the top of a gate the line crosses it to turn and come back through, in gates.
const OVER_GATE = 0.5;
// How the line goes through a dive gate, in gates: how far over its top it crosses to turn and come back, how high over
// that it is before it drops in, and how far down it is by the side it leaves through, half a gate on.
const DIVE = { over: 1.3, before: 0.8, above: 0.6, below: [0.35, 0.6] };

// The heights either side of the middle of a dive gate, there at `along` with the `height` of its top, as `{ along, height,
// level }`: high before it and low after, and the other way round flown up. `ahead` is the angle the line goes there, and
// `metres` how many one of the outline's units is.
function besideDive({ obstacle, flown, along, height, ahead }, gate, metres) {
  const step = flown === "down" ? 1 : -1;
  // How far the line goes towards the high side, 1 for straight at it.
  const uphill = Math.cos(ahead - sideAngle(obstacle, 0)) * step;
  const [least, most] = DIVE.below.map((share) => share * gate);
  const down = Math.max(least, Math.min(most, height / 2));
  const above = { height: slopeAt(obstacle, -uphill / 2, gate) + gate * DIVE.above, level: false };
  const below = { height: Math.max(height * 0.4, Math.min(height - down, slopeAt(obstacle, uphill / 2, gate) - least)), level: false };
  return [
    { along: along - (step * DIVE.before * gate) / metres, ...above },
    { along: along + (step * 0.5 * gate) / metres, ...below },
  ];
}

// Heights in order round a lap `total` long, from `known` ones, some with those `beside` them. These keep to their own half of the
// way to the next known height, which can be nearer than they would be.
function inOrder(known, total) {
  return known
    .flatMap(({ beside = [], ...place }, idx) => {
      const { along } = place;
      const [before, after] = [known.at(idx - 1).along - (idx ? 0 : total), idx + 1 < known.length ? known[idx + 1].along : known[0].along + total];
      return [place, ...beside.map((each) => ({ ...each, along: Math.max((before + along) / 2, Math.min((along + after) / 2, each.along)) }))];
    })
    .sort((a, b) => a.along - b.along);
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
// passed, unless the line goes more than once round it. `line` is courseLine's, with an outline, and `size` the track's.
export function lineHeights({ course, obstacles }, { places, outline }, { width, gate }) {
  const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
  const { samples, lengths, total } = outline;
  const passed = places.flatMap(({ entry, over }, mark) => {
    const obstacle = byId.get(course[entry].obstacle);
    const height = over === undefined ? null : knownHeight(course[entry], obstacle, over, gate);
    if (!height) return [];
    const idx = mark * SAMPLES_PER_PLACE;
    const place = { along: lengths[idx], ...height };
    if (obstacle?.kind !== "dive" || over) return [place];
    const ahead = Math.atan2(samples[idx + 1][1] - samples[idx][1], samples[idx + 1][0] - samples[idx][0]);
    return [{ ...place, beside: besideDive({ ...place, obstacle, ahead, flown: course[entry].flown }, gate, width / outline.aspect) }];
  });
  const known = passed.length ? inOrder(passed, total) : [];
  if (!known.length) return samples.map(() => openingHeight({ raised: 0 }, 1, gate));
  // The lap is a loop, so the last known height leads on to the first, and back.
  const lapOn = (laps) => known.map((place) => ({ ...place, along: place.along + laps * total }));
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
