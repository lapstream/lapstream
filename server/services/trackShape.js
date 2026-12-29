// What an event's course is allowed to hold (docs/design/track-page.md, and server/shared/trackLine.mjs for
// its parts): shared by the store, which saves it, and the routes, which check an upload before writing its
// file.

const { SIDES } = require("../shared/openings.mjs");
const { FLOWN, TURNS } = require("../shared/trackLine.mjs");

// Far beyond any real track; it stops a runaway client storing megabytes in a row the feed carries every tick.
const MAX_ENTRIES = 500;
const MAX_NAME = 60;
const MAX_HIGH = 3;
// Metres off the ground, and the sizes a venue, a gate, a flag and a dive gate can be: far past any real ones, either way.
const MAX_RAISED = 50;
const TALL = { flag: [0.1, 20], dive: [0.1, 20] };
const RISES = [0.1, 20];
// What a raised gate or tunnel is on, when not on legs.
const STANDS = ["block", "hung"];
const WIDTHS = [1, 5000];
const GATES = [0.1, 20];
// A hundred-thousandth of the drawing area is far below a pixel, and shorter numbers keep the
// feed small.
const DECIMALS = 5;
// How far from a flag the line may go round it, as a share of the drawing area's shorter side.
const FLAG_REACH = [0.005, 0.2];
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

// `{ tall }` for a flag or a dive gate someone has given a height, and nothing for any other obstacle.
function ownHeight(kind, tall) {
  if (tall === undefined) return {};
  if (!TALL[kind]) throw new Error("Only a flag or a dive gate has a height of its own");
  if (!between(tall, ...TALL[kind])) throw new Error(`A ${kind === "flag" ? "flag" : "dive gate"} is ${TALL[kind].join(" to ")} metres tall`);
  return { tall: metres(tall) };
}

// How a dive gate's top slopes and which side of it is flown, `{ rise, side }`, each only where it is set.
function diveShape(kind, { rise, side }) {
  if (rise === undefined && side === undefined) return {};
  if (kind !== "dive") throw new Error("Only a dive gate has a rise and a side");
  if (rise !== undefined && !between(rise, ...RISES)) throw new Error(`A dive gate's high side is ${RISES.join(" to ")} metres above the other`);
  if (side !== undefined && !SIDES.includes(side)) throw new Error(`A dive gate's side is one of ${SIDES.join(", ")}`);
  return { ...(rise !== undefined && { rise: metres(rise) }), ...(side !== undefined && { side }) };
}

// How far off the ground an obstacle is, `{ raised, stand }`, `stand` only where one is set.
function offTheGround(kind, raised, stand) {
  if (!between(raised, 0, ["gate", "tunnel", "flag"].includes(kind) ? MAX_RAISED : 0)) throw new Error(`A gate, a tunnel or a flag stands 0 to ${MAX_RAISED} metres off the ground, and anything else on it`);
  if (stand === undefined) return { raised: metres(raised) };
  if (!["gate", "tunnel"].includes(kind) || !STANDS.includes(stand)) throw new Error(`A gate's or a tunnel's stand is ${STANDS.join(" or ")}, or left out for legs`);
  return { raised: metres(raised), stand };
}

// An obstacle as it stands. Its name is empty until someone types one, and the page says what kind it is.
function normalizeObstacle({ id, kind, name = "", at, orientation, high = 1, raised = 0, stand, tall, rise, side }) {
  if (!Object.hasOwn(FLOWN, kind)) throw new Error(`An obstacle's kind is one of ${Object.keys(FLOWN).join(", ")}`);
  if (typeof name !== "string" || name.length > MAX_NAME) throw new Error(`An obstacle's name is at most ${MAX_NAME} characters`);
  if (!wholeBetween(orientation, 0, 359)) throw new Error("An obstacle's orientation is a whole number of degrees, 0 to 359");
  if (!wholeBetween(high, 1, kind === "gate" ? MAX_HIGH : 1)) throw new Error(`A gate is 1 to ${MAX_HIGH} high, and nothing else is stacked`);
  const heights = { ...offTheGround(kind, raised, stand), ...ownHeight(kind, tall), ...diveShape(kind, { rise, side }) };
  return { id, kind, name: name.trim(), at: normalizeSpot(at, "Where an obstacle is"), orientation, high, ...heights };
}

// A control point: a place the line goes through, and how high up if someone has said.
function normalizePoint({ controlPoint, height }) {
  const place = { controlPoint: normalizeSpot(controlPoint, "Each control point") };
  if (height === undefined) return place;
  if (!between(height, 0, MAX_RAISED)) throw new Error(`A control point is 0 to ${MAX_RAISED} metres up`);
  return { ...place, height: metres(height) };
}

// What a pass of a flag says of the way round it, `{ round, reach }`, each only where it is set.
function wayRound({ round, reach }, { kind }) {
  if (round === undefined && reach === undefined) return {};
  if (kind !== "flag") throw new Error("Only a flag is gone round");
  if (round !== undefined && round !== true) throw new Error("round is true, or left out");
  if (reach !== undefined && !between(reach, ...FLAG_REACH)) throw new Error(`A flag is gone round ${FLAG_REACH.join(" to ")} from it`);
  return { ...(round && { round }), ...(reach !== undefined && { reach }) };
}

// The turns before and after a pass of a gate or a tunnel, `{ entered, exited }`, each only where it is set.
function turnsRound(entry, { kind }) {
  const set = ["entered", "exited"].filter((field) => entry[field] !== undefined);
  const choices = { gate: TURNS, tunnel: TURNS.filter((turned) => turned !== "over") }[kind] ?? [];
  if (!set.every((field) => choices.includes(entry[field]))) throw new Error(`A gate's entry and exit are each one of ${TURNS.join(", ")}, a tunnel's can't be over, and nothing else has them`);
  return Object.fromEntries(set.map((field) => [field, entry[field]]));
}

// One entry of the lap: a control point, or a pass through one of the `obstacles` (a Map by id).
function normalizeEntry(entry, obstacles) {
  if (entry?.controlPoint) return normalizePoint(entry);
  const { obstacle: id, level = 1, timingPoint } = entry ?? {};
  const obstacle = obstacles.get(id);
  if (!obstacle) throw new Error("Each entry of the course is a control point, or a pass through one of the obstacles");
  if (!wholeBetween(level, 1, obstacle.high)) throw new Error("A pass's level is one of its gate's");
  if (obstacle.kind === "grid") throw new Error("The starting grid isn't part of the lap");
  const { flown = FLOWN[obstacle.kind][0] } = entry;
  if (!FLOWN[obstacle.kind].includes(flown)) throw new Error(`A ${obstacle.kind === "dive" ? "dive gate" : obstacle.kind} is flown ${FLOWN[obstacle.kind].join(", ")}`);
  return { obstacle: id, level, flown, ...wayRound(entry, obstacle), ...turnsRound(entry, obstacle), ...(timingPoint ? { timingPoint } : {}) };
}

// The whole course, `{ course, obstacles, loneTimingPoints }`. An obstacle with no pass in the course only stands there,
// and the line takes no notice of it. A timing point keeps its `id` for as long as it
// is the same place on the course: the timers and the races timed there name it by that. One moved with its
// timer has a new last part, after a dash (timing/timingPoints.js).
function normalizeCourse({ course, obstacles, loneTimingPoints }) {
  const standing = listOf(obstacles, "obstacles").map((obstacle) => normalizeObstacle(obstacle ?? {}));
  checkIds(standing.map(({ id }) => id), "obstacle");
  if (standing.filter(({ kind }) => kind === "grid").length > 1) throw new Error("A track has one starting grid at most");
  const byId = new Map(standing.map((obstacle) => [obstacle.id, obstacle]));
  const entries = listOf(course, "entries in its course").map((entry) => normalizeEntry(entry, byId));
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
