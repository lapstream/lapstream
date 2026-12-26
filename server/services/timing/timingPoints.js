"use strict";

// Which of the track map's timing points each split timer stands at (docs/design/split-timing.md, 9).

// A timing point as the map numbers it, whichever place on the course it is at: one whose timer has moved is
// a new place, so sector times aren't compared with those from the old one, but the timer there goes with
// it. Its id is `point`, then `point-place` once moved, as the track map's page makes them.
const pointOf = (id) => id?.split("-")[0];

// The timing point of each split timer in course order, or null for one there is none for: `kept`, the
// point each was saved at (null for none), and `ids`, the map's, in course order. A timer stays at its
// point while the map has it. One with none, or whose point has gone, takes the next that is free between
// its neighbours', as timers fill the points in order.
function placeSplits(kept, ids) {
  let last = -1;
  const stays = kept.map((id) => {
    const at = ids.findIndex((other) => pointOf(other) === pointOf(id));
    if (at <= last) return null;
    last = at;
    return at;
  });
  let before = -1;
  return stays.map((at, idx) => {
    const limit = stays.slice(idx + 1).find((other) => other !== null) ?? ids.length;
    const place = at ?? (before + 1 < limit ? before + 1 : null);
    if (place === null) return null;
    before = place;
    return ids[place];
  });
}

// Race control's `timers` as the settings keep them, each split timer with its timing point, on a map with
// the points `ids`, null for an event with no track map. The first is on the start/finish line, so has none.
function withTimingPoints(timers, ids) {
  const [startFinish, ...splits] = timers.map(({ timingPoint: _, ...timer }) => timer);
  const points = placeSplits(timers.slice(1).map((timer) => timer.timingPoint ?? null), ids ?? []);
  return timers.length ? [startFinish, ...splits.map((timer, idx) => (points[idx] ? { ...timer, timingPoint: points[idx] } : timer))] : [];
}

module.exports = { placeSplits, withTimingPoints };
