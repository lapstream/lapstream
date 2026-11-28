// Race frames for the tests (docs/normalized-schema.md, "Sources and the race frame"), read
// through the same check the race-frame sources use, so a test sends what a timing system could.
const { readRaceFrame } = require("../services/adapters/raceFrame");

// A frame. `race` gives any of { round, heat, label, className, state, startedAtMs }; a race is
// Round 1 Heat 1, finished, unless it says otherwise.
function raceFrame(race = {}, entrants = []) {
  const { round = 1, heat = 1, state = "finished", ...rest } = race;
  return readRaceFrame({ source: { kind: "race-frame" }, race: { ref: { round, heat }, state, ...rest }, entrants });
}

// An entrant who flew `laps` (seconds each), scored on all of them, with their sum as the total.
// `rest` adds or replaces any of the frame's entrant fields.
function entrant(ref, callsign, laps = [], rest = {}) {
  return {
    ref,
    callsign,
    scoredLaps: laps.length,
    totalSeconds: laps.reduce((sum, seconds) => sum + seconds, 0),
    laps: laps.map((seconds, i) => ({ number: i + 1, seconds })),
    ...rest,
  };
}

module.exports = { raceFrame, entrant };
