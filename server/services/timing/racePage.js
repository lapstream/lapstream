"use strict";

const { resolvedRaceOf, stagedFrom } = require("./resolvedRace");
const { checksOf } = require("./raceChecks");
const { allSeenOf } = require("./padWatch");
const { seatsOfRace, sparesOf } = require("./seating");
const { splitGapsOf } = require("./splitGaps");

// One pilot's result as the Race control page shows it, from their entrant in the resolved race:
// place on track, laps, time to their last pass, the best lap and which lap it was (the first, if tied),
// and whether they started. Laps are the record's, so a heads-up race's lap 1 has the holeshot
// in it.
function resultOf(entrant) {
  const best = entrant.laps.filter((lap) => lap.counts).reduce((fastest, lap) => (fastest && fastest.seconds <= lap.seconds ? fastest : lap), null);
  return {
    pilotId: entrant.pilotId,
    position: entrant.position,
    scoredLaps: entrant.scoredLaps,
    totalSeconds: entrant.totalSeconds,
    bestSeconds: best?.seconds ?? null,
    bestLap: best?.number ?? null,
    didNotStart: entrant.didNotStart,
  };
}

// The race as the Race control page shows it (docs/design/race-control.md, "The Race control
// page"), live or read back from its log: race control's `status`; the race as staged (`race`,
// as race control was given it) and called (`name`), with each seat's pilot as our records name
// them now (`pilotOf`), the timer slot they are on, its background and the one they were moved
// from if they were, the spare timer slots, and the levels of the timer it ran on
// (timerSetup.levelsOf), which the lanes are drawn with; each pilot's place on
// track and figures as they stand, from the resolved race the race ingest records, not the result,
// which its slot ranks once it is finalised (finishedRaces.js); and the race's checks (raceChecks.js), with
// `seen` before the tone and, on a live race, the timer slots not answering (`quietTimerSlots`),
// and whether every pilot is seen (`allSeen`); and where a pilot has no time at a split (`splitGaps`).
// No results before the tone.
function racePageOf({ status, race, name, pilotOf, heatId, seen = null, quietTimerSlots }) {
  if (!race) return { ...status, heatId, race: null, results: [], checks: [], allSeen: null, splitGaps: [] };
  const staged = stagedFrom(race, pilotOf);
  const { slotKey, roundNumber, rulesNode, countdown, startType, rules, levels } = race;
  const seating = seatsOfRace(race, status.seats);
  const seats = staged.seats.map((seat, idx) => ({ ...seat, ...seating[idx] }));
  const results = status.toneAtMs === null ? [] : resolvedRaceOf({ staged, status, heatId }).entrants.map(resultOf);
  return {
    ...status,
    heatId,
    race: { slotKey, name, roundNumber, rulesNode, countdown, startType, rules, levels, seats, spares: sparesOf(race, status.seats) },
    results,
    checks: checksOf({ status, race, seen, quietTimerSlots }),
    allSeen: allSeenOf(seen),
    splitGaps: splitGapsOf(status, race),
  };
}

module.exports = { racePageOf };
