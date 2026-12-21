"use strict";

// Whether each pilot is seen on their channel before the start (docs/design/race-control.md,
// "The checks"): their timer slot's signal standing clear of its background, the level it sits at
// with nothing on, from the timer's setup: the virtual LapRF's own, a LapRF's
// measured on the Timing page. An event opts in, as a LapRF barely sees outdoor pads.

// How far above its background a timer slot has to sit: a guess. The made-up pads stand 480 above,
// and a slot's noise is about 8 either way. On a LapRF a drone on the pads stood 220 to 720 above
// at 2 m, about 260 at 5 m and 12 to 40 at 10 m, all indoors (docs/ideas/laprf.md).
const SEEN_MARGIN = 200;
// The signal is judged over the last second (20 readings at a LapRF's 50 ms), by its median, so
// noise and a pass flying by don't flicker the answer.
const WINDOW = 20;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// A watch over the signal (`signal(levels)`, every timer slot's, timer slot 1 first).
// `seen(lineup)` gives each of the line-up's timer slots ({ timerSlot, background }) true or
// false, or null when its background isn't known or it has had no signal yet. `clear()` forgets the
// signal, as a new race's channels make it old.
function createPadWatch() {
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
          return [timerSlot, median(recent.map((levels) => levels[timerSlot - 1])) >= background + SEEN_MARGIN];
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
