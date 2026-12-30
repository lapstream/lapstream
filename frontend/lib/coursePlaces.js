// The places on the course the Timing page's list of timers shows, in the order a lap meets them: the start/finish
// line, then each of the track map's timing points, with its timer or none (docs/design/split-timing.md, 9).

// `timers` are race control's as the server lists them, each with the `timingPoint` it stands at, or null,
// and `timingPoints` the map's ids in course order, null for no track map. Each place is `{ timer, number,
// timingPoint }`: the timer's index, null for a point with none, and the point's number and id, null for the
// line and for a split timer with no point.
export function placesOf(timers, timingPoints) {
  const points = (timingPoints ?? []).map((timingPoint, idx) => ({ timer: null, number: idx + 1, timingPoint }));
  const places = [];
  timers.forEach(({ timingPoint }, timer) => {
    const at = points.findIndex((point) => point.timingPoint === timingPoint);
    if (at === -1) places.push({ timer, number: null, timingPoint: null });
    else places.push(...points.splice(0, at), { ...points.shift(), timer });
  });
  return [...places, ...points];
}

// `places` with the timer at index `from` of them a place earlier (`step` -1) or later (1), changing places
// with the timer there if there is one; null when it can't. The start/finish line always has a timer, so the
// one there changes places with the next timer along, however many empty points are between.
export function movedAlong(places, from, step) {
  const nextTimer = places.findIndex((place, idx) => idx > 0 && place.timer !== null);
  const to = from === 0 && step === 1 ? nextTimer : from + step;
  if (!places[to]) return null;
  const timerAt = { [from]: places[to].timer, [to]: places[from].timer };
  return places.map((place, idx) => (idx in timerAt ? { ...place, timer: timerAt[idx] } : place));
}

// Race control's timers as the settings keep them, for `places`: `chosen`, the settings' own, in the places'
// order, each split timer with its timing point.
export function timersAt(places, chosen) {
  return places
    .filter(({ timer }) => timer !== null)
    .map(({ timer, timingPoint }) => {
      const { timingPoint: _, ...entry } = chosen[timer];
      return timingPoint ? { ...entry, timingPoint } : entry;
    });
}

// The settings' timers with `entry` put at place `at` of `places`, in place of any timer there, or after them
// all when `at` is null.
export function timersWith(places, chosen, at, entry) {
  const added = { timer: chosen.length, number: null, timingPoint: null };
  const next = at === null ? [...places, added] : places.map((place, idx) => (idx === at ? { ...place, timer: chosen.length } : place));
  return timersAt(next, [...chosen, entry]);
}
