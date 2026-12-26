"use strict";

const path = require("path");
const { openRaceLog, readRaceLog } = require("./raceLog");
const { raceFromLog, statusOf, signalOf } = require("./raceFromLog");
const { changeLine, changeable, rulesInForce, rulesLine, undoLine } = require("./raceChanges");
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
  // The race `heatId` was, from its log, and the log's lines, without its signal's unless asked.
  // Refused for a race race control didn't run.
  function open(heatId, { signal = false } = {}) {
    const name = raceStore.raceLogOf(heatId);
    if (!name) throw Object.assign(new Error("Race control didn't run this race, so it has no race log"), { status: 404, code: "NO_RACE_LOG" });
    const file = path.join(raceLogDir(), name);
    const { lines } = readRaceLog(file, { signal });
    return { file, lines, read: raceFromLog(lines) };
  }

  // The race's result as it counts, its slot's ranking, best first: each pilot's as racePage.js
  // gives their figures, with whether they were disqualified. Null for a race in no slot, which
  // nothing ranks.
  function rankedOf(heatId) {
    const { format, results } = raceStore.getHeatResults(heatId);
    if (!format) return null;
    const seconds = (ms) => (ms === null ? null : ms / 1000);
    return results.map(({ pilotId, position, laps, totalTimeMs, bestLapMs, didNotStart, disqualified }) => ({
      pilotId: Number(pilotId),
      position,
      scoredLaps: laps,
      totalSeconds: seconds(totalTimeMs),
      bestSeconds: seconds(bestLapMs),
      didNotStart,
      disqualified,
    }));
  }

  // The race as the Race control page shows it (racePage.js), scored with every change made, and
  // named as the store names it now: a log keeps the race as it was staged, and the race may have
  // been put in another slot since. Once finalised it has its result too (`ranked`).
  const pageOf = (read, heatId) => ({
    ...racePageOf({ status: statusOf(read), race: { ...read.race, rules: rulesInForce(read.changes, read.race.rules) }, name: raceStore.nameOfRace(heatId)?.name, pilotOf: raceStore.getPilot, heatId }),
    finalised: read.finalisedAtMs !== null,
    ranked: read.finalisedAtMs !== null ? rankedOf(heatId) : null,
  });

  // The race in `heatId`, read back from its log, as the Race control page shows it.
  function get(heatId) {
    const { read } = open(heatId);
    return pageOf(read, heatId);
  }

  // The signal of the race's last attempt from shortly before its tone, as its log has it: {
  // readings: [[atMs, level on timer slot 1, ...]], splits: [{ split, readings }] }. Works while the race is being run, as the log
  // is written as it goes.
  function signal(heatId) {
    const { lines, read } = open(heatId, { signal: true });
    const fromMs = read.toneAtMs - BEFORE_TONE_MS;
    return { readings: signalOf(lines, fromMs), splits: read.splits.map(({ split }) => ({ split, readings: signalOf(lines, fromMs, split) })) };
  }

  // Records the race's result as `read` scores it. In no slot, as Finalise put it in its own: it may
  // have been moved or taken out since.
  function record(heatId, read) {
    const staged = stagedFrom({ ...read.race, slotKey: null }, raceStore.getPilot);
    raceStore.recordRaceFinish(resolvedRaceOf({ staged, status: statusOf(read), heatId }));
  }

  // Adds a change line to the race's log and records its result again. Answers the race with it.
  function write(heatId, { file, read }, made) {
    const line = { ...made, atMs: now() };
    const log = openRaceLog(file);
    log.write(line);
    log.close();
    const changed = { ...read, changes: [...read.changes, line] };
    record(heatId, changed);
    return changed;
  }

  // The race director's change (`ops`) or an undo, by `by`, to a finalised race. Its hand laps
  // fall between the tone and the end. Throws on a change that can't be made, saying why.
  function change(heatId, { ops, undo, by = null }) {
    const opened = open(heatId);
    const { read } = opened;
    if (read.finalisedAtMs === null) throw new Error("This race hasn't been finalised: change it through race control");
    const { score, ended } = statusOf(read);
    const untilMs = Math.min(score.endsAtMs ?? Infinity, ended?.atMs ?? Infinity);
    const inRace = changeable({ ...read, fromMs: read.toneAtMs, untilMs });
    const made = undo
      ? undoLine({ by, attempt: read.attempt, changes: read.changes })
      : changeLine({ ops, by, attempt: read.attempt, changes: read.changes, race: inRace });
    return pageOf(write(heatId, opened, made), heatId);
  }

  // Scoring a finalised race again by `rules`, which it isn't scored by now (scoringAgain.js):
  // `scoredBy`, the rules it is; `tryOut()`, recording what it would be without keeping it in the
  // log, for a caller that takes it back; and `keep(by)`, making it a change of the race's, from its
  // log as it is by then.
  function scoringBy(heatId, rules) {
    const { read } = open(heatId);
    const made = (by) => rulesLine({ rules, by, attempt: read.attempt });
    return {
      scoredBy: rulesInForce(read.changes, read.race.rules),
      tryOut: () => record(heatId, { ...read, changes: [...read.changes, made(null)] }),
      keep: (by) => write(heatId, open(heatId), made(by)),
    };
  }

  return { get, signal, change, scoringBy };
}

module.exports = { createFinishedRaces };
