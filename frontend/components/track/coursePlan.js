// What can be done to a course on the Track page, each giving the changed course and leaving the one it was
// given alone. A course is `{ course, obstacles, loneTimingPoints }` (server/shared/trackLine.mjs).
import { newId } from "@shared/timingPoints.mjs";
import { levelsFlown } from "@shared/openings.mjs";
import { FLOWN } from "@shared/trackLine.mjs";
import { comingFrom, facingFor, howDived } from "./diveGate";
import { howTurned } from "./gateTurns";

// The most gates one stack has, as the server allows.
const MAX_HIGH = 3;
export const STACKED = Array.from({ length: MAX_HIGH }, (_, idx) => idx + 1);
// Whole turns of this many degrees are close enough for a drawing, and keep the slider's steps even.
export const TURN_STEP = 5;

const KIND_NAMES = { flag: "Flag", tunnel: "Tunnel", grid: "Starting grid", dive: "Dive gate" };
const GATE_NAMES = { 1: "Gate", 2: "Double gate", 3: "Triple gate" };

// Where each launch stand of the starting grid is along it, in steps from the middle: four, for the picture of one.
export const STANDS = [-1.5, -0.5, 0.5, 1.5];
// The colours of the four pilots who take off from them in the sample race.
export const STAND_COLOURS = ["#ff2020", "#2f6bff", "#18e05a", "#ff8000"];

// How wide a gate is drawn where its size isn't known, as a share of the drawing area's shorter side.
export const GATE_SHARE = 0.05;

export const obstacleCount = (count) => `${count} ${count === 1 ? "obstacle" : "obstacles"}`;

// The starting grid, where someone has put one, and the obstacles without it, which are all there is to fly.
export const gridOf = ({ obstacles }) => obstacles.find(({ kind }) => kind === "grid") ?? null;
export const withoutGrid = ({ obstacles }) => obstacles.filter(({ kind }) => kind !== "grid");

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

// One opening of an obstacle, which can have a light of its own: a pass's name, or for a dive gate that has to be flown through a
// certain side, that and which of the two it is.
export function openingName(plan, at) {
  const obstacle = obstacleOf(plan, at);
  if (levelsFlown(obstacle, 1).length === 1) return passName(plan, at);
  const way = plan.course.find((entry) => entry.obstacle === at.obstacle)?.flown === "up" ? "entrance" : "exit";
  return `${passName(plan, at)}, ${at.level === 1 ? "top" : way}`;
}

export const obstacleOf = ({ obstacles }, entry) => obstacles.find(({ id }) => id === entry?.obstacle) ?? null;

// Where an entry of the course is, a [x, y] fraction of the drawing area.
const placeOf = (plan, entry) => entry.controlPoint ?? obstacleOf(plan, entry).at;

// An angle in radians as an orientation: whole steps, 0 to 355 degrees.
export const orientationAt = (angle) => (((Math.round((angle * 180) / Math.PI / TURN_STEP) * TURN_STEP) % 360) + 360) % 360;

// How tall a new flag or dive gate is: as the last one put down, as a set of them is usually one size.
const nextTall = ({ obstacles }, what) => obstacles.findLast(({ kind }) => kind === what)?.tall;

// `plan` with something new put at `index` of the course: `what` is `{ kind, high }`, a "controlPoint" among the kinds.
export function withPlaced(plan, what, { index, at, orientation = 0, id = newId() }) {
  if (what.kind === "controlPoint") return { ...plan, course: plan.course.toSpliced(index, 0, { controlPoint: at }) };
  const tall = nextTall(plan, what.kind);
  const obstacle = { id, kind: what.kind, name: "", at, orientation, high: what.high ?? 1, raised: 0, ...(tall && { tall }) };
  const standing = { ...plan, obstacles: [...plan.obstacles, obstacle] };
  return what.kind === "grid" ? standing : withPassAt(standing, id, index);
}

// `plan` with the control point at `index` turned into an obstacle in the same place, `facing` being its
// `id` and `orientation`.
export function withPointReplaced(plan, index, what, facing) {
  const { controlPoint } = plan.course[index];
  return withPlaced({ ...plan, course: plan.course.toSpliced(index, 1) }, what, { index, at: controlPoint, ...facing });
}

// The way a gate at `c` faces to be flown on the way from `before` to `after`, in radians: along it, or between two
// passes of the one place across the way there, so that the line comes round.
function facingBetween(before, c, after) {
  const chord = [after[0] - before[0], after[1] - before[1]];
  if (Math.hypot(...chord) >= 1e-3) return Math.atan2(chord[1], chord[0]);
  return Math.atan2(c[1] - before[1], c[0] - before[0]) + Math.PI / 2;
}

// The angle, in radians, at which the lap comes to the entry at `index` of the course from the one before it, on a drawing area
// of shape `aspect`. For a dive gate with nothing before it, that is the way it faces.
export function comingTo(plan, index, aspect) {
  const { course } = plan;
  const [from, to] = [course.at(index - 1), course[index]].map((entry) => placeOf(plan, entry));
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 1e-3) return comingFrom(obstacleOf(plan, course[index]), course[index].flown);
  return Math.atan2(to[1] - from[1], (to[0] - from[0]) * aspect);
}

// The way round a flag at `c` that has it on the inside of the turn from `before` to `after`.
function wayRound(before, c, after) {
  const turn = (c[0] - before[0]) * (after[1] - c[1]) - (c[1] - before[1]) * (after[0] - c[0]);
  return turn < 0 ? "anticlockwise" : "clockwise";
}

// `plan` with the obstacles `ids` turned to face the way the lap goes past them, and flags among them passed on the
// inside of the turn, from the places before and after each, on a drawing area of shape `aspect`.
export function facingTheLap(plan, ids, aspect) {
  const { course } = plan;
  if (course.length < 2) return plan;
  const middle = (idx) => {
    const [x, y] = placeOf(plan, course[(idx + course.length) % course.length]);
    return [x * aspect, y];
  };
  return ids.reduce((turned, id) => {
    const idx = course.findIndex((entry) => entry.obstacle === id);
    if (idx < 0) return turned;
    const places = [middle(idx - 1), middle(idx), middle(idx + 1)];
    const { kind } = obstacleOf(plan, course[idx]);
    if (kind === "flag") return withEntry(turned, idx, { flown: wayRound(...places) });
    if (kind === "dive") return withObstacle(turned, id, { orientation: orientationAt(facingFor(course[idx].flown, comingTo(plan, idx, aspect))) });
    return withObstacle(turned, id, { orientation: orientationAt(facingBetween(...places)) });
  }, plan);
}

// `plan`'s obstacles as they are drawn, each flag in the lap leaning over the `line` (courseLine's) where that first
// passes it.
export function asTheyStand({ course, obstacles }, { places, marks }, aspect) {
  return obstacles.map((obstacle) => {
    const index = obstacle.kind === "flag" ? course.findIndex((entry) => entry.obstacle === obstacle.id) : -1;
    const beside = places[marks[index]]?.at;
    if (!beside) return obstacle;
    return { ...obstacle, orientation: orientationAt(Math.atan2(beside[1] - obstacle.at[1], (beside[0] - obstacle.at[0]) * aspect)) };
  });
}

// Those of `turning` that something new, moved or gone at `index` of the course turns: itself and its neighbours.
export function turnedAt({ course }, index, turning) {
  const here = [-1, 0, 1].map((step) => course[(index + step + course.length) % course.length]?.obstacle);
  return turning.filter((id) => here.includes(id));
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

// `plan` with what is `held` at `at`: `{ kind: "controlPoint", index }`, `{ kind: "obstacle", id }` or a lone
// `{ kind: "timingPoint", id }`.
export function withMoved(plan, held, at) {
  if (held.kind === "controlPoint") return withEntry(plan, held.index, { controlPoint: at });
  if (held.kind === "obstacle") return withObstacle(plan, held.id, { at });
  return { ...plan, loneTimingPoints: plan.loneTimingPoints.map((point) => (point.id === held.id ? { ...point, at } : point)) };
}

// The timing points that move with what is `held`.
export function timingPointsWith({ course }, held) {
  if (held.kind === "timingPoint") return [held.id];
  return course.flatMap(({ obstacle, timingPoint }) => (held.kind === "obstacle" && obstacle === held.id && timingPoint ? [timingPoint] : []));
}

// `plan` without the entry at `index`, and without its obstacle when no other entry flies it. An obstacle on
// the start/finish leaves a control point there, so that taking it away doesn't move the line; taking away that does,
// to the entry after it, which can't keep a timing point of its own.
export function withoutEntry(plan, index) {
  const gone = plan.course[index];
  const stays = index === 0 && gone.obstacle && plan.course.length > 1 ? [{ controlPoint: placeOf(plan, gone) }] : [];
  const course = plan.course.toSpliced(index, 1, ...stays);
  const stillFlown = course.some(({ obstacle }) => obstacle === gone.obstacle);
  const left = stillFlown ? { ...plan, course } : withoutObstacle({ ...plan, course }, gone.obstacle);
  return course[0]?.timingPoint ? withTimingPointAt(left, 0, false) : left;
}

// `plan` without the obstacle `id`, which the lap doesn't fly.
export const withoutObstacle = (plan, id) => ({ ...plan, obstacles: plan.obstacles.filter((obstacle) => obstacle.id !== id) });

export const withoutTimingPoint = (plan, id) => ({ ...plan, loneTimingPoints: plan.loneTimingPoints.filter((point) => point.id !== id) });

// The obstacles that aren't part of the lap and could be.
export const notFlown = ({ course, obstacles }) => withoutGrid({ obstacles }).filter(({ id }) => !course.some(({ obstacle }) => obstacle === id));

// `plan` with the obstacle `id` left standing and no longer part of the lap.
export function withoutPasses(plan, id) {
  const passes = passIndexes(plan).filter((index) => plan.course[index].obstacle === id);
  // From the last, so that the others keep their places; each time with every obstacle still there.
  return passes.reduceRight((left, index) => ({ ...withoutEntry(left, index), obstacles: plan.obstacles }), plan);
}

// `plan` with the obstacle `id` flown at `index` of the course, in the first of the ways it can be.
export function withPassAt(plan, id, index) {
  const [flown] = FLOWN[obstacleOf(plan, { obstacle: id }).kind];
  return { ...plan, course: plan.course.toSpliced(index, 0, { obstacle: id, level: 1, flown }) };
}

// Which index of the course something at the place `near` (nearestOnOutline's) on its line goes in at.
export const indexOnLine = ({ marks }, near) => marks.filter((mark) => mark <= near.span).length;

// The id of the obstacle `selected` (useCourseEditing's) is a pass of or is itself, or null.
export function selectedObstacle({ course }, selected) {
  if (selected?.kind === "obstacle") return selected.id;
  return (selected?.kind === "pass" && course[selected.index]?.obstacle) || null;
}

// The indexes of the passes in the course, in flying order, which their numbers go by, as nobody flies through a control point.
export const passIndexes = ({ course }) => course.flatMap(({ obstacle }, idx) => (obstacle ? [idx] : []));

// The places in the flying order of the passes of the obstacle `id`: those through its opening at `level`, or all.
export const numbersOn = (plan, id, level) =>
  passIndexes(plan).flatMap((index, at) => {
    const entry = plan.course[index];
    return entry.obstacle === id && (!level || levelsFlown(obstacleOf(plan, entry), entry.level).includes(level)) ? [at + 1] : [];
  });

// Where the entry at `index` changes places with, one earlier (`step` -1) or later (1), or null where it can't: the
// start/finish stays the start, and a lap has two ends.
export function moveTarget({ course }, index, step) {
  const target = index + step;
  return index === 0 || target === 0 || target === course.length ? null : target;
}

// `plan` with the entries at `a` and `b` changed over.
export const withSwapped = (plan, a, b) => ({ ...plan, course: plan.course.with(a, plan.course[b]).with(b, plan.course[a]) });

// `plan` with the obstacle of the pass at `index` flown once more, at the end of the lap: at the next gate up
// of a stack, as that is the usual reason.
export function withFlownAgain(plan, index) {
  const { obstacle, level, flown } = plan.course[index];
  const { high } = obstacleOf(plan, plan.course[index]);
  return { ...plan, course: [...plan.course, { obstacle, level: (level % high) + 1, flown }] };
}

// The ways round a flag, as [value, words].
export const WAYS_ROUND = [
  ["clockwise", "On your right, so you go clockwise"],
  ["anticlockwise", "On your left, so you go anticlockwise"],
];

// `plan` with the dive gate of the pass at `index` flown the other way: turned to match, unless another pass has it as it is.
export function withDiveFlown(plan, index, flown) {
  const { obstacle: id } = plan.course[index];
  const next = withEntry(plan, index, { flown });
  if (passIndexes(plan).filter((each) => plan.course[each].obstacle === id).length > 1) return next;
  return withObstacle(next, id, { orientation: (obstacleOf(plan, plan.course[index]).orientation + 180) % 360 });
}

// How the pass at `index` is flown, in a sentence, on a drawing area of shape `aspect`.
export function howFlown(plan, index, aspect) {
  const { level, flown, round } = plan.course[index];
  const obstacle = obstacleOf(plan, plan.course[index]);
  const { kind, high } = obstacle;
  if (kind === "dive") return howDived(obstacle, flown, comingTo(plan, index, aspect));
  if (kind === "flag") return `${round ? "Loop" : "Go"} round it, keeping the flag on your ${flown === "clockwise" ? "right" : "left"}.`;
  return howTurned(plan, index, aspect, kind === "tunnel" ? "the tunnel" : high > 1 ? `the ${levelName(level, high)} gate` : "it");
}
