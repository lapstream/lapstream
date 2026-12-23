"use strict";

const path = require("path");
const { openRaceLog, readRaceLog } = require("./raceLog");
const { raceFromLog, statusOf, signalOf } = require("./raceFromLog");
const { changeLine, undoLine } = require("./raceChanges");
const { resolvedRaceOf, stagedFrom } = require("./resolvedRace");
const { racePageOf } = require("./racePage");

// How much signal before the tone the Race control page is given: the mock-up's 15 seconds on the
// pads, enough to see each transmitter there and the start.
const BEFORE_TONE_MS = 15000;

// Races race control ran, read back from their race logs, and changed after the race
// (docs/design/race-control.md): a change is added to the log, the race is scored again from it,
// and its result recorded again. A result typed in on the race's slot still overrides it. Race
// control need not be running. Logs are in the folder `raceLogDir()` names.
function createFinishedRaces({ raceStore, raceLogDir, now = () => Date.now() }) {
  // The race `heatId` was, from its log, and the log's lines. Refused for a race race control
  // didn't run.
  function open(heatId) {
    const name = raceStore.raceLogOf(heatId);
    if (!name) throw Object.assign(new Error("Race control didn't run this race, so it has no race log"), { status: 404, code: "NO_RACE_LOG" });
    const file = path.join(raceLogDir(), name);
    const { lines } = readRaceLog(file);
    return { file, lines, read: raceFromLog(lines) };
  }

  // The race as the Race control page shows it (racePage.js), scored with every change made, and
  // named as the store names it now: a log keeps the race as it was staged, and the race may have
  // been put in another slot since.
  const pageOf = (read, heatId, changes = read.changes) => ({
    ...racePageOf({ status: statusOf({ ...read, changes }), race: read.race, name: raceStore.nameOfRace(heatId)?.name, pilotOf: raceStore.getPilot, heatId }),
    finalised: read.finalised,
  });

  // The race in `heatId`, read back from its log, as the Race control page shows it.
  function get(heatId) {
    const { read } = open(heatId);
    return pageOf(read, heatId);
  }

  // The signal of the race's last attempt from shortly before its tone, as its log has it: {
  // readings: [[atMs, level on timer slot 1, ...]] }. Works while the race is being run, as the log
  // is written as it goes.
  function signal(heatId) {
    const { lines, read } = open(heatId);
    return { readings: signalOf(lines, read.toneAtMs - BEFORE_TONE_MS) };
  }

  // The race director's change (`ops`) or an undo, by `by`, to a finalised race. Its hand laps
  // fall between the tone and the end. Throws on a change that can't be made, saying why.
  function change(heatId, { ops, undo, by = null }) {
    const { file, read } = open(heatId);
    if (!read.finalised) throw new Error("This race hasn't been finalised: change it through race control");
    const untilMs = Math.min(statusOf(read).score.endsAtMs ?? Infinity, read.ended?.atMs ?? Infinity);
    const inRace = { crossingIds: new Set(read.crossings.map((c) => c.id)), pilotIds: new Set(read.seats.map((s) => s.pilotId)), fromMs: read.toneAtMs, untilMs };
    const made = undo
      ? undoLine({ by, attempt: read.attempt, changes: read.changes })
      : changeLine({ ops, by, attempt: read.attempt, changes: read.changes, race: inRace });
    const line = { ...made, atMs: now() };
    const log = openRaceLog(file);
    log.write(line);
    log.close();
    const changes = [...read.changes, line];
    const status = statusOf({ ...read, changes });
    // In no slot, as Finalise put it in its own: it may have been moved or taken out since.
    const staged = stagedFrom({ ...read.race, slotKey: null }, raceStore.getPilot);
    raceStore.recordRaceFinish(resolvedRaceOf({ staged, status, heatId }));
    return pageOf(read, heatId, changes);
  }

  return { get, signal, change };
}

module.exports = { createFinishedRaces };
