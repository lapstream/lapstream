// What a traced track map is allowed to hold (docs/track-map-calculations.md, "The graphics"):
// shared by the store, which saves it, and the routes, which check an upload before writing
// its file.

// Far beyond any real trace (a track is a couple of dozen clicks); it stops a runaway client
// storing megabytes in a row the feed carries every tick.
const MAX_POINTS = 500;
// A hundred-thousandth of the drawing area is far below a pixel, and shorter numbers keep the
// feed small.
const DECIMALS = 5;

// The points (or the sector timers, as `what` says) as [[x, y], ...], each a fraction (0..1) of
// the drawing area across and down. Throws, naming what is wrong, on anything else.
function normalizeTrackPoints(points, what = "points") {
  if (!Array.isArray(points)) throw new Error(`${what} must be a list of [x, y] pairs`);
  if (points.length > MAX_POINTS) throw new Error(`A track has at most ${MAX_POINTS} ${what}`);
  return points.map((point) => {
    const valid = Array.isArray(point) && point.length === 2 && point.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
    if (!valid) throw new Error(`Each of the ${what} is [x, y], both between 0 and 1`);
    return point.map((v) => Number(v.toFixed(DECIMALS)));
  });
}

// The drawing area's width over its height: the layout image's, or the plain grid's. Throws
// outside 0.1..10, which no real layout comes near.
function normalizeTrackAspect(aspect) {
  const n = Number(aspect);
  if (!Number.isFinite(n) || n < 0.1 || n > 10) {
    throw new Error("aspect is the drawing area's width over its height, between 0.1 and 10");
  }
  return n;
}

module.exports = { normalizeTrackPoints, normalizeTrackAspect };
