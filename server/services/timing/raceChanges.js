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
//
// The first four take a `split` too, for a split timer's crossings (scoreSplits.js), whose ids are its own.
//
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

// The decisions scoreRace takes, from a race's change lines in order: those in force about the start/finish
// line's crossings, or for scoreSplits those about `split`'s.
function decisionsOf(changes, split = null) {
  const stopped = new Set();
  const counted = new Set();
  const handLaps = new Map();
  for (const op of inForce(changes).flatMap((change) => change.ops)) {
    if ((op.split ?? null) !== split) continue;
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
// of the ways there are, between the tone and the end of the race. At a split, it is a crossing of it.
function addLapProblem(op, race, timer) {
  if (!timer.pilotIds.has(op.pilotId)) return op.split === undefined ? `Pilot ${op.pilotId} isn't in this race` : `Pilot ${op.pilotId} has no timer slot on Split ${op.split}`;
  if (!HOW.has(op.how)) return `A lap is timed by hand at the top of the signal, where it was put, or typed in, not "${op.how}"`;
  if (!(Number.isFinite(op.atMs) && op.atMs >= race.fromMs && op.atMs < race.untilMs)) return "A lap timed by hand has to fall between the tone and the end of the race";
  return null;
}

// What a change to a race can be about, for changeLine: its crossings and pilots at the start/finish line and
// at each split timer, and the times a hand lap must fall between (`fromMs`, after the tone, and
// `untilMs`, before the race ended or now, whichever is first).
function changeable({ crossings, seats, splits = [], fromMs, untilMs }) {
  const timerOf = (timer) => ({ crossingIds: new Set(timer.crossings.map(({ id }) => id)), pilotIds: new Set(timer.seats.map(({ pilotId }) => pilotId)) });
  return { timers: new Map([[null, timerOf({ crossings, seats })], ...splits.map((timer) => [timer.split, timerOf(timer)])]), fromMs, untilMs };
}

// Why `op` can't be made to the race (`changeable`), or null when it can, `decided` being what is in force
// at its timer: the hand laps and the crossings stopped.
function opProblem(op, race, decided) {
  if (op.op === "fine") return typeof op.check === "string" && op.check ? null : "A check is marked fine by its key";
  const timer = race.timers.get(op.split ?? null);
  if (!timer) return `This race had no Split ${op.split}`;
  if ((op.op === "stop" || op.op === "count") && !timer.crossingIds.has(op.crossingId)) return `There's no crossing ${op.crossingId} in this race`;
  // Moving a lap stops its crossing and adds one: taken twice, from two screens, it would leave two.
  if (op.op === "stop") return decided.stopped.includes(op.crossingId) ? "That crossing has already been taken away, perhaps on another screen" : null;
  if (op.op === "count") return null;
  if (op.op === "remove-lap") return decided.handLaps.some(({ id }) => id === op.handLapId) ? null : `There's no lap timed by hand called ${op.handLapId}`;
  if (op.op === "add-lap") return addLapProblem(op, race, timer);
  return `There's no change called "${op.op}"`;
}

// The change line for `ops` made by `by` in `attempt`, checked against `race` (`changeable`), with
// an id for each new hand lap, counting on from every hand lap made in the race, undone or not.
// Throws on an op that can't be made, saying why.
function changeLine({ ops, by, attempt, changes, race }) {
  if (!Array.isArray(ops) || !ops.length) throw new Error("A change needs something to change");
  let made = changes.flatMap((change) => change.ops ?? []).filter((op) => op.op === "add-lap").length;
  const named = ops.map((op) => (op.op === "add-lap" ? { ...op, handLapId: `h${(made += 1)}` } : op));
  named.forEach((op, idx) => {
    const problem = opProblem(op, race, decisionsOf([...changes, { ops: named.slice(0, idx) }], op.split ?? null));
    if (problem) throw new Error(problem);
  });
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

module.exports = { changeable, decisionsOf, finesOf, rulesInForce, changeLine, rulesLine, undoLine };
