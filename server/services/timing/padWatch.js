"use strict";

// Whether each pilot is seen on their channel before the start (docs/design/race-control.md,
// "The checks"): their timer slot's signal standing clear of its background, the level it sits at
// with nothing on, from the timer's setup: the virtual LapRF's own, a LapRF's
// measured on the Timing page. An event opts in, as a LapRF barely sees outdoor pads.

// The signal is judged over the last 20 readings, a second's from most timers and two seconds' from
// RotorHazard's receivers, by its median, so noise and a pass flying by don't flicker the answer.
const WINDOW = 20;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// A watch over the signal (`signal(levels)`, every timer slot's, timer slot 1 first).
// `seen(lineup)` gives each of the line-up's timer slots ({ timerSlot, background }) true or
// false, or null when its background isn't known or it has had no signal yet: seen is `seenAbove`
// over its background, from the timer's shape (timerSetup.js). `clear()` forgets the signal, as a
// new race's channels make it old.
function createPadWatch({ seenAbove }) {
  let recent = [];

  return {
    signal(levels) {
      recent.push(levels);
      if (recent.length > WINDOW) recent.shift();
    },
    clear() {
      recent = [];
    },
    seen(lineup) {
      return new Map(
        lineup.map(({ timerSlot, background }) => {
          if (background === null || !recent.length) return [timerSlot, null];
          return [timerSlot, median(recent.map((levels) => levels[timerSlot - 1])) >= background + seenAbove];
        })
      );
    },
  };
}

// Whether every pilot is seen, from `seen` (by timer slot, as `seen()` gives it): true, false, or
// null when any can't be told, or with no `seen` at all (the race past its start).
function allSeenOf(seen) {
  if (!seen || [...seen.values()].includes(null)) return null;
  return [...seen.values()].every(Boolean);
}

module.exports = { createPadWatch, allSeenOf };
