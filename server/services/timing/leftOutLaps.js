"use strict";

// The passes the minimum lap left out that look like laps (docs/design/scoring-again.md): it is
// there for a drone lingering by the timer, and set too long it throws away real laps.

// A pass left out sooner than this share of the minimum lap after the one before is taken for
// lingering when the usual lap is worked out, or a double crossing on every lap would halve it.
const LINGER_SHARE = 0.5;

// The passes left out for the minimum lap, by pilot: { crossingId, atMs }, in time order.
function leftOutBy({ score, crossings }) {
  const atById = new Map(crossings.map((crossing) => [crossing.id, crossing.crossedAtMs]));
  const byPilot = new Map(score.pilots.map(({ pilotId }) => [pilotId, []]));
  for (const { id, pilotId, status } of score.crossings) {
    if (status === "too-soon") byPilot.get(pilotId).push({ crossingId: id, atMs: atById.get(id) });
  }
  for (const passes of byPilot.values()) passes.sort((a, b) => a.atMs - b.atMs);
  return byPilot;
}

// How long each lap took with the passes left out put back, for the race's usual lap: when a whole
// field laps under the minimum lap, every counted lap is two, and nothing would look wrong.
function lapTimesPutBack(status, minLapMs) {
  const leftOut = leftOutBy(status);
  return status.score.pilots.flatMap(({ pilotId, passes }) => {
    const counted = new Set(passes);
    const kept = [];
    for (const pass of [...passes, ...leftOut.get(pilotId)].sort((a, b) => a.atMs - b.atMs)) {
      if (counted.has(pass) || !kept.length || pass.atMs - kept.at(-1) >= LINGER_SHARE * minLapMs) kept.push(pass.atMs);
    }
    return kept.slice(1).map((atMs, idx) => atMs - kept[idx]);
  });
}

// The passes left out that are at least `leastMs` from the pilot's counted passes either side:
// { pilotId, crossingId, atMs, gapMs, from }, `gapMs` being the time from the pass it was left out
// for, their last or their next (`from`). It is the next one when the race director set that by
// hand, which holds the minimum lap on both sides (scoreRace.js).
function leftOutLaps(status, minLapMs, leastMs) {
  const leftOut = leftOutBy(status);
  return status.score.pilots.flatMap(({ pilotId, passes }) =>
    leftOut.get(pilotId).flatMap(({ crossingId, atMs }) => {
      const sinceLast = atMs - (passes.findLast((pass) => pass.atMs <= atMs)?.atMs ?? -Infinity);
      const untilNext = (passes.find((pass) => pass.atMs > atMs)?.atMs ?? Infinity) - atMs;
      if (Math.min(sinceLast, untilNext) < leastMs) return [];
      const from = sinceLast < minLapMs ? "last" : "next";
      return [{ pilotId, crossingId, atMs, gapMs: from === "last" ? sinceLast : untilNext, from }];
    })
  );
}

module.exports = { lapTimesPutBack, leftOutLaps };
