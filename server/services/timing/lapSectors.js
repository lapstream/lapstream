"use strict";

// A lap's sectors, from the split timers' crossings that count (scoreSplits.js; docs/design/
// split-timing.md): with n split timers a lap has n + 1, each ending at a split and the last at the
// start/finish line.

// When `pilotId`'s `lap` passed each of `splits`, in course order, null for one missed.
const splitsInLap = (splits, pilotId, lap) =>
  splits.map(({ score }) => score?.pilots.find((pilot) => pilot.pilotId === pilotId)?.passes.find((pass) => pass.lap === lap)?.atMs ?? null);

// The race's split timers for its sectors: none until one has timed somebody in a lap, so a race whose
// split timers are all off has no sectors rather than empty ones.
const splitsTiming = (splits) => (splits.some(({ score }) => score?.pilots.some(({ passes }) => passes.length)) ? splits : []);

// The sectors of a lap timed from `startMs`, past the splits at `passedAtMs` (splitsInLap) and back over
// the line at `endMs`, null for the lap in progress, which has those up to its last split so far. A split
// missed leaves the sectors either side of it with no time: a gap, never a
// guess. `intoLapSeconds` is how far into the lap each ended, which stays known after a missed one.
function sectorsOf({ startMs, endMs, passedAtMs }) {
  const ends = passedAtMs;
  const reached = endMs === null ? ends.slice(0, ends.findLastIndex((at) => at !== null) + 1) : ends.length ? [...ends, endMs] : [];
  const intoMs = reached.map((at) => (at === null ? null : Math.round(at - startMs)));
  return intoMs.map((into, idx) => {
    const beganMs = idx === 0 ? 0 : intoMs[idx - 1];
    return {
      number: idx + 1,
      seconds: into === null || beganMs === null ? null : (into - beganMs) / 1000,
      intoLapSeconds: into === null ? null : into / 1000,
    };
  });
}

module.exports = { splitsInLap, splitsTiming, sectorsOf };
