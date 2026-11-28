"use strict";

const { averageOfFastest, compareNextFastest } = require("../raceRanking");

// Whether one run met the race's criterion: a scoring window for `consecutive`, the race
// distance for `race_result` (any finish when the distance is open).
function achievedRun(rules, entry) {
  if (rules.rankingMode === "race_result") {
    if (Number.isFinite(rules.raceDistance)) return entry.laps >= rules.raceDistance;
    return entry.laps > 0 && Number.isFinite(entry.totalTimeMs);
  }
  return Number.isFinite(entry.bestConsecMs);
}

// The figure a run is ranked on: the scoring window, or the total race time.
function runMetric(rules, entry) {
  return rules.rankingMode === "race_result" ? entry.totalTimeMs : entry.bestConsecMs;
}

// A `fastest_laps` group's best: each pilot's laps from every run pooled, scored on the
// average of the `rules.scoringLaps` fastest, with every judged race's seconds on it. FAI's
// laps "in all the qualifying rounds" (F9 2026 V2, F9U.6.3 b): no run's set of laps beats the pool's.
function scorePooled(rules, stats) {
  stats.forEach((s) => {
    s.pool.sort((a, b) => a - b);
    const average = averageOfFastest(s.pool, rules.scoringLaps);
    if (average === null) return;
    s.achieved = true;
    s.best = average + s.addedMs;
  });
}

// Ranks a group's pilots from its runs, oldest first.
//   points    points per finishing position, summed; a pilot who did not start scores none
//             (decided 30 Sep 2026), nor does one a judged race disqualified. Ties go to
//             laps, capped at the race distance per run so a lap flown after the tone
//             cannot win one, then total time.
//   best      each pilot's best run; for `fastest_laps`, their N fastest laps from all runs
//             (scorePooled), ties going to the next fastest two. Pilots who never met the
//             criterion rank below, by laps then best lap.
//   position  the latest run's finishing order, for single-race groups.
//   wins      a final run until someone has won `rules.wins` races: FAI's successive finals
//             and MultiGP's Chase the Ace. The first to that many wins is first; the rest
//             rank on the lowest sum of finishing positions, then on the latest race. With
//             `winNeedsDistance` a win only counts if the winner finished the race (MultiGP's
//             "Ace": winning AND completing the last lap), and a race nobody finished scores
//             nothing, positions included (MultiGP 7.9.2). That is normal racing, not a
//             restart: a restarted race replaces the aborted one before it reaches here.
//             `ironman` is the pilot MultiGP's Ironman clause is live for (evaluate.js): they
//             have won it if they win the first race, and it is off for good otherwise --
//             including when nobody finished that race, which 7.9.2 says disengages it.
// Pilots seated but not yet flown rank last in seat order, so a provisional ranking still
// lists the whole line-up. A wins-ranked pilot carries `won` once they have won the final.
function rankRuns(rules, seated, runs, ironman = null) {
  const stat = new Map();
  const get = (pilotId) => {
    const id = String(pilotId);
    if (!stat.has(id)) {
      stat.set(id, {
        p: id,
        group: rules.id,
        kind: rules.combine,
        runs: 0,
        pts: 0,
        laps: 0,
        time: 0,
        best: null,
        bestLap: null,
        pool: [],
        addedMs: 0,
        achieved: false,
        positions: [],
        pos: null,
        wins: 0,
        positionSum: 0,
      });
    }
    return stat.get(id);
  };
  seated.forEach(get);
  const seatIndex = (id) => {
    const i = seated.indexOf(id);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  const cap = Number.isFinite(rules.raceDistance) ? rules.raceDistance : Infinity;

  if (rules.combine === "position") {
    const latest = runs[runs.length - 1];
    if (!latest) return seated.map(get);
    const ranked = [...latest.entries].sort((a, b) => a.position - b.position).map((entry) => {
      const s = get(entry.pilotId);
      Object.assign(s, { runs: 1, pos: entry.position, laps: entry.laps, time: entry.totalTimeMs || 0, bestLap: entry.bestLapMs ?? null });
      return s;
    });
    const unflown = seated.filter((id) => !ranked.some((s) => s.p === id)).map(get);
    return ranked.concat(unflown);
  }

  const pooled = rules.combine === "best" && rules.rankingMode === "fastest_laps";
  const scoresNothing = (run) => rules.combine === "wins" && rules.winNeedsDistance && !run.entries.some((e) => (e.laps || 0) >= cap);
  runs.filter((run) => !scoresNothing(run)).forEach((run) => {
    run.entries.forEach((entry) => {
      const s = get(entry.pilotId);
      s.runs++;
      s.positions.push(entry.position);
      if (Number.isFinite(entry.bestLapMs) && (s.bestLap === null || entry.bestLapMs < s.bestLap)) s.bestLap = entry.bestLapMs;
      if (rules.combine === "wins") {
        s.positionSum += entry.position;
        s.pos = entry.position;
        s.laps += entry.laps || 0;
        if (entry.position === 1 && (!rules.winNeedsDistance || (entry.laps || 0) >= cap)) s.wins++;
      } else if (rules.combine === "points") {
        if (!entry.didNotStart && !entry.disqualified) s.pts += (rules.points || [])[entry.position - 1] || 0;
        s.laps += Math.min(entry.laps || 0, cap);
        s.time += Number.isFinite(entry.totalTimeMs) ? entry.totalTimeMs : 0;
      } else {
        s.laps += entry.laps || 0;
        s.time += Number.isFinite(entry.totalTimeMs) ? entry.totalTimeMs : 0;
        if (pooled) {
          s.pool.push(...(entry.fastestLapsMs || []));
          s.addedMs += entry.addedMs || 0;
        } else if (achievedRun(rules, entry)) {
          const metric = runMetric(rules, entry);
          s.achieved = true;
          if (s.best === null || metric < s.best) s.best = metric;
        }
      }
    });
  });

  const all = [...stat.values()];
  const byIdentity = (a, b) => (a.runs === 0) - (b.runs === 0) || seatIndex(a.p) - seatIndex(b.p) || a.p.localeCompare(b.p);
  if (rules.combine === "wins") {
    const opener = runs[0];
    const ironmanWon = ironman !== null && Boolean(opener) && !scoresNothing(opener) && opener.entries.some((e) => String(e.pilotId) === ironman && e.position === 1);
    all.forEach((s) => {
      s.ironman = ironmanWon && s.p === ironman;
      s.won = s.ironman || s.wins >= (rules.wins || 2);
    });
    return all.sort((a, b) => b.won - a.won || (a.runs === 0) - (b.runs === 0) || a.positionSum - b.positionSum || (a.pos ?? 0) - (b.pos ?? 0) || byIdentity(a, b));
  }
  if (rules.combine === "points") {
    return all.sort((a, b) => b.pts - a.pts || b.laps - a.laps || a.time - b.time || byIdentity(a, b));
  }
  if (pooled) scorePooled(rules, all);
  const lapOf = (s) => (s.bestLap === null ? Infinity : s.bestLap);
  return all.sort(
    (a, b) =>
      b.achieved - a.achieved ||
      (a.achieved ? a.best - b.best : 0) ||
      (pooled && a.achieved ? compareNextFastest(a.pool, b.pool, rules.scoringLaps) : 0) ||
      b.laps - a.laps ||
      lapOf(a) - lapOf(b) ||
      byIdentity(a, b)
  );
}

module.exports = { rankRuns };
