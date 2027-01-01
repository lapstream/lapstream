"use strict";

const { scoreRace } = require("./scoreRace");
const { scoreSplits } = require("./scoreSplits");
const { decisionsOf, rulesInForce } = require("./raceChanges");
const { linesOf } = require("./raceLog");
const { createSilences } = require("./splitGaps");
const { withLevelsOnSlots } = require("./seating");

// `thresholds`, each timer slot's as [{ atMs, value }] in order, with those a timer that sets its own
// says it has now: `line`'s `values`, timer slot 1 first, null for one it said nothing of.
function withTimersOwn(thresholds, { atMs, values }) {
  const next = { ...thresholds };
  values.forEach((value, idx) => {
    const had = next[idx + 1] ?? [];
    if (value !== null && had.at(-1)?.value !== value) next[idx + 1] = [...had, { atMs, value }];
  });
  return next;
}

// Each timer slot's thresholds from one timer's `lines`, as race control sent them, or as the timer said
// they were if it sets its own (`levels`, those the race was staged with on it).
function thresholdsOf(lines, levels) {
  const levelsAreTimers = levels?.threshold.automatic === true;
  return lines.reduce((thresholds, line) => {
    if (line.kind === "thresholds" && levelsAreTimers) return withTimersOwn(thresholds, line);
    if (line.kind !== "timer" || line.command !== "threshold") return thresholds;
    return { ...thresholds, [line.timerSlot]: [...(thresholds[line.timerSlot] ?? []), { atMs: line.atMs, value: line.value }] };
  }, {});
}

// Who was on which timer slot: each pilot's latest seat line, in the order they were staged. A move
// is made before a start, so for the last attempt that is where they were throughout.
function seatsOf(lines) {
  const timerSlots = new Map(lines.filter((line) => line.kind === "seat").map(({ pilotId, timerSlot }) => [pilotId, timerSlot]));
  return [...timerSlots].map(([pilotId, timerSlot]) => ({ pilotId, timerSlot }));
}

// `part`, a race or a split timer's part in it as staged, on the levels its timer's `lines` last put it on.
function atLastLevels(part, lines) {
  const last = lines.findLast((line) => line.kind === "levels");
  return last ? withLevelsOnSlots(part, last.slots) : part;
}

// The race as staged, with each pilot on the channel they were last put on, which is only ever changed
// before a start, as the timers' levels are, and the custom threshold they last had, null for none. `all` are the log's lines, `lines` the start/finish timer's.
function raceOf(lines, all) {
  const asStaged = lines.find((line) => line.kind === "race").race;
  const race = {
    ...atLastLevels(asStaged, lines),
    profile: lines.findLast((line) => line.kind === "levels")?.profile ?? asStaged.profile,
    ...(asStaged.splits && { splits: asStaged.splits.map((part) => atLastLevels(part, linesOf(all, part.split))) }),
  };
  const customs = new Map([...(race.customThresholds ?? []).map((custom) => [custom.pilotId, custom]), ...lines.filter((line) => line.kind === "custom-threshold").map(({ pilotId, custom }) => [pilotId, custom])]);
  const channels = new Map(lines.filter((line) => line.kind === "channel").map(({ pilotId, frequencyMhz }) => [pilotId, frequencyMhz]));
  return { ...race, customThresholds: [...customs.values()].filter((custom) => custom !== null), lineup: race.lineup.map((entry) => ({ ...entry, frequencyMhz: channels.get(entry.pilotId) ?? entry.frequencyMhz })) };
}

// Every crossing in one timer's `lines`, with the id race control gave it.
const crossingsOf = (lines) =>
  lines
    .filter((line) => line.kind === "crossing" && !line.repeat)
    .map((line, idx) => ({ id: idx + 1, timerSlot: line.timerSlot, crossedAtMs: line.crossedAtMs, peak: line.peak }));

// Each split timer's seats, crossings, thresholds and silences in `race`, from the whole log's `lines`. A
// race staged before there were split timers has none.
const splitsOf = (lines, race) =>
  (race.splits ?? []).map(({ split, lineup, levels }) => {
    const own = linesOf(lines, split);
    const silences = createSilences();
    own.forEach(silences.line);
    return {
      split,
      seats: lineup.map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot })),
      crossings: crossingsOf(own),
      thresholds: thresholdsOf(own, levels),
      silences: silences.at(lines.at(-1).atMs),
    };
  });

// The start/finish timer's signal from `fromMs` on, or split timer `split`'s, each reading as [atMs, level on
// timer slot 1, timer slot 2, ...].
function signalOf(lines, fromMs, split) {
  return linesOf(lines, split).filter((line) => line.kind === "signal" && line.atMs >= fromMs).map((line) => [line.atMs, ...line.levels]);
}

// A race read back from its race log (docs/design/race-log.md), as race control wrote it
// (raceControl.js): what was staged, who was on which timer slot, every crossing with the id race
// control gave it, each timer slot's thresholds, and the last attempt, which is the one that
// counts: its state as the log ends, its tone (null before it), how it ended and the race
// director's changes to it; and what each split timer had of it (`splits`). `all` are the log's
// lines, in order.
function lastAttemptOf(all) {
  const lines = linesOf(all);
  if (!lines.some((line) => line.kind === "race")) throw new Error("This race log names no race");
  const states = lines.filter((line) => line.kind === "state");
  if (!states.length) throw new Error("This race log's race was never staged");
  const attempt = Math.max(...states.map((line) => line.attempt));
  const toneLine = states.find((line) => line.attempt === attempt && line.state === "racing");
  const endLine = states.find((line) => line.attempt === attempt && line.state === "ended");
  const race = raceOf(lines, all);
  return {
    race,
    seats: seatsOf(lines),
    crossings: crossingsOf(lines),
    thresholds: thresholdsOf(lines, race.levels),
    splits: splitsOf(all, race),
    attempt,
    state: states.at(-1).state,
    toneAtMs: toneLine?.toneAtMs ?? null,
    ended: endLine ? { by: endLine.endedBy, atMs: endLine.atMs } : null,
    changes: lines.filter((line) => line.kind === "change" && line.attempt === attempt),
    finalisedAtMs: lines.find((line) => line.kind === "finalised")?.atMs ?? null,
  };
}

// A race that has been flown, read back from its race log as above. Throws for one whose last
// attempt never started.
function raceFromLog(lines) {
  const read = lastAttemptOf(lines);
  if (read.toneAtMs === null) throw new Error("This race log's race never started");
  return read;
}

// How a race scored by rules it wasn't flown with ended, `{ by, atMs }`, as race control would have
// ended it: once everyone had finished, or as its window closed. With neither, its passes went on
// being recorded until Finalise.
function endedBy(rules, { score, read }) {
  const finishes = score.pilots.map((pilot) => pilot.finishedAtMs);
  if (!finishes.includes(null)) return { by: "all-finished", atMs: Math.max(...finishes) };
  return rules.timeLimitMs === null ? { by: read.ended.by, atMs: read.finalisedAtMs } : { by: "window", atMs: score.endsAtMs };
}

// A race read from its log, scored with its rules and the race director's changes, as race
// control's status gives a race that has ended. End Race ends it whatever its rules.
function statusOf(read) {
  const rules = rulesInForce(read.changes, read.race.rules);
  const endedAtMs = read.ended?.by === "end-race" ? read.ended.atMs : null;
  const score = scoreRace({
    crossings: read.crossings,
    seats: read.seats,
    rules,
    toneAtMs: read.toneAtMs,
    endedAtMs,
    decisions: decisionsOf(read.changes),
  });
  return {
    state: "ended",
    attempt: read.attempt,
    toneAtMs: read.toneAtMs,
    endedAtMs,
    ended: rules === read.race.rules || endedAtMs !== null ? read.ended : endedBy(rules, { score, read }),
    seats: read.seats,
    crossings: read.crossings,
    score,
    changes: read.changes,
    thresholds: read.thresholds,
    splits: scoreSplits(read.splits, { score, toneAtMs: read.toneAtMs, changes: read.changes }),
  };
}

module.exports = { withTimersOwn, lastAttemptOf, raceFromLog, statusOf, signalOf };
