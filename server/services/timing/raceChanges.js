"use strict";

// The race director's changes to a race (docs/design/race-control.md): decisions over the timer's
// crossings, which never change themselves, so nothing is lost and re-scoring keeps them. Each change is a line in the race log, `{ kind: "change", attempt, by, ops }`, and so
// is each undo, `{ kind: "change", attempt, by, undo: true }`; the decisions in force are worked
// out from the lines. A change is one or more ops made together, as moving a lap stops one
// crossing and counts another, so one undo takes back all of it:
//
//   { op: "stop", crossingId }      a crossing stops counting
//   { op: "count", crossingId }     a crossing counts, whatever the rules say
//   { op: "add-lap", pilotId, atMs, how, handLapId }   a lap timed by hand, `how` it was timed:
//                                   at the top of the signal ("peak"), where it was put ("hand")
//                                   or typed in ("typed"); its id is given when it is made
//   { op: "remove-lap", handLapId } a lap timed by hand taken away
//   { op: "fine", check }           one of the race's checks (raceChecks.js, by its key) looked
//                                   at and found right; nothing about the scoring changes

const HOW = new Set(["peak", "hand", "typed"]);

// The changes still in force: each undo takes back the latest change not already taken back.
function inForce(changes) {
  const kept = [];
  for (const change of changes) {
    if (change.undo) kept.pop();
    else kept.push(change);
  }
  return kept;
}

// The decisions scoreRace takes, from a race's change lines in order: those in force.
function decisionsOf(changes) {
  const stopped = new Set();
  const counted = new Set();
  const handLaps = new Map();
  for (const op of inForce(changes).flatMap((change) => change.ops)) {
    if (op.op === "stop") {
      stopped.add(op.crossingId);
      counted.delete(op.crossingId);
    } else if (op.op === "count") {
      counted.add(op.crossingId);
      stopped.delete(op.crossingId);
    } else if (op.op === "add-lap") handLaps.set(op.handLapId, { id: op.handLapId, pilotId: op.pilotId, atMs: op.atMs, how: op.how });
    else if (op.op === "remove-lap") handLaps.delete(op.handLapId);
  }
  return { stopped: [...stopped], counted: [...counted], handLaps: [...handLaps.values()] };
}

// The rules a race is scored by: the last it was scored again with by a change still in force,
// else those it was flown with (`flown`).
function rulesInForce(changes, flown) {
  const taken = inForce(changes).flatMap((change) => change.ops).filter((op) => op.op === "rules");
  return taken.at(-1)?.rules ?? flown;
}

// The checks marked fine by changes still in force, by key, with who marked each and when.
function finesOf(changes) {
  const fines = new Map();
  for (const change of inForce(changes)) {
    for (const op of change.ops) if (op.op === "fine") fines.set(op.check, { by: change.by, atMs: change.atMs });
  }
  return fines;
}

// Why a lap timed by hand can't be added, or null when it can: for a pilot in the race, timed one
// of the ways there are, between the tone and the end of the race.
function addLapProblem(op, race) {
  if (!race.pilotIds.has(op.pilotId)) return `Pilot ${op.pilotId} isn't in this race`;
  if (!HOW.has(op.how)) return `A lap is timed by hand at the top of the signal, where it was put, or typed in, not "${op.how}"`;
  if (!(Number.isFinite(op.atMs) && op.atMs >= race.fromMs && op.atMs < race.untilMs)) return "A lap timed by hand has to fall between the tone and the end of the race";
  return null;
}

// Why `op` can't be made to the race, or null when it can. `race` says what is in it: its
// crossings' ids, its pilots, the hand laps in force, the crossings stopped, the times a hand lap must fall between
// (after the tone, and before the race ended or now, whichever is first).
function opProblem(op, race) {
  if ((op.op === "stop" || op.op === "count") && !race.crossingIds.has(op.crossingId)) return `There's no crossing ${op.crossingId} in this race`;
  // Moving a lap stops its crossing and adds one: taken twice, from two screens, it would leave two.
  if (op.op === "stop") return race.stopped.has(op.crossingId) ? "That crossing has already been taken away, perhaps on another screen" : null;
  if (op.op === "count") return null;
  if (op.op === "remove-lap") return race.handLapIds.has(op.handLapId) ? null : `There's no lap timed by hand called ${op.handLapId}`;
  if (op.op === "fine") return typeof op.check === "string" && op.check ? null : "A check is marked fine by its key";
  if (op.op === "add-lap") return addLapProblem(op, race);
  return `There's no change called "${op.op}"`;
}

// The change line for `ops` made by `by` in `attempt`, checked against `race` (opProblem's), with
// an id for each new hand lap, counting on from every hand lap made in the race, undone or not.
// Throws on an op that can't be made, saying why.
function changeLine({ ops, by, attempt, changes, race }) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("A change needs something to change");
  let made = changes.flatMap((change) => change.ops ?? []).filter((op) => op.op === "add-lap").length;
  const named = ops.map((op) => (op.op === "add-lap" ? { ...op, handLapId: `h${(made += 1)}` } : op));
  const decided = decisionsOf(changes);
  const handLapIds = new Set(decided.handLaps.map((lap) => lap.id));
  const stopped = new Set(decided.stopped);
  for (const op of named) {
    const problem = opProblem(op, { ...race, handLapIds, stopped });
    if (problem) throw new Error(problem);
    if (op.op === "add-lap") handLapIds.add(op.handLapId);
  }
  return { kind: "change", attempt, by, ops: named };
}

// The change line that scores a race again by `rules`, made by `by`. A line of its own rather than
// an op anyone can send: the rules are the race's group's, never the caller's.
const rulesLine = ({ rules, by, attempt }) => ({ kind: "change", attempt, by, ops: [{ op: "rules", rules }] });

// The undo line, or a refusal when there is nothing to take back.
function undoLine({ by, attempt, changes }) {
  if (!inForce(changes).length) throw new Error("There's nothing to undo");
  return { kind: "change", attempt, by, undo: true };
}

module.exports = { decisionsOf, finesOf, rulesInForce, changeLine, rulesLine, undoLine };
