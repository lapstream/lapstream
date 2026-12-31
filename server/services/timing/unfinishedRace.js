"use strict";

const path = require("path");
const { readRaceLog } = require("./raceLog");
const { lastAttemptOf } = require("./raceFromLog");

// The race race control was stopped in the middle of, if it is to be picked up
// (docs/design/race-control.md, "Picking a race back up"): `{ heatId, lines, read }`, its log's
// lines and what they say (raceFromLog.lastAttemptOf), or null. It is the active event's latest
// race whose tone has sounded and which isn't finalised. Not one that was run on another timer
// than the one kept under one of `timerKeys`, whose passings and thresholds mean nothing to this one; nor one its session no
// longer runs next, as its result was typed in or another race was moved up since.
function unfinishedRace({ raceStore, raceLogDir, timerKeys }) {
  const eventId = raceStore.getActiveEvent()?.id;
  const heat = eventId ? raceStore.unfinishedControlledRun(eventId) : null;
  if (!heat) return null;
  let lines;
  let read;
  try {
    ({ lines } = readRaceLog(path.join(raceLogDir(), heat.raceLog)));
    read = lastAttemptOf(lines);
  } catch (error) {
    console.error(`The race log ${heat.raceLog} can't be read, so its race can't be picked up: ${error.message}`);
    return null;
  }
  const { race, finalisedAtMs } = read;
  if (finalisedAtMs !== null || !timerKeys.includes(race.timer)) return null;
  if (raceStore.getRaceToStage(race.sessionId)?.slotKey !== race.slotKey) return null;
  return { heatId: heat.id, lines, read };
}

module.exports = { unfinishedRace };
