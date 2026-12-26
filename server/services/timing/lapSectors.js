"use strict";

// A lap's sectors, from the split timers' crossings (docs/design/split-timing.md): with n split timers a
// lap has n + 1, each ending at a split and the last at the start/finish line.

// A crossing not yet on our clock is no use here.
const sinceTone = (crossings, toneAtMs) => crossings.filter((crossing) => crossing.crossedAtMs >= toneAtMs);

// One pilot's crossings of each split timer since the tone, in ms and in time order, in course order.
function crossingsAtSplits(splits, pilotId, toneAtMs) {
  return splits.map(({ seats, crossings }) => {
    const timerSlot = seats.find((seat) => seat.pilotId === pilotId)?.timerSlot;
    return sinceTone(crossings, toneAtMs)
      .filter((crossing) => crossing.timerSlot === timerSlot)
      .map((crossing) => crossing.crossedAtMs)
      .sort((a, b) => a - b);
  });
}

// The same for the pilot's sectors: empty until a split timer has timed somebody since the tone, so a
// race whose split timers are all off has no sectors rather than empty ones.
function splitTimesOf(splits, pilotId, toneAtMs) {
  if (!splits.some(({ crossings }) => sinceTone(crossings, toneAtMs).length)) return [];
  return crossingsAtSplits(splits, pilotId, toneAtMs);
}

// When a lap flown from the line at `fromMs` and back over it at `endMs` (null while in progress) passed
// each split, null for one missed: the first crossing of its timer after the split before.
function splitsInLap({ fromMs, endMs, splitTimes }) {
  let last = fromMs;
  return splitTimes.map((times) => {
    const at = times.find((ms) => ms > last && (endMs === null || ms < endMs)) ?? null;
    if (at !== null) last = at;
    return at;
  });
}

// The sectors of a lap timed from `startMs`, flown from the line at `fromMs` (later than `startMs` only
// on lap 1 of a heads-up race, which is timed from the tone) and back over it at `endMs`, null for the lap
// in progress, which has those up to its last split so far. A split missed leaves the sectors either side of it with no time: a gap, never a
// guess. `intoLapSeconds` is how far into the lap each ended, which stays known after a missed one.
function sectorsOf({ startMs, fromMs, endMs, splitTimes }) {
  const ends = splitsInLap({ fromMs, endMs, splitTimes });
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

module.exports = { crossingsAtSplits, splitTimesOf, splitsInLap, sectorsOf };
