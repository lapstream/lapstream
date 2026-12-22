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
//   { op: "move", pilotId, from, to, atMs }   a pilot moved off a timer slot giving trouble onto a
//                                   spare, `to`, from `atMs` (seating.js). Made only while the
//                                   race is racing; it is asked for with the pilot and `to`, and
//                                   `from` and `atMs` are filled in as it is made. Undone, it ends
//                                   at the undo rather than never having been: the timer was
//                                   tuned to it, so the spare's crossings till then were the
//                                   pilot's

const HOW = new Set(["peak", "hand", "typed"]);

// Each change in order, with when it was taken back (`undoneAtMs`, null while in force): each
// undo takes back the latest change not already taken back.
function withUndos(changes) {
  const made = [];
  const kept = [];
  for (const change of changes) {
    if (!change.undo) {
      const entry = { change, undoneAtMs: null };
      made.push(entry);
      kept.push(entry);
    } else {
      const taken = kept.pop();
      if (taken) taken.undoneAtMs = change.atMs;
    }
  }
  return made;
}

// The changes still in force.
const inForce = (changes) => withUndos(changes).filter((entry) => entry.undoneAtMs === null).map((entry) => entry.change);

// Every move made, each until it was undone (`untilMs`, null while in force).
const movesOf = (changes) =>
  withUndos(changes).flatMap(({ change, undoneAtMs }) =>
    change.ops.filter((op) => op.op === "move").map(({ pilotId, from, to, atMs }) => ({ pilotId, from, to, atMs, untilMs: undoneAtMs }))
  );

// The decisions scoreRace takes, from a race's change lines in order: those in force, and every
// move made.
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
  return { stopped: [...stopped], counted: [...counted], handLaps: [...handLaps.values()], moves: movesOf(changes) };
}

// The checks marked fine by changes still in force, by key, with who marked each and when.
function finesOf(changes) {
  const fines = new Map();
  for (const change of inForce(changes)) {
    for (const op of change.ops) if (op.op === "fine") fines.set(op.check, { by: change.by, atMs: change.atMs });
  }
  return fines;
}

// Why moving a pilot can't be made, or null when it can: only while the race is racing, as it
// re-tunes the timer, and only onto a spare still free.
function moveProblem(op, race) {
  if (!race.racing) return "A pilot can be moved to another timer slot only while the race is racing";
  if (!race.pilotIds.has(op.pilotId)) return `Pilot ${op.pilotId} isn't in this race`;
  if (!race.spares.includes(op.to)) return race.spares.length ? `Timer slot ${op.to} isn't a spare: the spares are ${race.spares.join(", ")}` : "There's no spare timer slot: every timer slot in use has a pilot or has been moved off";
  return null;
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
// crossings' ids, its pilots, the hand laps in force, the times a hand lap must fall between
// (after the tone, and before the race ended or now, whichever is first), whether it is racing,
// and its spare timer slots still free.
function opProblem(op, race) {
  if (op.op === "stop" || op.op === "count") return race.crossingIds.has(op.crossingId) ? null : `There's no crossing ${op.crossingId} in this race`;
  if (op.op === "remove-lap") return race.handLapIds.has(op.handLapId) ? null : `There's no lap timed by hand called ${op.handLapId}`;
  if (op.op === "fine") return typeof op.check === "string" && op.check ? null : "A check is marked fine by its key";
  if (op.op === "move") return moveProblem(op, race);
  if (op.op === "add-lap") return addLapProblem(op, race);
  return `There's no change called "${op.op}"`;
}

// The change line for `ops` made by `by` in `attempt`, checked against `race` (opProblem's), with
// an id for each new hand lap, counting on from every hand lap made in the race, undone or not,
// and each move's receiver left and moment (`race.receiverOf(pilotId)`, `race.nowMs`). Throws on
// an op that can't be made, saying why.
function changeLine({ ops, by, attempt, changes, race }) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("A change needs something to change");
  let made = changes.flatMap((change) => change.ops ?? []).filter((op) => op.op === "add-lap").length;
  const named = ops.map((op) => {
    if (op.op === "add-lap") return { ...op, handLapId: `h${(made += 1)}` };
    if (op.op === "move") return { op: "move", pilotId: op.pilotId, from: race.timerSlotOf?.(op.pilotId) ?? null, to: op.to, atMs: race.nowMs };
    return op;
  });
  const handLapIds = new Set(decisionsOf(changes).handLaps.map((lap) => lap.id));
  for (const op of named) {
    const problem = opProblem(op, { ...race, handLapIds });
    if (problem) throw new Error(problem);
    if (op.op === "add-lap") handLapIds.add(op.handLapId);
  }
  return { kind: "change", attempt, by, ops: named };
}

// The change lines a re-run, `attempt`, starts with: the moves still in force, as a pilot moved off
// a timer slot giving trouble stays off it until the race director moves them back. Everything
// else changed the laps flown, which the re-run leaves behind.
function movesCarriedTo(attempt, changes) {
  return inForce(changes)
    .map(({ by, ops }) => ({ kind: "change", attempt, by, ops: ops.filter((op) => op.op === "move") }))
    .filter((change) => change.ops.length);
}

// The undo line, or a refusal when there is nothing to take back.
function undoLine({ by, attempt, changes }) {
  if (!inForce(changes).length) throw new Error("There's nothing to undo");
  return { kind: "change", attempt, by, undo: true };
}

module.exports = { decisionsOf, finesOf, changeLine, movesCarriedTo, undoLine };
