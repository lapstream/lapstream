"use strict";

// How one race's pilots are ranked: the rule a finished race's results are declared by
// (raceStore/history.js), and a judged race in progress is ranked by live (judgedScoring.js).
// See docs/design/ranking-modes.md, "One ranking comparator".

// Every timed lap's time, fastest first: what `fastest_laps` scores a race on. Kept whole
// rather than cut to N, so runs can be pooled and the tie-breaks read past the Nth.
function fastestLapTimes(laps) {
  return (laps || [])
    .map((lap) => lap?.lapTimeMs)
    .filter((ms) => Number.isFinite(ms))
    .sort((a, b) => a - b);
}

// The average of the `count` fastest of `fastestMs` (fastest first), or null short of that.
function averageOfFastest(fastestMs, count) {
  if (!Array.isArray(fastestMs) || !(count > 0) || fastestMs.length < count) return null;
  return fastestMs.slice(0, count).reduce((sum, ms) => sum + ms, 0) / count;
}

// FAI's tie-break for two level `fastest_laps` scores (F9 2026 V2, F9U.6.3 b): the next fastest lap
// after the scored ones, then the one after. A pilot without that lap loses it.
function compareNextFastest(a, b, count) {
  for (let i = count; i < count + 2; i++) {
    const aMs = Number.isFinite(a?.[i]) ? a[i] : Infinity;
    const bMs = Number.isFinite(b?.[i]) ? b[i] : Infinity;
    if (aMs !== bMs) return aMs - bMs;
  }
  return 0;
}

// The figure a race ranks a pilot on: the total race time, the average of the N fastest laps,
// or the best N-consecutive window. Null when they have none yet.
function scoringFigure(format, entry) {
  if (format.rankingMode === "race_result") return entry.laps > 0 && entry.totalTimeMs > 0 ? entry.totalTimeMs : null;
  if (format.rankingMode === "fastest_laps") return entry.fastestAvgMs ?? null;
  return entry.bestConsecMs ?? null;
}

// The two-tier finishing rule a race's results are ranked by.
//
// It is from the race director and is NOT a heads-up special case: a pilot who falls
// short of the criterion -- never strung N consecutive laps together, or did not go the
// distance -- still gets ranked, below everyone who met it, ordered by laps then by total
// time. Among those who DID meet it the metric alone decides, so a pilot who flew past the
// quota does not out-rank a faster pilot who stopped on it.
//
// A pilot who did not start is below everyone who did, and a disqualified pilot below them.
//
// Entries are `{ name, didNotStart, disqualified, scoringMs, bestLapMs, fastestLapsMs,
// totalLaps, totalTimeMs, sourcePosition }`. `criterionLaps` is the lap threshold the format
// is scored on (the race distance, or the scoring window), null when nobody has flown a lap
// yet and it cannot be known.
function createResultComparator({ rankingMode, criterionLaps = null }) {
  // For the lap-scored modes this is NOT simply "flew N laps": lap numbers must be
  // contiguous for a window to exist, so a pilot with a voided lap can hold N laps and
  // still have no valid window. `scoringMs` already encodes that, so it is the honest
  // test. race_result has no such subtlety -- the distance is a lap count.
  const hasAchieved = (entry) =>
    rankingMode === "race_result"
      ? criterionLaps !== null && entry.totalLaps >= criterionLaps
      : Number.isFinite(entry.scoringMs);

  const compare = (a, b) => {
    if (Boolean(a.disqualified) !== Boolean(b.disqualified)) return a.disqualified ? 1 : -1;
    if (Boolean(a.didNotStart) !== Boolean(b.didNotStart)) return a.didNotStart ? 1 : -1;
    const aDone = hasAchieved(a);
    const bDone = hasAchieved(b);
    if (aDone !== bDone) return aDone ? -1 : 1;

    if (aDone) {
      const aScore = Number.isFinite(a.scoringMs) ? a.scoringMs : Infinity;
      const bScore = Number.isFinite(b.scoringMs) ? b.scoringMs : Infinity;
      if (aScore !== bScore) return aScore - bScore;
      if (rankingMode === "fastest_laps") {
        const next = compareNextFastest(a.fastestLapsMs, b.fastestLapsMs, criterionLaps);
        if (next) return next;
      } else if (
        Number.isFinite(a.bestLapMs) &&
        Number.isFinite(b.bestLapMs) &&
        a.bestLapMs !== b.bestLapMs
      ) {
        return a.bestLapMs - b.bestLapMs;
      }
    } else {
      // Most laps first, then least time for them. A 0-lap pilot has `totalTimeMs` of 0,
      // which would win a time comparison outright -- the laps test runs first precisely
      // so that never comes up.
      if (a.totalLaps !== b.totalLaps) return b.totalLaps - a.totalLaps;
      if (a.totalTimeMs !== b.totalTimeMs) return a.totalTimeMs - b.totalTimeMs;
    }
    // Level on everything we store -- typically two pilots with no laps. The timing system
    // placed them on what it saw and we don't (who crossed the start line), and its order is
    // the published one, so it decides. Name only when no source stated a position.
    const aPos = Number.isFinite(a.sourcePosition) ? a.sourcePosition : Infinity;
    const bPos = Number.isFinite(b.sourcePosition) ? b.sourcePosition : Infinity;
    if (aPos !== bPos) return aPos - bPos;
    return String(a.name).localeCompare(String(b.name));
  };

  return { hasAchieved, compare };
}

// Ranks a race's entries in place by its `format` and returns them in finishing order, each
// given `scoringMs` (scoringFigure), `totalLaps` and `position`. Entries carry `laps`,
// `totalTimeMs`, `bestConsecMs`, `fastestAvgMs`, `fastestLapsMs`, `bestLapMs`, `didNotStart`,
// `disqualified`, `sourcePosition` and `name`.
function rankRace(entries, format) {
  const leaderLaps = entries.reduce((max, entry) => Math.max(max, entry.laps), 0);
  const criterionLaps =
    format.rankingMode === "race_result"
      ? format.raceDistance ?? (leaderLaps || null)
      : format.scoringLaps;
  const { compare } = createResultComparator({ rankingMode: format.rankingMode, criterionLaps });
  entries.forEach((entry) => {
    entry.scoringMs = scoringFigure(format, entry);
    entry.totalLaps = entry.laps;
  });
  entries.sort(compare).forEach((entry, idx) => {
    entry.position = idx + 1;
  });
  return entries;
}

module.exports = { rankRace, scoringFigure, fastestLapTimes, averageOfFastest, compareNextFastest };
