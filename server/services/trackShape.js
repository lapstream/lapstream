// What a traced track map is allowed to hold (docs/track-map-calculations.md, "The graphics"):
// shared by the store, which saves it, and the routes, which check an upload before writing
// its file.

// Far beyond any real trace (a track is a couple of dozen clicks); it stops a runaway client
// storing megabytes in a row the feed carries every tick.
const MAX_POINTS = 500;
// A hundred-thousandth of the drawing area is far below a pixel, and shorter numbers keep the
// feed small.
const DECIMALS = 5;
const ID = /^[\w-]{1,40}$/;

// A spot on the drawing area, [x, y], each a fraction (0..1) across and down. Throws on anything else,
// saying `what` is wrong.
function normalizeSpot(spot, what) {
  const valid = Array.isArray(spot) && spot.length === 2 && spot.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
  if (!valid) throw new Error(`${what} is [x, y], both between 0 and 1`);
  return spot.map((v) => Number(v.toFixed(DECIMALS)));
}

// The points traced round the racing line, as [[x, y], ...].
function normalizeTrackPoints(points) {
  if (!Array.isArray(points)) throw new Error("points must be a list of [x, y] pairs");
  if (points.length > MAX_POINTS) throw new Error(`A track has at most ${MAX_POINTS} points`);
  return points.map((point) => normalizeSpot(point, "Each of the points"));
}

// The timing points, as [{ id, at: [x, y] }] in course order, which the tracing page works out as it draws
// the line. A point keeps its `id` for as long as it is the same place on the course: the timers and the
// races timed there name it by that. One moved with its timer has a new last part, after a dash
// (timing/timingPoints.js).
function normalizeTimingPoints(timingPoints) {
  if (!Array.isArray(timingPoints)) throw new Error("timingPoints must be a list of { id, at }");
  if (timingPoints.length > MAX_POINTS) throw new Error(`A track has at most ${MAX_POINTS} timing points`);
  const ids = timingPoints.map((point) => point?.id);
  if (!ids.every((id) => typeof id === "string" && ID.test(id))) throw new Error("Each timing point's id is up to 40 letters, digits, dashes and underscores");
  if (new Set(ids).size !== ids.length) throw new Error("Two timing points have the same id");
  return timingPoints.map(({ id, at }) => ({ id, at: normalizeSpot(at, "Where a timing point is") }));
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

module.exports = { normalizeTrackPoints, normalizeTimingPoints, normalizeTrackAspect };
