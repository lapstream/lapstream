"use strict";

const { bestConsecutiveWindow, lapNumberOf } = require("./raceDeltas");
const { rankRace, fastestLapTimes, averageOfFastest } = require("./raceRanking");

// Judged mode (docs/design/judging-penalties.md): a judged race's penalties applied on top of
// its timing figures, for the race's results, the event's standings and the race in progress
// alike, so a penalty moves every figure the same way. No lap is ever changed: the timing
// figures stay as the feed sent them and are published beside the judged ones.
//
//   laps     N off the lap count.
//   seconds  N on the figure the race is ranked on, at the finish (pending until then): the
//            total time, and in a lap-scored race the window or N-fastest average it ranks on
//            as well (penaltyOn).
//   lap      The lap it names doesn't count: one off the count, and out of the best lap and
//            the window, which can't span the hole it leaves.
//   dq       Scores nothing and is listed last.

// A `lap` penalty's lap among `laps`: the one with its time, nearest its number when two
// share it, so it still finds its lap if the feed renumbers. A lap with no time (credited)
// can only be found by its number. Null when none matches: the feed has changed that lap.
function struckLapOf(laps, penalty) {
  const byTime = Number.isFinite(penalty.lapTimeMs);
  const matches = laps.filter((lap) =>
    byTime
      ? Number.isFinite(lap.lapTimeMs) && Math.round(lap.lapTimeMs) === penalty.lapTimeMs
      : !Number.isFinite(lap.lapTimeMs) && lapNumberOf(lap) === penalty.lapNumber
  );
  const distance = (lap) => Math.abs((lapNumberOf(lap) ?? 0) - penalty.lapNumber);
  return matches.sort((a, b) => distance(a) - distance(b))[0] || null;
}

// Applies one penalty to `tally`, and returns it as the adjustment list publishes it.
// `status` is applied, pending (seconds before the finish) or lap-not-found.
function applyPenalty(penalty, laps, tally, finished) {
  const entry = {
    penaltyId: penalty.id,
    name: penalty.name,
    kind: penalty.kind,
    amount: penalty.amount ?? null,
    lapNumber: null,
    status: "applied",
  };
  if (penalty.kind === "laps") tally.lapsTaken += penalty.amount;
  if (penalty.kind === "dq") tally.disqualified = true;
  if (penalty.kind === "seconds" && finished) tally.secondsAdded += penalty.amount;
  if (penalty.kind === "seconds" && !finished) {
    tally.secondsPending += penalty.amount;
    entry.status = "pending";
  }
  if (penalty.kind === "lap") {
    const lap = struckLapOf(laps.filter((l) => !tally.struck.has(l)), penalty);
    if (lap) tally.struck.add(lap);
    else entry.status = "lap-not-found";
    entry.lapNumber = lap ? lapNumberOf(lap) : penalty.lapNumber;
  }
  return entry;
}

// One pilot's penalties in a judged race, against their laps as flown, or null when none
// stands (withdrawn ones are skipped). Seconds wait for `finished`.
//   struck        the lap objects that don't count
//   lapsTaken     off the count by `laps` penalties
//   lapsOff       off the count in all: `laps` penalties and struck laps
//   addedMs       on the ranked figure
//   disqualified
//   summary       the published adjustments, less the timing figures (see `published`)
function adjustPilot(laps, penalties, { finished = false } = {}) {
  const standing = (penalties || []).filter((penalty) => !penalty.withdrawnAt);
  if (!standing.length) return null;
  const tally = { struck: new Set(), lapsTaken: 0, secondsAdded: 0, secondsPending: 0, disqualified: false };
  const list = standing.map((penalty) => applyPenalty(penalty, laps || [], tally, finished));
  const lapsOff = tally.lapsTaken + tally.struck.size;
  return {
    struck: tally.struck,
    lapsTaken: tally.lapsTaken,
    lapsOff,
    addedMs: tally.secondsAdded * 1000,
    disqualified: tally.disqualified,
    summary: {
      lapsOff,
      secondsAdded: tally.secondsAdded,
      secondsPending: tally.secondsPending,
      disqualified: tally.disqualified,
      list,
    },
  };
}

// The adjustments as the feed and the results publish them: the timing system's own figures,
// what came off or went on, and each penalty. Null for a pilot with none.
function published(adjustment, timing) {
  return adjustment ? { timing, ...adjustment.summary } : null;
}

// The laps that count: all but the struck ones, none for a disqualified pilot.
function countedLaps(laps, adjustment) {
  if (!adjustment) return laps;
  return adjustment.disqualified ? [] : laps.filter((lap) => !adjustment.struck.has(lap));
}

// The lap count after adjustments, never below none.
function countedLapCount(count, adjustment) {
  if (!adjustment) return count;
  return adjustment.disqualified ? 0 : Math.max(0, count - adjustment.lapsOff);
}

// A pilot's crossings with the laps that don't count taken out, so a gap compares two pilots
// at the same judged lap: each struck lap's, and for a `laps` penalty the first laps' after
// them. The times stay as flown. Only the gaps read these; the track graphics keep the real
// crossings.
function judgedCrossings(crossings, laps, adjustment) {
  if (!adjustment || !crossings) return crossings;
  const timedNumbers = laps.filter((lap) => Number.isFinite(lap.lapTimeMs)).map(lapNumberOf);
  const removed = new Set(adjustment.disqualified ? timedNumbers : [...adjustment.struck].map(lapNumberOf));
  timedNumbers
    .filter((n) => !removed.has(n))
    .slice(0, adjustment.lapsTaken)
    .forEach((n) => removed.add(n));
  const kept = (_, i) => !removed.has(crossings.lapOf[i]);
  return {
    ...crossings,
    times: crossings.times.filter(kept),
    lapOf: crossings.lapOf.filter(kept),
    sectorOf: crossings.sectorOf.filter(kept),
    lapLineMs: crossings.lapLineMs.filter((_, i) => !removed.has(timedNumbers[i])),
  };
}

// The seconds a judged race's penalties put on a lap-scored figure (`mode` names it): all of
// them on the figure the race ranks on, none on the other, which stays as flown.
function penaltyOn(format, mode, addedMs) {
  return format.rankingMode === mode ? addedMs : 0;
}

// A race's `fastest_laps` figures from the timed laps that count: the average of the N fastest,
// with the seconds when the race ranks on it, and every lap time fastest first.
function fastestScore(timed, format, addedMs = 0) {
  const fastestLapsMs = fastestLapTimes(timed);
  const average = averageOfFastest(fastestLapsMs, format.scoringLaps);
  return { fastestAvgMs: average === null ? null : average + penaltyOn(format, "fastest_laps", addedMs), fastestLapsMs };
}

// One pilot of a judged race in progress: their judged totals, the laps that count, their
// crossings for the gaps, and their entry in the live ranking.
function judgeLivePilot(pilotId, { totals, laps, crossings, penalties, format, finished }) {
  const adjustment = adjustPilot(laps, penalties, { finished });
  const counted = countedLaps(laps, adjustment);
  const timed = counted.filter((lap) => Number.isFinite(lap.lapTimeMs));
  const disqualified = Boolean(adjustment?.disqualified);
  const addedMs = adjustment?.addedMs ?? 0;
  const scoreAddedMs = format.rankingMode === "race_result" ? 0 : addedMs;
  const totalTimeMs = !disqualified && Number.isFinite(totals.totalTimeMs) ? totals.totalTimeMs + addedMs : null;
  // The feed's own best lap unless a lap was struck: its aggregate and its laps can disagree.
  const bestLapMs = adjustment
    ? timed.reduce((best, lap) => (best === null || lap.lapTimeMs < best ? lap.lapTimeMs : best), null)
    : totals.bestLapMs ?? null;
  const window = bestConsecutiveWindow(timed, format.scoringLaps);
  const laps_ = countedLapCount(totals.laps ?? 0, adjustment);
  return {
    adjustment,
    scoreAddedMs,
    totals: {
      ...totals,
      laps: laps_,
      totalTimeMs,
      bestLapMs,
    },
    counted,
    crossings: judgedCrossings(crossings, laps, adjustment),
    entry: {
      pilotId,
      name: pilotId,
      laps: laps_,
      totalTimeMs,
      bestConsecMs: Number.isFinite(window?.totalMs) ? window.totalMs + penaltyOn(format, "consecutive", addedMs) : null,
      ...fastestScore(timed, format, addedMs),
      bestLapMs,
      didNotStart: false,
      disqualified,
      sourcePosition: Number.isFinite(totals.position) ? totals.position : null,
    },
  };
}

// Judged mode on the race in progress, for every source. `penalties` is the race's, null when
// it isn't judged, and then everything comes back as given. Otherwise each pilot's penalties
// are applied to the feed's figures, and the field is ranked on the judged ones by the rule
// the result will be declared by (raceRanking.js), with the feed's position breaking ties.
// Ranked so with no penalty too, so a penalty never switches the rule mid-race.
//   totalsByPilot          judged laps, total time, best lap and position
//   lapsByPilot            the laps that count, for the bests and windows
//   crossingsByPilot       for the gaps (judgedCrossings)
//   scorePenaltyMsByPilot  seconds on the figure a lap-scored race ranks on (the window, or
//                          the N-fastest average), at the finish
//   placeByPilot           judged positions, for the race positions; null when not judged
//   adjustmentsByPilot     `derived.adjustmentsByPilot`
//   struck                 "pilotId:lapNumber" of each lap that doesn't count, for the tones
function judgeLiveRace({ totalsByPilot, lapsByPilot, crossingsByPilot, penalties, format, finished }) {
  if (!penalties) {
    return { totalsByPilot, lapsByPilot, crossingsByPilot, scorePenaltyMsByPilot: {}, placeByPilot: null, adjustmentsByPilot: {}, struck: new Set() };
  }
  const judged = { totalsByPilot: {}, lapsByPilot: {}, crossingsByPilot: {}, scorePenaltyMsByPilot: {}, placeByPilot: {}, adjustmentsByPilot: {}, struck: new Set() };
  const pilots = Object.keys(totalsByPilot).map((pilotId) => {
    const laps = lapsByPilot[pilotId] || [];
    const totals = totalsByPilot[pilotId] || {};
    const own = penalties.filter((penalty) => String(penalty.pilotId) === pilotId);
    const pilot = judgeLivePilot(pilotId, { totals, laps, crossings: crossingsByPilot[pilotId], penalties: own, format, finished });
    judged.totalsByPilot[pilotId] = pilot.totals;
    judged.lapsByPilot[pilotId] = pilot.counted;
    judged.crossingsByPilot[pilotId] = pilot.crossings;
    if (pilot.scoreAddedMs) judged.scorePenaltyMsByPilot[pilotId] = pilot.scoreAddedMs;
    if (pilot.adjustment) {
      judged.adjustmentsByPilot[pilotId] = published(pilot.adjustment, {
        laps: totals.laps ?? 0,
        totalTimeMs: totals.totalTimeMs ?? null,
        bestLapMs: totals.bestLapMs ?? null,
      });
      pilot.adjustment.struck.forEach((lap) => judged.struck.add(`${pilotId}:${lapNumberOf(lap)}`));
    }
    return pilot.entry;
  });
  rankRace(pilots, format).forEach((entry) => {
    judged.totalsByPilot[entry.pilotId].position = entry.position;
    judged.placeByPilot[entry.pilotId] = entry.position;
  });
  return judged;
}

module.exports = { adjustPilot, published, countedLaps, countedLapCount, judgeLiveRace, penaltyOn, fastestScore };
