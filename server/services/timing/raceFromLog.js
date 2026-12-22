"use strict";

const { scoreRace } = require("./scoreRace");
const { decisionsOf } = require("./raceChanges");

// Each timer slot's thresholds as race control sent them: [{ atMs, value }] in order.
function thresholdsOf(lines) {
  const thresholds = {};
  for (const { kind, command, timerSlot, value, atMs } of lines) {
    if (kind === "timer" && command === "threshold") thresholds[timerSlot] = [...(thresholds[timerSlot] ?? []), { atMs, value }];
  }
  return thresholds;
}

// The signal from `fromMs` on, each reading as [atMs, level on timer slot 1, timer slot 2, ...].
function signalOf(lines, fromMs) {
  return lines.filter((line) => line.kind === "signal" && line.atMs >= fromMs).map((line) => [line.atMs, ...line.levels]);
}

// A race read back from its race log (docs/design/race-log.md), as race control wrote it
// (raceControl.js): what was staged, who was on which timer slot, every crossing with the id race
// control gave it, each timer slot's thresholds, and the last attempt, which is the one that
// counts: its state as the log ends, its tone (null before it), how it ended and the race
// director's changes to it. `lines` are the log's, in order.
function lastAttemptOf(lines) {
  const raceLine = lines.find((line) => line.kind === "race");
  if (!raceLine) throw new Error("This race log names no race");
  const states = lines.filter((line) => line.kind === "state");
  if (!states.length) throw new Error("This race log's race was never staged");
  const attempt = Math.max(...states.map((line) => line.attempt));
  const toneLine = states.find((line) => line.attempt === attempt && line.state === "racing");
  const endLine = states.find((line) => line.attempt === attempt && line.state === "ended");
  return {
    race: raceLine.race,
    seats: lines.filter((line) => line.kind === "seat").map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot })),
    crossings: lines
      .filter((line) => line.kind === "crossing" && !line.repeat)
      .map((line, idx) => ({ id: idx + 1, timerSlot: line.timerSlot, crossedAtMs: line.crossedAtMs, peak: line.peak })),
    thresholds: thresholdsOf(lines),
    attempt,
    state: states.at(-1).state,
    toneAtMs: toneLine?.toneAtMs ?? null,
    ended: endLine ? { by: endLine.endedBy, atMs: endLine.atMs } : null,
    changes: lines.filter((line) => line.kind === "change" && line.attempt === attempt),
    finalised: lines.some((line) => line.kind === "finalised"),
  };
}

// A race that has been flown, read back from its race log as above. Throws for one whose last
// attempt never started.
function raceFromLog(lines) {
  const read = lastAttemptOf(lines);
  if (read.toneAtMs === null) throw new Error("This race log's race never started");
  return read;
}

// A race read from its log, scored with its rules and the race director's changes, as race
// control's status gives a race that has ended.
function statusOf(read) {
  const endedAtMs = read.ended?.by === "end-race" ? read.ended.atMs : null;
  const score = scoreRace({
    crossings: read.crossings,
    seats: read.seats,
    rules: read.race.rules,
    toneAtMs: read.toneAtMs,
    endedAtMs,
    decisions: decisionsOf(read.changes),
  });
  return {
    state: "ended",
    attempt: read.attempt,
    toneAtMs: read.toneAtMs,
    endedAtMs,
    ended: read.ended,
    crossings: read.crossings,
    score,
    changes: read.changes,
    thresholds: read.thresholds,
  };
}

module.exports = { lastAttemptOf, raceFromLog, statusOf, signalOf };
