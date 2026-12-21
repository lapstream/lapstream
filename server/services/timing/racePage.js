"use strict";

const { resolvedRaceOf, stagedFrom } = require("./resolvedRace");
const { checksOf } = require("./raceChecks");
const { allSeenOf } = require("./padWatch");
const { seatsOfRace, sparesNow } = require("./seating");

// One pilot's result as the Race control page shows it, from their entrant in the resolved race:
// place, laps, time to their last pass, the best lap and which lap it was (the first, if tied),
// and whether they started. Laps are the record's, so a heads-up race's lap 1 has the holeshot
// in it.
function resultOf(entrant) {
  const best = entrant.laps.reduce((fastest, lap) => (fastest && fastest.seconds <= lap.seconds ? fastest : lap), null);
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
// them now (`pilotOf`), the timer slot they are on and its background, and each stretch of the
// race they were on one timer slot, the spares still free for a swap, and the levels of the timer
// it ran on (timerSetup.levelsOf), which the lanes are drawn with; each pilot's result as it
// stands, from the resolved race the race ingest records, so the page and the record agree; and
// the race's checks (raceChecks.js), with `seen` before the tone and whether every pilot is
// (`allSeen`). No results before the tone.
function racePageOf({ status, race, name, pilotOf, heatId, seen = null }) {
  if (!race) return { ...status, heatId, race: null, results: [], checks: [], allSeen: null };
  const staged = stagedFrom(race, pilotOf);
  const { slotKey, roundNumber, rulesNode, countdown, startType, rules, levels } = race;
  // Each seat on the timer slot it is on now, with every stretch on one timer slot (seating.js): a
  // swap is made at the moment it is made, so the last is now's, live or read back.
  const seating = seatsOfRace(race, status.changes, Infinity);
  const seats = staged.seats.map((seat, idx) => ({ ...seat, timerSlot: seating[idx].timerSlot, background: seating[idx].background, stints: seating[idx].stints }));
  const results = status.toneAtMs === null ? [] : resolvedRaceOf({ staged, status, heatId }).entrants.map(resultOf);
  return {
    ...status,
    heatId,
    race: { slotKey, name, roundNumber, rulesNode, countdown, startType, rules, levels, seats, spares: sparesNow(race, status.changes, Infinity) },
    results,
    checks: checksOf({ status, race, seen }),
    allSeen: allSeenOf(seen),
  };
}

module.exports = { racePageOf };
