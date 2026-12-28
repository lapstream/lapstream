// Drawing the track map's line, whose curve is worked out in server/shared/trackLine.mjs: where a fraction of
// the way round it falls, and the line as SVG, fitted to a box (docs/track-map-calculations.md, "The
// graphics").

// The colour a timing point is drawn in, wherever the course is.
export const TIMING_POINT_COLOUR = "#ef4444";

// Where `fraction` of the way round from the start falls: { x, y } and `angle`, the direction
// of travel in radians, and the outline's sample it is after, `from`, and how far on the way to the
// next, `share`. Wraps, so 1.25 is a quarter of the way round.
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
  return { x: ax + (bx - ax) * w, y: ay + (by - ay) * w, angle: Math.atan2(by - ay, bx - ax), from: lo, share: w };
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
