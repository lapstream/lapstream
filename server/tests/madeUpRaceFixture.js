// What the tests that fly made-up races share: the times and rules the race situations are
// written in (docs/design/race-situations.md), the four troubles the race timeline mock-up's club
// race had, and the answer's passes.

// The start tone, and a time from it as the situations give them: at(2, 24) is 2:24.
const TONE = Date.parse("2026-11-16T10:00:00Z");
const at = (minutes, seconds) => TONE + (minutes * 60 + seconds) * 1000;

// Qualifying is 2 minutes from the tone and 30 seconds to finish the lap in progress; a final
// is 3 laps, with the same time limit and window.
const QUALIFYING = { laps: null, timeLimitMs: 120000, windowMs: 30000, minLapMs: 5000 };
const FINAL = { laps: 3, timeLimitMs: 120000, windowMs: 30000, minLapMs: 5000 };

// One of each trouble, for pilots 1 to 4 on timer slots 1, 4, 6 and 8: pilot 1's lap 2 bleeds onto
// timer slot 6, pilot 2 goes over the top on lap 3, pilot 3's transmitter dies on lap 4, and pilot
// 4 crosses twice on lap 1.
const TROUBLES = [
  { kind: "bleed", pilotId: 1, onto: 6, lap: 2 },
  { kind: "over-the-top", pilotId: 2, lap: 3 },
  { kind: "dies", pilotId: 3, lap: 4 },
  { kind: "double", pilotId: 4, lap: 1 },
];

// From a made-up race's answer: when pilot `pilotId` passed the line in `flight` (1 unless given).
const truthPasses = (truth, pilotId, flight = 1) =>
  truth.passes.filter((p) => p.pilotId === pilotId && p.flight === flight).map((p) => p.atMs);

module.exports = { TONE, at, QUALIFYING, FINAL, TROUBLES, truthPasses };
