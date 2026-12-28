// What can be done to a course on the Track page, each giving the changed course and leaving the one it was
// given alone. A course is `{ course, obstacles, loneTimingPoints }` (server/shared/trackLine.mjs).
import { FLOWN } from "@shared/trackLine.mjs";

// The most gates one stack has, as the server allows.
const MAX_HIGH = 3;
export const STACKED = Array.from({ length: MAX_HIGH }, (_, idx) => idx + 1);
// Whole turns of this many degrees are close enough for a drawing, and keep the slider's steps even.
export const TURN_STEP = 5;

const KIND_NAMES = { flag: "Flag", tunnel: "Tunnel" };
const GATE_NAMES = { 1: "Gate", 2: "Double gate", 3: "Triple gate" };

// What an obstacle is, for one nobody has named.
export const kindName = ({ kind, high }) => KIND_NAMES[kind] ?? GATE_NAMES[high];

// Which gate of a stack `high` tall `level` is, in words.
export const levelName = (level, high) => (level === 1 ? "bottom" : level === high ? "top" : "middle");

// The pass `entry` in the list: its obstacle's name, and which gate of a stack.
export function passName({ obstacles }, entry) {
  const obstacle = obstacleOf({ obstacles }, entry);
  const name = obstacle.name || kindName(obstacle);
  return obstacle.high > 1 ? `${name}, ${levelName(entry.level, obstacle.high)}` : name;
}

export const obstacleOf = ({ obstacles }, entry) => obstacles.find(({ id }) => id === entry?.obstacle) ?? null;

// Where an entry of the course is, a [x, y] fraction of the drawing area.
const placeOf = (plan, entry) => entry.bend ?? obstacleOf(plan, entry).at;

// An id nothing has had: obstacles, and the timers and races at a timing point, are known by theirs.
export const newId = () => Math.random().toString(36).slice(2, 10);
// The id of the timing point `id` at a new place on the course. Its first part stays, which is how the timer
// there goes with it (server/services/timing/timingPoints.js).
const movedId = (id) => `${id.split("-")[0]}-${newId()}`;

// An angle in radians as an orientation: whole steps, 0 to 355 degrees.
export const orientationAt = (angle) => (((Math.round((angle * 180) / Math.PI / TURN_STEP) * TURN_STEP) % 360) + 360) % 360;

// `plan` with something new put at `index` of the course: `what` is `{ kind, high }`, a "bend" among the kinds.
export function withPlaced(plan, what, { index, at, orientation = 0, id = newId() }) {
  if (what.kind === "bend") return { ...plan, course: plan.course.toSpliced(index, 0, { bend: at }) };
  const obstacle = { id, kind: what.kind, name: "", at, orientation, high: what.high ?? 1 };
  return { ...plan, course: plan.course.toSpliced(index, 0, { obstacle: id, level: 1, flown: "through" }), obstacles: [...plan.obstacles, obstacle] };
}

// `plan` with the bend at `index` turned into an obstacle in the same place, `facing` being its
// `id` and `orientation`.
export function withBendReplaced(plan, index, what, facing) {
  const { bend } = plan.course[index];
  return withPlaced({ ...plan, course: plan.course.toSpliced(index, 1) }, what, { index, at: bend, ...facing });
}

// The way an obstacle at `c` faces to be flown on the way from `before` to `after`, in radians: a gate along it,
// a flag out from the inside of the turn. Between two passes of the one place, a gate faces across the way
// there, so that the line comes round.
function facingBetween(kind, before, c, after) {
  const chord = [after[0] - before[0], after[1] - before[1]];
  const out = [c[0] - (before[0] + after[0]) / 2, c[1] - (before[1] + after[1]) / 2];
  const nothing = ([x, y]) => Math.hypot(x, y) < 1e-3;
  const across = (way) => Math.atan2(way[1], way[0]) + Math.PI / 2;
  if (kind === "flag") return nothing(out) ? across(chord) : Math.atan2(out[1], out[0]);
  return nothing(chord) ? across(out) : Math.atan2(chord[1], chord[0]);
}

// `plan` with the obstacles `ids` turned to face the way the lap goes past them, from the places before and
// after each, on a drawing area of shape `aspect`.
export function facingTheLap(plan, ids, aspect) {
  const { course } = plan;
  if (course.length < 2) return plan;
  const middle = (idx) => {
    const [x, y] = placeOf(plan, course[(idx + course.length) % course.length]);
    return [x * aspect, y];
  };
  const obstacles = plan.obstacles.map((obstacle) => {
    if (!ids.includes(obstacle.id)) return obstacle;
    const idx = course.findIndex((entry) => entry.obstacle === obstacle.id);
    return { ...obstacle, orientation: orientationAt(facingBetween(obstacle.kind, middle(idx - 1), middle(idx), middle(idx + 1))) };
  });
  return { ...plan, obstacles };
}

// `plan` with `changes` to the obstacle `id`. Passes through a gate of the stack that is no longer there take
// the top one, and ones flown a way this kind can't be are flown straight.
export function withObstacle(plan, id, changes) {
  const obstacles = plan.obstacles.map((obstacle) => (obstacle.id === id ? { ...obstacle, ...changes } : obstacle));
  const { high } = obstacles.find((obstacle) => obstacle.id === id);
  return { ...plan, obstacles, course: plan.course.map((entry) => (entry.obstacle === id ? { ...entry, level: Math.min(entry.level, high) } : entry)) };
}

// `plan` with `changes` to the entry at `index`.
export const withEntry = (plan, index, changes) => ({ ...plan, course: plan.course.with(index, { ...plan.course[index], ...changes }) });

// `plan` with a timing point at the pass `index`, or without.
export function withTimingPointAt(plan, index, wanted) {
  const { timingPoint: _, ...entry } = plan.course[index];
  return { ...plan, course: plan.course.with(index, wanted ? { ...entry, timingPoint: newId() } : entry) };
}

// `plan` with what is `held` at `at`: `{ kind: "bend", index }`, `{ kind: "obstacle", id }` or a lone
// `{ kind: "timingPoint", id }`.
export function withMoved(plan, held, at) {
  if (held.kind === "bend") return withEntry(plan, held.index, { bend: at });
  if (held.kind === "obstacle") return withObstacle(plan, held.id, { at });
  return { ...plan, loneTimingPoints: plan.loneTimingPoints.map((point) => (point.id === held.id ? { ...point, at } : point)) };
}

// The timing points that move with what is `held`.
export function timingPointsWith({ course }, held) {
  if (held.kind === "timingPoint") return [held.id];
  return course.flatMap(({ obstacle, timingPoint }) => (held.kind === "obstacle" && obstacle === held.id && timingPoint ? [timingPoint] : []));
}

// `plan` with each of the timing points `ids` a new place, for a timer that has moved, and what each is now.
export function withTimersMoved(plan, ids) {
  const now = new Map(ids.map((id) => [id, movedId(id)]));
  const loneTimingPoints = plan.loneTimingPoints.map((point) => ({ ...point, id: now.get(point.id) ?? point.id }));
  const course = plan.course.map((entry) => (now.has(entry.timingPoint) ? { ...entry, timingPoint: now.get(entry.timingPoint) } : entry));
  return { plan: { ...plan, course, loneTimingPoints }, now };
}

// `plan` without the entry at `index`, and without its obstacle when nothing else flies it. An obstacle on
// the start/finish leaves a bend there, so that taking it away doesn't move the line; taking away the bend does,
// to the entry after it, which can't keep a timing point of its own.
export function withoutEntry(plan, index) {
  const gone = plan.course[index];
  const stays = index === 0 && gone.obstacle && plan.course.length > 1 ? [{ bend: placeOf(plan, gone) }] : [];
  const course = plan.course.toSpliced(index, 1, ...stays);
  const flown = new Set(course.map(({ obstacle }) => obstacle));
  const left = { ...plan, course, obstacles: plan.obstacles.filter(({ id }) => flown.has(id)) };
  return course[0]?.timingPoint ? withTimingPointAt(left, 0, false) : left;
}

export const withoutTimingPoint = (plan, id) => ({ ...plan, loneTimingPoints: plan.loneTimingPoints.filter((point) => point.id !== id) });

// The indexes of the passes in the course, in flying order: what the list shows, as nobody flies a bend.
export const passIndexes = ({ course }) => course.flatMap(({ obstacle }, idx) => (obstacle ? [idx] : []));

// Where the pass at `index` changes places with, one pass earlier (`step` -1) or later (1), or null where it
// can't: the start/finish stays the start, and a lap has two ends.
export function moveTarget(plan, index, step) {
  const passes = passIndexes(plan);
  const target = passes[passes.indexOf(index) + step];
  return index === 0 || !target ? null : target;
}

// `plan` with the entries at `a` and `b` changed over. Bends between them stay, as they shape that part of
// the line whatever is flown there.
export const withSwapped = (plan, a, b) => ({ ...plan, course: plan.course.with(a, plan.course[b]).with(b, plan.course[a]) });

// `plan` with the obstacle of the pass at `index` flown once more, at the end of the lap: at the next gate up
// of a stack, as that is the usual reason.
export function withFlownAgain(plan, index) {
  const { obstacle, level, flown } = plan.course[index];
  const { high } = obstacleOf(plan, plan.course[index]);
  return { ...plan, course: [...plan.course, { obstacle, level: (level % high) + 1, flown }] };
}

const FLOWN_WORDS = {
  through: "Straight through",
  back: "Straight through, the other way",
  over: "Over the top, then back through",
  "over-back": "Over the top from the other side, then back through",
};
// How an obstacle of `kind` can be flown, as [value, words].
export const flownOptions = (kind) => FLOWN[kind].map((flown) => [flown, FLOWN_WORDS[flown]]);

// How the pass `entry` is flown, in a sentence, on `side` of a flag ("left" or "right").
export function howFlown(plan, entry, side) {
  const { kind, high } = obstacleOf(plan, entry);
  if (kind === "flag") return `Go round it, keeping the flag on your ${side}.`;
  if (kind === "tunnel") return "Fly all the way through the tunnel.";
  const gate = high > 1 ? `the ${levelName(entry.level, high)} gate` : "it";
  return entry.flown.startsWith("over") ? `Go over the top, turn, and come back through ${gate}.` : `Fly straight through ${gate}.`;
}
