// The track's line, worked out from its course: the obstacles flown, in order, and the control points between them
// (docs/design/track-page.md, 8). One module for the server, which publishes the line, and the Track page,
// which redraws it as a gate is dragged, so the two never differ. The page's build and Node both load it as
// it is, so it is an ES module and imports only its like.
//
// A course is `{ course, obstacles, loneTimingPoints }`, places as [x, y] fractions of the drawing area:
//   - `course`, the lap in flying order from the start/finish, each entry a control point, `{ controlPoint: [x, y],
//     height }`, or a pass of an obstacle, `{ obstacle: id, level, flown, reach, round, timingPoint }`. The line goes
//     through a control point `height` metres up, left out for as high as it is there anyway. `level` is 1 at the
//     bottom, and `flown` one of FLOWN, which for a gate or a tunnel counts only where the lap leaves it open (wayThrough).
//     A dive gate is flown "down" through its top and out of a side, or "up", in by a side and out of the top.
//     For a flag, `reach` is how far from it the line goes, left out for the usual
//     (REACH), and `round` is true for all the way round it. `timingPoint` is the id of the one there, left out for none;
//   - `obstacles`, `{ id, kind, name, at, orientation, high, raised, stand, tall, rise, side }`: `orientation` in degrees
//     clockwise from flying to the right, `high` how many are stacked, and `raised` how many metres off the ground it
//     stands, on what `stand` says, left out for legs. `tall` is how many metres tall a flag is, or how high a dive gate's
//     top, left out until someone has said, when it goes by the size of a gate. A dive gate's `rise` is how much higher
//     its high side is, left out for a flat one, and `side` is in openings.mjs. One with no pass in the course isn't part of
//     the lap, and only stands there, as the starting grid does;
//   - `loneTimingPoints`, the timing points on the line by themselves, `{ id, at }`.

import { sideAngle, sideTowards } from "./openings.mjs";

// How a pass is flown: straight through as the obstacle faces, or back the other way; and round a flag clockwise as seen
// from above, with the flag on the pilot's right, or anticlockwise. The starting grid, the row of launch stands the drones
// take off from, is never part of the lap. A shared track's link numbers the kinds, and the ways, in this order
// (trackLink.js), so a new one goes at the end.
export const FLOWN = { gate: ["through", "back"], tunnel: ["through", "back"], flag: ["clockwise", "anticlockwise"], grid: [], dive: ["down", "up"] };

// How far round itself a pass keeps the line to its own way, and how far from a flag that goes, as a share of the drawing
// area's shorter side, since a track drawn in 2D has no size in metres.
export const REACH = { gate: 0.05, tunnel: 0.08, flag: 0.03, dive: 0.05 };
// The most of the way to the next flag that a flag's circle may take, so that two close together never cross.
const SHARE = 0.4;
// A turn round a flag of less than this, in radians, is one point beside it: more would put a kink in a line that
// hardly bends there.
const LEAST_ARC = 0.8;
// Something nearer a flag than this many times the line's reach is beside it: the line winds in to it, or out from it.
const BESIDE = 1.5;
// How far round the flag from what is beside it the line joins its circle, in radians, to come at a gate straight.
const LEAD = 1;
const TURN = Math.PI * 2;
// A flag gone all the way round is turned round by at least this much. Any more would ask for a second turn of what is
// a whole one already but for how the line comes in and leaves.
const LEAST_ROUND = TURN * 0.55;
// A place is clearly in front of an opening, or behind it, from this cosine of the angle to it: within about 50 degrees.
const CLEARLY = 0.65;
// How far to the side the line goes round the outside of a gate, and how near its middle a line would have to pass to be
// taken there, as shares of its reach.
const OUTSIDE = 1.4;
const TOO_NEAR = 0.85;
// How far either side of the middle of a dive gate the line has the way it comes and goes, and how far past it a line that has to come back
// over it turns, as shares of its reach.
const DIVE = { straight: 0.4, turn: 0.9 };
// The line may swing out from a place by this many times a gate's reach, or by this share of the way to the next if that is
// more: pilots take the tight way round, and a bigger curve would be a smoother but longer one.
const SWING = { reach: 1.7, way: 0.3 };
// From this much turning between two places, in radians, it is a swing, and not only a bend on the way.
const LEAST_SWING = 1.2;
// How far apart the points the overlays are given are, as a share of a gate's reach: near and even, for the curve they
// draw through them to be the line within a pixel.
const SPACING = 0.36;
// Two places nearer than this are one.
const TOUCHING = 1e-4;

// A hundred-thousandth of the drawing area is far below a pixel, and shorter numbers keep the feed small.
const rounded = (fraction) => Number(fraction.toFixed(5));
const radians = (degrees) => (degrees * Math.PI) / 180;
const away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = ([x, y]) => {
  const length = Math.hypot(x, y) || 1;
  return [x / length, y / length];
};

// Centripetal Catmull-Rom (alpha 0.5): the curve passes through every point and, unlike the
// uniform kind, never loops or cusps between two close points, which a quick trace has plenty
// of.
const ALPHA = 0.5;
// Dense enough that the straight pieces between samples never show, even round a hairpin.
const SAMPLES_PER_SPAN = 24;
// And from each place of a course's line to the next, which can be most of the way round a loop.
export const SAMPLES_PER_PLACE = 48;

// The curve between p1 and p2 at t (0..1), shaped by their neighbours p0 and p3 (the
// Barry-Goldman form of Catmull-Rom).
function catmullRom(p0, p1, p2, p3, t) {
  // Floored so two points on top of each other cannot divide by zero.
  const knot = (a, b) => Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]) ** ALPHA, 1e-6);
  const t1 = knot(p0, p1);
  const t2 = t1 + knot(p1, p2);
  const t3 = t2 + knot(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const mix = (a, b, from, to) => {
    const w = (u - from) / (to - from);
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  };
  const a1 = mix(p0, p1, 0, t1);
  const a2 = mix(p1, p2, t1, t2);
  const a3 = mix(p2, p3, t2, t3);
  return mix(mix(a1, a2, 0, t2), mix(a2, a3, t1, t3), t1, t2);
}

// The closed curve through `points` ([x, y] fractions of a drawing area `aspect` times as wide
// as it is high), sampled densely, in that area's units (x 0..aspect, y 0..1): `samples`, the
// span each sample is on (span i runs from point i to the next), the distance round to each,
// the `total`, and the `aspect` it was built for. The last sample is the first again. Fewer
// than three points is no loop: null.
export function trackOutline(points, aspect) {
  if (!Array.isArray(points) || points.length < 3) return null;
  const pts = points.map(([x, y]) => [x * aspect, y]);
  const n = pts.length;
  const samples = [];
  const spans = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((k) => pts[(i + k + n) % n]);
    for (let s = 0; s < SAMPLES_PER_SPAN; s++) {
      samples.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SPAN));
      spans.push(i);
    }
  }
  return measured(samples, spans, aspect);
}

// An outline of `samples` round a loop, less the last, and the span each is on.
function measured(round, on, aspect) {
  const samples = [...round, round[0]];
  const spans = [...on, on.at(-1)];
  const lengths = [0];
  for (let i = 1; i < samples.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]));
  }
  return { samples, spans, lengths, total: lengths[lengths.length - 1], aspect };
}

// The point on the line nearest `at` (in the outline's units): `x`, `y`, how far round it is as
// a `fraction` of the lap, the `angle` of travel there, and the `span` it is on (point i to the
// next), for inserting a point where the line was clicked.
export function nearestOnOutline(outline, at) {
  const { samples, lengths, spans, total } = outline;
  let best = null;
  for (let i = 0; i < samples.length - 1; i++) {
    const [ax, ay] = samples[i];
    const [dx, dy] = [samples[i + 1][0] - ax, samples[i + 1][1] - ay];
    const step = dx * dx + dy * dy;
    const t = step ? Math.min(1, Math.max(0, ((at[0] - ax) * dx + (at[1] - ay) * dy) / step)) : 0;
    const [x, y] = [ax + dx * t, ay + dy * t];
    const dist = Math.hypot(at[0] - x, at[1] - y);
    if (!best || dist < best.dist) {
      best = { x, y, dist, fraction: (lengths[i] + (lengths[i + 1] - lengths[i]) * t) / total, angle: Math.atan2(dy, dx), span: spans[i] };
    }
  }
  return best;
}

// Where a lone timing point sits on the line: it is stored as the spot on the drawing area where it was
// placed ([x, y] fractions), so after the course is edited it lands on the nearest point of the new line
// rather than sliding round with the line's length.
export function spotOnOutline(outline, [x, y]) {
  return nearestOnOutline(outline, [x * outline.aspect, y]);
}

// Where round a flag, `{ c, way, reach }`, the line comes from or leaves for `other`, a place or another flag, as an
// `angle` from the flag, and how far `out` it is there: on the straight line that touches the flag's circle and the other's,
// or for something beside the flag, where that is. `step` is -1 for where it comes from, and 1 for where it leaves for.
function touching({ c, way, reach }, other, step) {
  const between = away(other.c, c);
  const towards = Math.atan2(other.c[1] - c[1], other.c[0] - c[0]);
  if (!other.way && between < reach * BESIDE) return { angle: towards, out: Math.max(between, reach / 2), beside: true };
  // Each circle is to the right of the line, or to the left where it is negative.
  const across = way * reach - (other.way ?? 0) * (other.reach ?? 0);
  const heading = (step > 0 ? towards : towards + Math.PI) + (between ? Math.asin(Math.max(-1, Math.min(1, (step * across) / between))) : 0);
  return { angle: heading - (way * Math.PI) / 2, out: reach, beside: false };
}

// A place on the way round a flag, where the line goes along its circle.
const alongCircle = ({ c, way }, [x, y], over) => ({ at: [x, y], way: unit([(c[1] - y) * way, (x - c[0]) * way]), over });

// The places the line goes through round a `flag`, between what is `before` and `after` it: on its circle for as much of the
// way as the lap turns there, and at least one beside it. How far that is can't always be told from where things
// stand, so `round` says when it is all the way. `over` is how high each point is, as a share of the height it starts
// at, for more than a whole turn, which crosses its own way in: it stays up until the last half turn, to be above a gate it
// goes over before coming back through it.
function roundFlag(flag, round, before, after) {
  const { c, way } = flag;
  const [from, to] = [touching(flag, before, -1), touching(flag, after, 1)];
  const part = ((((to.angle - from.angle) * way) % TURN) + TURN) % TURN;
  const least = round ? LEAST_ROUND : -TURN / 4;
  const turn = part - TURN >= least ? part - TURN : part < least ? part + TURN : part;
  const at = (share) => {
    const angle = from.angle + way * turn * share;
    const out = from.out + (to.out - from.out) * share;
    return [c[0] + Math.cos(angle) * out, c[1] + Math.sin(angle) * out];
  };
  if (turn < LEAST_ARC) return { places: [alongCircle(flag, at(0.5))], own: 0 };
  const lead = Math.min(LEAD / turn, 0.3);
  const [first, last] = [from.beside ? lead : 0, to.beside ? 1 - lead : 1];
  const steps = Math.max(2, Math.ceil((turn * (last - first)) / (Math.PI / 3)));
  const points = Array.from({ length: steps + 1 }, (_, step) => at(first + ((last - first) * step) / steps));
  const over = turn > TURN ? points.map((_, step) => ({ 0: 1, [steps - 3]: 0.85 })[step]) : undefined;
  return { places: points.map((point, idx) => alongCircle(flag, point, over?.[idx])), own: Math.round(steps / 2) };
}

// Where `other` is from the opening `{ c, turn }`, facing `turn` radians: how far `ahead`, and how far to the right, `side`.
function seenFrom({ c, turn }, other) {
  const [x, y] = [other[0] - c[0], other[1] - c[1]];
  return { ahead: x * Math.cos(turn) + y * Math.sin(turn), side: y * Math.cos(turn) - x * Math.sin(turn) };
}

// Whether `other` is clearly in front of the opening at `place`, 1, or behind it, -1. What stands right beside it is
// neither, as the line may go round that either way.
function sideOf(place, other) {
  const between = away(place.c, other.c);
  if (between < (other.kind === "controlPoint" ? TOUCHING : REACH[place.kind])) return 0;
  const { ahead } = seenFrom({ c: place.c, turn: radians(place.orientation) }, other.c);
  return Math.abs(ahead) < between * CLEARLY ? 0 : Math.sign(ahead);
}

// Which way the lap goes through the opening at `idx` of `places`, "through" or "back", from what is before and after it.
// Null where that leaves it open, as in a hairpin.
function wayOf(places, idx) {
  const [previous, next] = [-1, 1].map((step) => sideOf(places[idx], places[(idx + step + places.length) % places.length]));
  if (previous === next) return null;
  return next > previous ? "through" : "back";
}

// Which way the lap itself says the gate or tunnel at `idx` of the course is flown, or null where it is for its `flown` to
// say. One set against the lap would have the line go through it to the far side, and back.
export const wayThrough = (plan, idx, aspect) => wayOf(placesOf(plan, aspect), idx);

// How far to the side the line passes the outside of an opening, for `other`, before or after it, when the way there would
// otherwise be back through it: a list of one, or of none. `step` is -1 for what is before and 1 for after, and `reach` the
// opening's. A control point with a height is there to take the line over it.
function outside(opening, { other, entry }, step, reach) {
  const { ahead, side } = seenFrom(opening, other.c);
  if (entry.height !== undefined || away(opening.c, other.c) < TOUCHING || ahead * step >= -reach / 2) return [];
  const crossing = (side * reach) / (reach + Math.abs(ahead));
  if (Math.abs(crossing) >= reach * TOO_NEAR) return [];
  return [(side < 0 ? -1 : 1) * reach * OUTSIDE];
}

// The places the line goes through at the opening `{ c, turn }`, straight through its middle and level: `again` is whether
// the next pass is the same way through the same gate, when the line comes round the side of it rather than back over
// itself, and `outsideBefore` and `outsideAfter` how far to the side it passes the outside of it (`outside`).
function throughGate({ c, turn }, reach, { again, outsideBefore, outsideAfter }) {
  const ahead = [Math.cos(turn), Math.sin(turn)];
  const goingBack = (far, side) => ({ at: [c[0] + ahead[0] * far - ahead[1] * side, c[1] + ahead[1] * far + ahead[0] * side], way: ahead.map((v) => -v) });
  const [into, out] = [outsideBefore, outsideAfter].map((sides) => sides.map((side) => goingBack(0, side)));
  return { places: [...into, { at: c, way: ahead, over: 0 }, ...(again ? [goingBack(0, reach * OUTSIDE)] : out)], own: into.length };
}

// The places the line goes through at the dive gate `dive`, between what is `before` and `after` it, each as `outside`
// takes them: out of the side it is left through, or in from the one it is entered by, which is the nearest to where the
// lap goes or comes from unless it has to be a certain one. Through the open top it can come or go any way, so it turns
// between the two in the middle, by a quarter turn at most. Where the side is back the way it came,
// the line crosses over the top (`over` 1, for the 3D view's heights) and turns, and does so the other way round flown up.
// It goes over the top whatever height a control point there has.
function throughDive(dive, flown, { before, after }, reach) {
  const isDown = flown === "down";
  const other = (isDown ? after : before).other.c;
  const side = dive.side ?? sideTowards(dive, Math.atan2(other[1] - dive.c[1], other[0] - dive.c[0]));
  const turn = sideAngle(dive, side) + (isDown ? 0 : Math.PI);
  const ahead = [Math.cos(turn), Math.sin(turn)];
  const back = ahead.map((v) => -v);
  const at = (far, across = 0) => [dive.c[0] + (ahead[0] * far - ahead[1] * across) * reach, dive.c[1] + (ahead[1] * far + ahead[0] * across) * reach];
  const passing = (place, step, isOver) => outside({ c: dive.c, turn }, isOver ? { ...place, entry: {} } : place, step, reach);
  const [into, out] = [passing(before, -1, isDown), passing(after, 1, !isDown)];
  const round = (sides) => sides.map((across) => ({ at: at(0, across / reach), way: back }));
  const overIt = { at: dive.c, way: back, over: 1 };
  const first = isDown ? into.flatMap(() => [overIt, { at: at(-DIVE.turn) }]) : round(into);
  const last = isDown ? round(out) : out.flatMap(() => [{ at: at(DIVE.turn) }, overIt]);
  const [topSide, step] = isDown ? [before.other.c, 1] : [after.other.c, -1];
  const isStraight = (isDown ? into : out).length > 0 || away(topSide, dive.c) < TOUCHING;
  const free = Math.atan2((dive.c[1] - topSide[1]) * step, (dive.c[0] - topSide[0]) * step) - turn;
  const bend = isStraight ? 0 : Math.max(-TURN / 4, Math.min(TURN / 4, Math.atan2(Math.sin(free), Math.cos(free))));
  const through = [isDown ? bend : 0, bend / 2, isDown ? 0 : bend].map((by, idx) => {
    const way = [Math.cos(turn + by), Math.sin(turn + by)];
    return { at: dive.c.map((v, axis) => v + way[axis] * (idx - 1) * DIVE.straight * reach), way, ...(idx === 1 && { over: 0 }) };
  });
  return { places: [...first, ...through, ...last], own: first.length + 1 };
}

// Each entry of the course as roundFlag and an opening's neighbours need it, in the outline's units: `c`, its middle, and
// for a flag which `way` round, 1 for clockwise and -1 for the other, and its `reach`, which keeps clear of the flags next
// to it unless someone has said how far.
function placesOf({ course, obstacles }, aspect) {
  const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
  const places = course.map((entry) => {
    const { kind, at, orientation, side } = byId.get(entry.obstacle) ?? { kind: "controlPoint", at: entry.controlPoint };
    const c = [at[0] * aspect, at[1]];
    return kind === "flag" ? { kind, c, way: entry.flown === "clockwise" ? 1 : -1 } : { kind, c, orientation, side };
  });
  return places.map((place, idx) => {
    if (place.kind !== "flag") return place;
    const { reach } = course[idx];
    const room = [-1, 1].map((step) => places[(idx + step + places.length) % places.length]).map((other) => (other.kind === "flag" && away(other.c, place.c) > TOUCHING ? away(other.c, place.c) * SHARE : Infinity));
    return { ...place, reach: reach ? reach * Math.min(aspect, 1) : Math.min(REACH.flag * Math.min(aspect, 1), ...room) };
  });
}

// Each entry of the course as `{ places, own }`: the places the line goes through for it, `{ at, way, over }` in the
// outline's units, and which of them is the entry's own. `way` is the direction it goes there, a unit vector, left out for
// a control point, and `over` how high it is, where the entry says (knownHeight in the 3D view's courseHeights.js).
function entryPlaces({ course, obstacles }, aspect) {
  const places = placesOf({ course, obstacles }, aspect);
  const ways = course.map(({ flown }, idx) => (["gate", "tunnel"].includes(places[idx].kind) ? (wayOf(places, idx) ?? flown) : null));
  return course.map((entry, idx) => {
    const { kind, c, orientation } = places[idx];
    if (kind === "controlPoint") return { places: [{ at: c, over: 0 }], own: 0 };
    const [previous, next] = [-1, 1].map((step) => (idx + step + course.length) % course.length);
    if (kind === "flag") return roundFlag(places[idx], entry.round, places[previous], places[next]);
    const reach = REACH[kind] * Math.min(aspect, 1);
    const [before, after] = [previous, next].map((other) => ({ other: places[other], entry: course[other] }));
    if (kind === "dive") return throughDive(places[idx], entry.flown, { before, after }, reach);
    const again = next !== idx && course[next].obstacle === entry.obstacle && ways[next] === ways[idx];
    const opening = { c, turn: radians(orientation + (ways[idx] === "back" ? 180 : 0)) };
    return throughGate(opening, reach, { again, outsideBefore: outside(opening, before, -1, reach), outsideAfter: outside(opening, after, 1, reach) });
  });
}

// `places` with a `way` and an `ease` for each. One with no way of its own goes the way of the circle through it and its
// neighbours. Its ease is 1 where the line goes nearly straight on there and 0 where it comes straight back, which has to be a
// point, as any curve would be a loop.
function withWays(places) {
  return places.map((place, idx) => {
    if (place.way) return { ...place, ease: 1 };
    const [before, after] = [-1, 1].map((step) => places[(idx + step + places.length) % places.length].at);
    const [far, near] = [Math.max(away(before, place.at), TOUCHING), Math.max(away(place.at, after), TOUCHING)];
    const way = [0, 1].map((axis) => (((place.at[axis] - before[axis]) / far) * near + ((after[axis] - place.at[axis]) / near) * far) / (far + near));
    return { ...place, way: unit(way), ease: Math.min(1, Math.hypot(...way)) };
  });
}

// The samples of the line from the place `from` up to `to`, less `to` itself: a curve that leaves one the way it goes and
// comes to the other likewise, as near to part of a circle as it can be. `reach` is a gate's.
function curveBetween(from, to, reach) {
  const between = away(from.at, to.at);
  if (between < TOUCHING) return Array(SAMPLES_PER_PLACE).fill(from.at);
  const straight = unit([to.at[0] - from.at[0], to.at[1] - from.at[1]]);
  const [leaves, comes] = [from, to].map(({ way }) => Math.acos(Math.max(-1, Math.min(1, way[0] * straight[0] + way[1] * straight[1]))));
  const turning = leaves + comes;
  // An arc's own handles, for the same turn at each end, up to where they would run away with it.
  const arc = (between * 2) / (3 * (1 + Math.cos(Math.min(turning / 2, 2.2))));
  const handle = turning < LEAST_SWING ? arc : Math.min(arc, Math.max(reach * SWING.reach, between * SWING.way));
  const [out, into] = [0, 1].map((end) => [0, 1].map((axis) => (end ? to.at[axis] - to.way[axis] * handle * to.ease : from.at[axis] + from.way[axis] * handle * from.ease)));
  return Array.from({ length: SAMPLES_PER_PLACE }, (_, idx) => {
    const [t, rest] = [idx / SAMPLES_PER_PLACE, 1 - idx / SAMPLES_PER_PLACE];
    return [0, 1].map((axis) => rest ** 3 * from.at[axis] + 3 * rest * rest * t * out[axis] + 3 * rest * t * t * into[axis] + t ** 3 * to.at[axis]);
  });
}

// Points of `outline` about `apart` from each other, evenly between each place and the next, with the places among them.
function pointsAlong({ samples, lengths }, apart) {
  return Array.from({ length: (samples.length - 1) / SAMPLES_PER_PLACE }, (_, place) => {
    const [first, last] = [place * SAMPLES_PER_PLACE, (place + 1) * SAMPLES_PER_PLACE];
    const long = lengths[last] - lengths[first];
    const steps = Math.max(1, Math.round(long / apart));
    let idx = first;
    return Array.from({ length: steps }, (_, step) => {
      while (lengths[idx] < lengths[first] + (long * step) / steps) idx += 1;
      return samples[idx];
    });
  }).flat();
}

// The line of a course on a drawing area `aspect` times as wide as it is high: `points`, [x, y] fractions near each other
// along it, from the start/finish, for the overlays; `outline`, the curve itself, as trackOutline's, with
// SAMPLES_PER_PLACE from each place it was drawn through to the next, its spans; `places`, those, `{ at, entry, over }`, `at` in
// fractions, and `over` entryPlaces', for the 3D view's heights; `marks`, which of them is each entry's own; `alongs`,
// how far round the lap that is, as a fraction; and `timingPoints`, every one of them as `{ id, along }` in the order the
// lap meets them, `along` the fraction of the lap it is at. A timing point on a pass is at that pass, though the lap comes
// through the same gate again. Two control points, or fewer than two entries, are no loop: a null outline, and no timing
// points.
export function courseLine({ course, obstacles, loneTimingPoints }, aspect) {
  const entries = course.length > 1 || course[0]?.controlPoint ? entryPlaces({ course, obstacles }, aspect) : [];
  const all = entries.flatMap(({ places }, entry) => places.map((place) => ({ ...place, entry })));
  // The lap starts at the first entry itself, so the way in to it is the end of the lap.
  const start = entries[0]?.own ?? 0;
  const drawn = withWays([...all.slice(start), ...all.slice(0, start)]);
  const inFractions = ([x, y]) => [rounded(x / aspect), rounded(y)];
  const places = drawn.map(({ at, entry, over }) => ({ at: inFractions(at), entry, over }));
  let before = -start;
  const marks = entries.map(({ places: { length }, own }) => {
    const mark = before + own;
    before += length;
    return mark;
  });
  const isLoop = drawn.length > 2 || (drawn.length === 2 && all.some(({ way }) => way));
  if (!isLoop) return { points: places.map(({ at }) => at), places, marks, alongs: marks.map(() => 0), outline: null, timingPoints: [] };
  const reach = REACH.gate * Math.min(aspect, 1);
  const samples = drawn.flatMap((place, idx) => curveBetween(place, drawn[(idx + 1) % drawn.length], reach));
  const outline = measured(samples, samples.map((_, idx) => Math.floor(idx / SAMPLES_PER_PLACE)), aspect);
  const points = pointsAlong(outline, reach * SPACING).map(inFractions);
  const alongs = marks.map((mark) => outline.lengths[mark * SAMPLES_PER_PLACE] / outline.total);
  const onPasses = course.flatMap(({ timingPoint }, idx) => (timingPoint ? [{ id: timingPoint, along: alongs[idx] }] : []));
  const alone = loneTimingPoints.map(({ id, at }) => ({ id, along: spotOnOutline(outline, at).fraction }));
  return { points, places, marks, alongs, outline, timingPoints: [...onPasses, ...alone].sort((a, b) => a.along - b.along) };
}
