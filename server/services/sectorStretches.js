"use strict";

// Which stretch of the track each sector of a race is, so that sector times are only compared over the same
// one (docs/design/split-timing.md, 11). A race on race control's timers keeps the track map's timing point
// each of its split timers stood at (`timingPoints`, null for a split timer with none).

// Each sector's stretch, in order: the points at its two ends, the start/finish line being the first's start
// and the last's end. With an end that isn't known, which sector of how many is all there is to go by.
function stretchesOf(timingPoints) {
  const ends = ["the line", ...timingPoints, "the line"];
  const sectors = ends.length - 1;
  return ends.slice(1).map((to, idx) => JSON.stringify(ends[idx] && to ? [ends[idx], to] : [idx + 1, sectors]));
}

// `(sectorsMs, timingPoints)` gives a lap's sector times as the sectors of a race with the points `current`:
// each sector the lap's race timed over the same stretch, the rest null; null with none. Another timing
// system's races have no points (null) and are known by sector number, so they compare only with each other.
function onStretchesOf(current) {
  const wanted = current && stretchesOf(current);
  return (sectorsMs, timingPoints) => {
    if (!wanted || !timingPoints) return wanted || timingPoints ? null : sectorsMs;
    const timed = new Map(stretchesOf(timingPoints).map((stretch, idx) => [stretch, sectorsMs[idx]]));
    const moved = wanted.map((stretch) => timed.get(stretch) ?? null);
    return moved.some((ms) => ms !== null) ? moved : null;
  };
}

module.exports = { onStretchesOf };
