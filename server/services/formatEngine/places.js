"use strict";

// Where a race can go by hand, ranked: one ranking for Move…'s list and a leftover's best guesses,
// its first three, so the two never disagree (docs/ideas/program-into-format.md, "The mock-up").

// Two race times are the same within this: typed-in times are copied to the hundredth or tenth,
// and two different flights of the same pilots don't land every pilot within a tenth.
const SAME_TIME_MS = 100;

// Whether slot `sl` of the running order can take a race put in by hand: one that will run,
// whose pilots are known. A provisional line-up, still following a ranking, can't.
function canTakeRace(ev, sl) {
  if (sl.state === "unused" || sl.state === "not-needed") return false;
  const seats = ev.info[sl.group].lus[sl.li].seats;
  return seats.length > 0 && seats.every((s) => s.p && s.st === "final");
}

// A timed race beside a typed-in one, place by place, each a list of `{ pilotId, laps, timeMs }`
// in finishing order. They agree when every place has the same pilot, the same laps and race
// times within SAME_TIME_MS, a pilot who didn't start having neither. Lap times aren't compared,
// as a typed-in race may credit laps with no time. Each place says which of the three are the
// same, so the page marks a time by this rule rather than one of its own.
function agreement(timed, typedIn) {
  const places = Array.from({ length: Math.max(timed.length, typedIn.length) }, (_, i) => {
    const a = timed[i] || null;
    const b = typedIn[i] || null;
    const both = Boolean(a && b);
    const sameTime = both && (a.timeMs == null || b.timeMs == null ? a.timeMs == null && b.timeMs == null : Math.abs(a.timeMs - b.timeMs) <= SAME_TIME_MS);
    return { timed: a, typedIn: b, samePilot: both && a.pilotId === b.pilotId, sameLaps: both && a.laps === b.laps, sameTime };
  });
  return { agrees: places.length > 0 && places.every((p) => p.samePilot && p.sameLaps && p.sameTime), places };
}

// How many places in the running order slot `index` is from where a race flew: between the slots
// of the races flown just before it (`before`) and after it (`after`), each an index or null.
// Null when neither is known, such as for a typed-in race, which wasn't flown at a time we know.
function distanceFrom(index, before, after) {
  if (before == null && after == null) return null;
  const from = before != null ? before + 1 : after - 1;
  const to = after != null ? after - 1 : before + 1;
  const [low, high] = from <= to ? [from, to] : [to, from];
  return Math.max(0, low - index, index - high);
}

// `places` in ranked order, by in turn: the race's pilots in common with the slot's line-up, an
// exact match first; an empty slot, or one holding only typed-in races, before one holding a
// timed race, which is likely its own flight; a typed-in race in it that agrees with this one,
// which tells apart rounds whose line-ups repeat; nearness to where the race flew; and the
// running order. Each place is `{ index, exact, common, holds, typedInRace, distance }`.
function rankPlaces(places) {
  const keys = (p) => [p.exact ? 0 : 1, -p.common.length, p.holds === "timed" ? 1 : 0, p.typedInRace && p.typedInRace.agrees ? 0 : 1, p.distance ?? 0, p.index];
  return [...places].sort((a, b) => {
    const ka = keys(a);
    const kb = keys(b);
    const i = ka.findIndex((k, j) => k !== kb[j]);
    return i < 0 ? 0 : ka[i] - kb[i];
  });
}

module.exports = { canTakeRace, agreement, distanceFrom, rankPlaces };
