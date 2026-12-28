// What an event's course is allowed to hold (docs/design/track-page.md, and server/shared/trackLine.mjs for
// its parts): shared by the store, which saves it, and the routes, which check an upload before writing its
// file.

const { FLOWN } = require("../shared/trackLine.mjs");

// Far beyond any real track; it stops a runaway client storing megabytes in a row the feed carries every tick.
const MAX_ENTRIES = 500;
const MAX_NAME = 60;
const MAX_HIGH = 3;
// Metres off the ground, and the sizes a venue and a gate can be: far past any real ones, either way.
const MAX_RAISED = 50;
const WIDTHS = [1, 5000];
const GATES = [0.1, 20];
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

// `list`, checked to be one no longer than a course may be, `what` it holds in words.
function listOf(list, what) {
  if (!Array.isArray(list)) throw new Error(`${what} must be a list`);
  if (list.length > MAX_ENTRIES) throw new Error(`A track has at most ${MAX_ENTRIES} ${what}`);
  return list;
}

// Throws unless every one of `ids` is an id, and no two are the same; `what` they are in words.
function checkIds(ids, what) {
  if (!ids.every((id) => typeof id === "string" && ID.test(id))) throw new Error(`Each ${what}'s id is up to 40 letters, digits, dashes and underscores`);
  if (new Set(ids).size !== ids.length) throw new Error(`Two ${what}s have the same id`);
}

const between = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
const wholeBetween = (value, low, high) => Number.isInteger(value) && between(value, low, high);
// A length in metres, to the centimetre.
const metres = (value) => Number(value.toFixed(2));

// An obstacle as it stands. Its name is empty until someone types one, and the page says what kind it is.
function normalizeObstacle({ id, kind, name = "", at, orientation, high = 1, raised = 0 }) {
  if (!Object.hasOwn(FLOWN, kind)) throw new Error(`An obstacle's kind is one of ${Object.keys(FLOWN).join(", ")}`);
  if (typeof name !== "string" || name.length > MAX_NAME) throw new Error(`An obstacle's name is at most ${MAX_NAME} characters`);
  if (!wholeBetween(orientation, 0, 359)) throw new Error("An obstacle's orientation is a whole number of degrees, 0 to 359");
  if (!wholeBetween(high, 1, kind === "gate" ? MAX_HIGH : 1)) throw new Error(`A gate is 1 to ${MAX_HIGH} high, and nothing else is stacked`);
  if (!between(raised, 0, kind === "gate" ? MAX_RAISED : 0)) throw new Error(`A gate stands 0 to ${MAX_RAISED} metres off the ground, and anything else on it`);
  return { id, kind, name: name.trim(), at: normalizeSpot(at, "Where an obstacle is"), orientation, high, raised: metres(raised) };
}

// One entry of the lap: a bend, or a pass through one of the `obstacles` (a Map by id).
function normalizeEntry(entry, obstacles) {
  if (entry?.bend) return { bend: normalizeSpot(entry.bend, "Each bend") };
  const { obstacle: id, level = 1, flown = "through", timingPoint } = entry ?? {};
  const obstacle = obstacles.get(id);
  if (!obstacle) throw new Error("Each entry of the course is a bend, or a pass through one of the obstacles");
  if (!wholeBetween(level, 1, obstacle.high)) throw new Error("A pass's level is one of its gate's");
  if (!FLOWN[obstacle.kind].includes(flown)) throw new Error(`A ${obstacle.kind} is flown ${FLOWN[obstacle.kind].join(", ")}`);
  return { obstacle: id, level, flown, ...(timingPoint ? { timingPoint } : {}) };
}

// The whole course, `{ course, obstacles, loneTimingPoints }`. A timing point keeps its `id` for as long as it
// is the same place on the course: the timers and the races timed there name it by that. One moved with its
// timer has a new last part, after a dash (timing/timingPoints.js).
function normalizeCourse({ course, obstacles, loneTimingPoints }) {
  const standing = listOf(obstacles, "obstacles").map((obstacle) => normalizeObstacle(obstacle ?? {}));
  checkIds(standing.map(({ id }) => id), "obstacle");
  const byId = new Map(standing.map((obstacle) => [obstacle.id, obstacle]));
  const entries = listOf(course, "entries in its course").map((entry) => normalizeEntry(entry, byId));
  const flown = new Set(entries.map(({ obstacle }) => obstacle));
  if (!standing.every(({ id }) => flown.has(id))) throw new Error("Each obstacle is somewhere in the course");
  if (entries[0]?.timingPoint) throw new Error("The course starts at the start/finish line, which has a timer of its own and no timing point");
  const alone = listOf(loneTimingPoints, "timing points").map((point) => ({ id: point?.id, at: normalizeSpot(point?.at, "Where a timing point is") }));
  checkIds([...entries.flatMap(({ timingPoint }) => timingPoint ?? []), ...alone.map(({ id }) => id)], "timing point");
  return { course: entries, obstacles: standing, loneTimingPoints: alone };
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

// The track's real size in metres, `{ width, gate }`: how wide the drawing area is, and one side of a gate's
// opening. Null for a track nobody has given one.
function normalizeSize(size) {
  if (size == null) return null;
  if (!between(size.width, ...WIDTHS)) throw new Error(`The track is ${WIDTHS.join(" to ")} metres wide`);
  if (!between(size.gate, ...GATES)) throw new Error(`A gate is ${GATES.join(" to ")} metres across`);
  return { width: metres(size.width), gate: metres(size.gate) };
}

module.exports = { normalizeCourse, normalizeSize, normalizeTrackAspect };
