"use strict";

// Race logs from v0.2.0 and before, when a pilot could be moved to a spare timer slot while racing: a
// `move` among the race director's changes. A pilot is now on one timer slot for the whole of an
// attempt, so such a log is read with each pilot on the one they finished on, and their crossings,
// thresholds and signal from the one before brought to it. A migration of saved logs, so it stays.

// The moves among `changes`, in the order they were made: { pilotId, to, atMs, untilMs }, `untilMs`
// when one was undone (null while in force), as the pilot was on the spare until then.
function movesOf(changes) {
  const made = [];
  const kept = [];
  for (const change of changes) {
    if (change.undo) {
      const taken = kept.pop();
      if (taken) taken.untilMs = change.atMs;
      continue;
    }
    const entry = { ops: change.ops.filter((op) => op.op === "move"), untilMs: null };
    made.push(entry);
    kept.push(entry);
  }
  return made.flatMap(({ ops, untilMs }) => ops.map(({ pilotId, to, atMs }) => ({ pilotId, to, atMs, untilMs })));
}

// A race log's `lines`, each pilot moved mid-race settled on one timer slot, as above. By the last
// attempt's moves, the one that counts. Lines with no moves are answered as they are.
function withMovesSettled(lines) {
  const attempt = Math.max(...lines.filter((line) => line.kind === "state").map((line) => line.attempt));
  const moves = movesOf(lines.filter((line) => line.kind === "change" && line.attempt === attempt));
  if (!moves.length) return lines;

  const slotAt = ({ pilotId, timerSlot }, atMs) =>
    moves.findLast((move) => move.pilotId === pilotId && move.atMs <= atMs && (move.untilMs === null || atMs < move.untilMs))?.to ?? timerSlot;
  const seats = lines.filter((line) => line.kind === "seat").map((seat) => ({ ...seat, settled: slotAt(seat, Infinity) }));

  // Where a line about `timerSlot` at `atMs` goes: its pilot's settled timer slot. With nobody on it
  // then, it stays, or is nobody's (null) if a pilot settled there, who would otherwise be given it.
  const settledSlot = (timerSlot, atMs) =>
    seats.find((seat) => slotAt(seat, atMs) === timerSlot)?.settled ?? (seats.some((seat) => seat.settled === timerSlot) ? null : timerSlot);
  const settledLevels = (levels, atMs) => levels.map((level, idx) => {
    const seat = seats.find(({ settled }) => settled === idx + 1);
    return seat ? levels[slotAt(seat, atMs) - 1] : level;
  });

  return lines.map((line) => {
    if (line.kind === "seat") return { ...line, timerSlot: slotAt(line, Infinity) };
    if (line.kind === "crossing" || line.kind === "timer") return { ...line, timerSlot: settledSlot(line.timerSlot, line.crossedAtMs ?? line.atMs) };
    if (line.kind === "signal") return { ...line, levels: settledLevels(line.levels, line.atMs) };
    return line;
  });
}

module.exports = { withMovesSettled };
