"use strict";

// Where a race can go by hand, ranked: one ranking for Move…'s list and a leftover's best guesses,
// its first three, so the two never disagree (docs/design/slot-races.md, "Where a race can go by
// hand").

// Two race times are the same within this: typed-in times are copied to the hundredth or tenth,
// and two different flights of the same pilots don't land every pilot within a tenth.
const SAME_TIME_MS = 100;

// Why slot `sl` of the running order can't take a race put in by hand, or null when it can:
// "stopped" for one its session was stopped short of, "pilots" for a line-up with a seat no pilot
// fills yet. A provisional line-up can, as a race put in by hand is the race director's call.
function refusalOf(ev, sl) {
  if (sl.state === "unused") return "stopped";
  const seats = ev.info[sl.group].lus[sl.li].seats;
  return seats.length > 0 && seats.every((s) => s.p) ? null : "pilots";
}

// The races a move takes, each `{ heatId, from, to }` by slot key: race `heatId` from slot `from`
// (null for a race in no slot) to `to`, and with `bringAfter` the timed races in each slot after
// `from` in its session, each slot's together, the same number of places on. Typed-in races stay.
// `slots` is the running order, listing far enough for them; `racesIn(slotKey)` a slot's races.
// `{ refusal }` instead when they can't be brought: from no slot, into another session, or past
// the session's end.
function planMove(slots, racesIn, { heatId, from, to, bringAfter }) {
  const moves = from === to ? [] : [{ heatId, from, to }];
  if (!bringAfter) return { moves };
  if (from == null) return { refusal: "A race in no slot has no races after it to bring." };
  const fromSlot = slots.find((sl) => sl.id === from);
  const toSlot = slots.find((sl) => sl.id === to);
  if (fromSlot.frame !== toSlot.frame) return { refusal: "The races after it can only be brought within its session." };
  const session = slots.filter((sl) => sl.frame === fromSlot.frame);
  const start = session.indexOf(fromSlot);
  const by = session.indexOf(toSlot) - start;
  for (let i = start + 1; i < session.length; i++) {
    const timed = racesIn(session[i].id).filter((race) => !race.typedIn && race.heatId !== heatId);
    if (!timed.length || by === 0) continue;
    const dest = session[i + by];
    if (!dest) return { refusal: `${session[i].name}'s races would move past the end of the session.` };
    timed.forEach((race) => moves.push({ heatId: race.heatId, from: session[i].id, to: dest.id }));
  }
  return { moves };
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

module.exports = { refusalOf, planMove, agreement, distanceFrom, rankPlaces };
