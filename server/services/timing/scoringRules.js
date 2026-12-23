"use strict";

// The four rules race control scores a race by (scoreRace.js): the laps, the time limit, the time
// to finish a lap and the minimum lap. A race keeps those it was staged with in its log, until it
// is scored again with its group's rules as they are now (scoringAgain.js).

// A group's, from its race rules (resolveRaceRules) and its race distance, which formatFrom has
// made a whole number or null.
const rulesOf = (raceRules, raceDistance) => ({
  laps: raceDistance,
  timeLimitMs: raceRules.timeLimitSeconds === null ? null : raceRules.timeLimitSeconds * 1000,
  windowMs: raceRules.windowSeconds * 1000,
  minLapMs: raceRules.minLapSeconds * 1000,
});

// Whether two sets score every race alike. The time to finish a lap counts for nothing without a
// time limit.
const sameRules = (a, b) => a.laps === b.laps && a.timeLimitMs === b.timeLimitMs && a.minLapMs === b.minLapMs && (a.timeLimitMs === null || a.windowMs === b.windowMs);

module.exports = { rulesOf, sameRules };
