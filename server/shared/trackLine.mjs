// The track's line, worked out from its course: the obstacles flown, in order, and the bends between them
// (docs/design/track-page.md, 8). One module for the server, which publishes the line, and the Track page,
// which redraws it as a gate is dragged, so the two never differ. The page's build and Node both load it as
// it is, so it is an ES module and imports nothing.
//
// A course is `{ course, obstacles, loneTimingPoints }`, places as [x, y] fractions of the drawing area:
//   - `course`, the lap in flying order from the start/finish, each entry a bend, `{ bend: [x, y] }`, or a pass
//     through an obstacle, `{ obstacle: id, level, flown, timingPoint }`: `level` 1 at the bottom, `flown` one
//     of FLOWN, and `timingPoint` the id of the one there, left out for none;
//   - `obstacles`, `{ id, kind, name, at, orientation, high, raised }`: `orientation` in degrees clockwise from
//     flying to the right, for a flag the side it is passed on, `high` how many are stacked, and `raised` how
//     many metres off the ground a gate stands;
//   - `loneTimingPoints`, the timing points on the line by themselves, `{ id, at }`.

// How a pass is flown: straight through as the obstacle faces, or back the other way, or over the top and
// back through, from either side. Only a gate can be flown over, and a flag has the one way.
export const FLOWN = { gate: ["through", "back", "over", "over-back"], tunnel: ["through", "back"], flag: ["through"] };

// How far from its middle a pass bends the line, as a share of the drawing area's shorter side, since a
// track drawn in Simple has no size in metres.
const REACH = { gate: 0.05, tunnel: 0.08, flag: 0.03 };
// The most of the way to the entry before or after that a pass may take, so that two close together never
// cross each other's line.
const SHARE = 0.4;
// A turn round a flag of less than this either way, in radians, is one point beside it: more would put a kink in
// a line that hardly bends there.
const LEAST_ARC = 0.4;
// Two places nearer than this are one.
const TOUCHING = 1e-4;

// A hundred-thousandth of the drawing area is far below a pixel, and shorter numbers keep the feed small.
const rounded = (fraction) => Number(fraction.toFixed(5));
const radians = (degrees) => (degrees * Math.PI) / 180;
const away = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const flownBack = ({ flown }) => flown === "back" || flown === "over-back";

// Centripetal Catmull-Rom (alpha 0.5): the curve passes through every point and, unlike the
// uniform kind, never loops or cusps between two close points, which a quick trace has plenty
// of.
const ALPHA = 0.5;
// Dense enough that the straight pieces between samples never show, even round a hairpin.
export const SAMPLES_PER_SPAN = 24;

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
  samples.push(samples[0]);
  spans.push(n - 1);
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

// The points the line takes round a flag at `c`, `reach` from it on the side `orientation` points to, between the
// places `before` and `after`: it runs beside the flag for as much of the way round as the lap turns there.
function roundFlag(c, orientation, reach, [before, after]) {
  const at = (turn) => [c[0] + Math.cos(radians(orientation) + turn) * reach, c[1] + Math.sin(radians(orientation) + turn) * reach];
  const [back, on] = [before, after].map((place) => Math.atan2(place[1] - c[1], place[0] - c[0]));
  const between = Math.acos(Math.cos(back - on));
  const arc = (Math.PI - between) / 2;
  if (arc < LEAST_ARC) return { points: [at(0)], own: 0 };
  const points = [at(-arc), at(0), at(arc)];
  return { points: away(points[0], before) > away(points[2], before) ? points.reverse() : points, own: 1 };
}

// The points the line takes through a gate or a tunnel at `c`: `before` and `after` are how far it may
// reach on each side, and `again` whether the next pass is the same way through the same gate, when the line
// comes round the side of it rather than back over itself. `over` is how high each point is, from 0, the opening
// flown through, to 1, over the top; the points left out are on the way to the next pass.
function throughGate(c, pass, orientation, { before, after, again }) {
  const turn = radians(orientation + (flownBack(pass) ? 180 : 0));
  // `ahead` along the way it is flown, `side` to the right of it.
  const at = (ahead, side = 0) => [c[0] + Math.cos(turn) * ahead - Math.sin(turn) * side, c[1] + Math.sin(turn) * ahead + Math.cos(turn) * side];
  // Drawn a little to the side on the way over, or the two ways would be one line.
  if (pass.flown.startsWith("over")) return { points: [at(-before, before / 3), at(0, before / 3), at(after, after / 6), at(0), at(-before)], own: 3, over: [1, 1, 0.5, 0, 0] };
  const round = again ? [at(after, after), at(-before, before)] : [];
  return { points: [at(-before), c, at(after), ...round], own: 1, over: [0, 0, 0] };
}

// Each entry of the course as `{ points, own, over }`: the points it gives the line, in the outline's units,
// which of them is the entry's own place, and for a gate or a tunnel how high each is (throughGate).
function entryLines({ course, obstacles }, aspect) {
  const byId = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle]));
  const middles = course.map((entry) => entry.bend ?? byId.get(entry.obstacle).at).map(([x, y]) => [x * aspect, y]);
  return course.map((entry, idx) => {
    const c = middles[idx];
    if (entry.bend) return { points: [c], own: 0 };
    const { kind, orientation } = byId.get(entry.obstacle);
    const [previous, next] = [-1, 1].map((step) => (idx + step + course.length) % course.length);
    const reach = REACH[kind] * Math.min(aspect, 1);
    const [before, after] = [previous, next].map((other) => (away(c, middles[other]) < TOUCHING ? reach : Math.min(reach, away(c, middles[other]) * SHARE)));
    if (kind === "flag") return roundFlag(c, orientation, Math.min(before, after), [middles[previous], middles[next]]);
    const again = next !== idx && course[next].obstacle === entry.obstacle && flownBack(course[next]) === flownBack(entry);
    return throughGate(c, entry, orientation, { before, after, again });
  });
}

// The line of a course on a drawing area `aspect` times as wide as it is high: `points`, [x, y] fractions the
// curve passes through, from the start/finish; `marks`, which of them is each entry's own place; `alongs`, how
// far round the lap that is, as a fraction; `crossings`, what each of `points` is flown through, `{ entry, over }`
// (throughGate's `over`), or null between obstacles, for the 3D view's heights; `outline`, the curve
// (trackOutline); and `timingPoints`, every one of them as `{ id, along }` in the order the lap meets them, `along`
// the fraction of the lap it is at. A timing point on a pass is at that pass, though the lap comes through the same
// gate again. Fewer than three points is no loop: a null outline, and no timing points.
export function courseLine({ course, obstacles, loneTimingPoints }, aspect) {
  const lines = course.length > 1 || course[0]?.bend ? entryLines({ course, obstacles }, aspect) : [];
  const all = lines.flatMap(({ points }) => points).map(([x, y]) => [rounded(x / aspect), rounded(y)]);
  // The lap starts at the first entry itself, so the way in to it is the end of the lap.
  const start = lines[0]?.own ?? 0;
  const fromStart = (list) => [...list.slice(start), ...list.slice(0, start)];
  const points = fromStart(all);
  const crossings = fromStart(lines.flatMap((line, entry) => line.points.map((_, idx) => (line.over?.[idx] === undefined ? null : { entry, over: line.over[idx] }))));
  let before = -start;
  const marks = lines.map((line) => {
    const mark = before + line.own;
    before += line.points.length;
    return mark;
  });
  const outline = trackOutline(points, aspect);
  if (!outline) return { points, marks, crossings, alongs: marks.map(() => 0), outline, timingPoints: [] };
  const alongs = marks.map((mark) => outline.lengths[mark * SAMPLES_PER_SPAN] / outline.total);
  const onPasses = course.flatMap(({ timingPoint }, idx) => (timingPoint ? [{ id: timingPoint, along: alongs[idx] }] : []));
  const alone = loneTimingPoints.map(({ id, at }) => ({ id, along: spotOnOutline(outline, at).fraction }));
  return { points, marks, crossings, alongs, outline, timingPoints: [...onPasses, ...alone].sort((a, b) => a.along - b.along) };
}
