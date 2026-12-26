// The track map's line: a smooth closed curve through the traced points, and where a fraction
// of the way round it falls (docs/track-map-calculations.md, "The graphics").
//
// Shared by the overlay and the tracing page, so the line traced is the line on air and a
// marker "half way round" lands in the same place on both.

// Centripetal Catmull-Rom (alpha 0.5): the curve passes through every point and, unlike the
// uniform kind, never loops or cusps between two close points, which a quick trace has plenty
// of.
const ALPHA = 0.5;
// Dense enough that the straight pieces between samples never show, even round a hairpin.
const SAMPLES_PER_SPAN = 24;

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

// Where `fraction` of the way round from the start falls: { x, y } and `angle`, the direction
// of travel in radians. Wraps, so 1.25 is a quarter of the way round.
export function pointAlong(outline, fraction) {
  const target = (((fraction % 1) + 1) % 1) * outline.total;
  const { lengths, samples } = outline;
  let lo = 0;
  let hi = lengths.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lengths[mid] <= target) lo = mid;
    else hi = mid;
  }
  const [ax, ay] = samples[lo];
  const [bx, by] = samples[hi];
  const step = lengths[hi] - lengths[lo];
  const w = step > 0 ? (target - lengths[lo]) / step : 0;
  return { x: ax + (bx - ax) * w, y: ay + (by - ay) * w, angle: Math.atan2(by - ay, bx - ax) };
}

// Points in the outline's units as an open SVG path `d`, each mapped to the screen by `toPx`.
function pathThrough(points, toPx) {
  return points
    .map((point, i) => {
      const [x, y] = toPx(point);
      return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join("");
}

// The outline as an SVG path `d`, each sample mapped to the screen by `toPx`.
export function outlinePath(outline, toPx) {
  return `${pathThrough(outline.samples, toPx)}Z`;
}

// The outline cut into `count` pieces of equal length from the start, each an SVG path `d` with
// the `fraction` of the lap at its middle: for colouring the line along its length, which an
// SVG gradient cannot do (it runs across the box, not along the path).
export function outlinePieces(outline, toPx, count) {
  const { samples, lengths, total } = outline;
  const pieces = [];
  let next = 1;
  for (let i = 0; i < count; i++) {
    const [from, to] = [i / count, (i + 1) / count];
    const start = pointAlong(outline, from);
    const points = [[start.x, start.y]];
    while (next < samples.length - 1 && lengths[next] < to * total) points.push(samples[next++]);
    const end = pointAlong(outline, to);
    points.push([end.x, end.y]);
    pieces.push({ d: pathThrough(points, toPx), fraction: (from + to) / 2 });
  }
  return pieces;
}

// The outline fitted into the box inside `pad`, shape kept and centred in the room left over.
function fitWithin(outline, width, height, pad) {
  const xs = outline.samples.map(([x]) => x);
  const ys = outline.samples.map(([, y]) => y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [roomW, roomH] = [width - pad.left - pad.right, height - pad.top - pad.bottom];
  const scale = Math.max(0, Math.min(roomW / (maxX - minX || 1), roomH / (maxY - minY || 1)));
  const dx = pad.left + (roomW - (maxX - minX) * scale) / 2 - minX * scale;
  const dy = pad.top + (roomH - (maxY - minY) * scale) / 2 - minY * scale;
  return ([x, y]) => [dx + x * scale, dy + y * scale];
}

// The mapping that fits the outline into a `width` x `height` box with `pad` ({ top, right,
// bottom, left }, px) kept clear, keeping its shape and centring it in what is left: [x, y] in
// the outline's units to px. Each of `clear` ({ at: [x, y] in the outline's units, radius })
// is a point drawn bigger than the line, kept `radius` px from every edge: a side it would
// cross is padded by the shortfall and the loop refitted, twice, so the smaller scale settles.
export function fitOutline(outline, width, height, pad, clear = []) {
  const room = { ...pad };
  let toPx = fitWithin(outline, width, height, room);
  for (let pass = 0; pass < 2; pass++) {
    let grew = false;
    clear.forEach(({ at, radius }) => {
      const [x, y] = toPx(at);
      const short = { left: radius - x, right: radius - (width - x), top: radius - y, bottom: radius - (height - y) };
      Object.entries(short).forEach(([side, need]) => {
        if (need <= 0) return;
        room[side] += need;
        grew = true;
      });
    });
    if (!grew) break;
    toPx = fitWithin(outline, width, height, room);
  }
  return toPx;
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

// Where a timing point sits on the line: it is stored as the spot on the drawing area where it was
// placed ([x, y] fractions), so after the trace is edited it lands on the nearest point of
// the new line rather than sliding round with the line's length.
export function spotOnOutline(outline, [x, y]) {
  return nearestOnOutline(outline, [x * outline.aspect, y]);
}

// `timingPoints` ([{ id, at }]) in course order: the order the line, from the start, comes to them.
export function inCourseOrder(outline, timingPoints) {
  const along = new Map(timingPoints.map((point) => [point, spotOnOutline(outline, point.at).fraction]));
  return [...timingPoints].sort((a, b) => along.get(a) - along.get(b));
}
