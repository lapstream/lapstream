"use strict";

// Race control's rules: which of a race's crossings count, and so each pilot's passes of the
// line. No side effects: race control runs it on every crossing and every change, and re-scoring
// a race later is the same call with other rules. It is tested against the race situations
// (docs/design/race-situations.md).

const { seatsInForce, pilotOn } = require("./seating");

// Why a pass of the line doesn't count, or "counted". A pass the race director set (a crossing
// they made count, or a lap they timed by hand) counts whatever the minimum lap or the pilot's
// finish says, and holds the minimum lap on both sides of it: without that, moving a lap later
// let a double crossing just behind it count again (the race timeline mock-up found this).
// Nothing counts before the tone or once the race has ended, set or not.
function statusOf(item, { items, last, finishedAtMs, toneAtMs, endsAtMs, stopped, minLapMs }) {
  if (item.atMs < toneAtMs) return "before-start";
  if (endsAtMs !== null && item.atMs >= endsAtMs) return "after-end";
  if (item.crossingId !== undefined && stopped.has(item.crossingId)) return "stopped";
  if (item.set) return "counted";
  if (finishedAtMs !== null) return "after-finish";
  if (last && item.atMs - last.atMs < minLapMs) return "too-soon";
  const setJustAhead = items.some(
    (other) => other !== item && other.set && other.atMs >= item.atMs && other.atMs - item.atMs < minLapMs
  );
  return setJustAhead ? "too-soon" : "counted";
}

// One pilot's passes, from their crossings and hand-timed laps in time order. The first pass
// counted is their first crossing; they have finished once they have flown the race's laps, or
// with the first pass at or after the time limit, which is their last.
function passesOf(items, { laps, timeLimitMs, minLapMs }, context) {
  const passes = [];
  const statuses = [];
  let finishedAtMs = null;
  for (const item of items) {
    const status = statusOf(item, { ...context, items, last: passes[passes.length - 1], finishedAtMs, minLapMs });
    if (item.crossingId !== undefined) statuses.push({ id: item.crossingId, status });
    if (status !== "counted") continue;
    passes.push({ atMs: item.atMs, crossingId: item.crossingId, handLapId: item.handLapId, how: item.how, set: item.set });
    const flownTheLaps = laps !== null && passes.length === laps + 1;
    const pastTheLimit = timeLimitMs !== null && item.atMs >= context.toneAtMs + timeLimitMs;
    if (finishedAtMs === null && (flownTheLaps || pastTheLimit)) finishedAtMs = item.atMs;
  }
  return { passes, statuses, finishedAtMs };
}

// Each pilot's crossings and hand-timed laps, unsorted, and the crossings no pilot can be given:
// those not yet on our clock, and those on a timer slot nobody was on. A crossing goes to whoever
// was on its timer slot then, swaps included (seating.js).
function itemsOf(crossings, seats, decisions) {
  const counted = new Set(decisions.counted ?? []);
  const itemsByPilot = new Map(seats.map((seat) => [seat.pilotId, []]));
  const seated = seatsInForce(seats, decisions.moves);
  const unscored = [];
  for (const crossing of crossings) {
    const placed = Number.isFinite(crossing.crossedAtMs);
    const pilotId = placed ? pilotOn(seated, crossing.timerSlot, crossing.crossedAtMs) : null;
    if (!placed) unscored.push({ id: crossing.id, pilotId, status: "unplaced" });
    else if (pilotId === null) unscored.push({ id: crossing.id, pilotId, status: "no-pilot" });
    else itemsByPilot.get(pilotId).push({ atMs: crossing.crossedAtMs, crossingId: crossing.id, how: "timer", set: counted.has(crossing.id) });
  }
  for (const lap of decisions.handLaps ?? []) {
    itemsByPilot.get(lap.pilotId)?.push({ atMs: lap.atMs, handLapId: lap.id, how: lap.how, set: true });
  }
  return { itemsByPilot, unscored };
}

// Scores a race. `crossings` are the timer's ({ id, timerSlot, crossedAtMs }), `seats` who is on
// which timer slot as staged ({ pilotId, timerSlot }), `rules` the race's ({ laps, timeLimitMs,
// windowMs, minLapMs }; laps or the time limit may be null), `toneAtMs` the start tone and
// `endedAtMs` when the race director pressed End Race, if they have. `decisions` are theirs:
// crossings they stopped counting or made count (`stopped`, `counted`, by id; a crossing is in
// one at most), laps timed by hand (`handLaps`, { id, pilotId, atMs, how }) and pilots moved to a
// spare timer slot (`moves`, { pilotId, from, to, atMs }).
//
// Returns each pilot's counted passes and when they finished (null until they have), every
// crossing's status, and when the race ends: End Race or the window closing, whichever is first,
// or null while neither is known. The holeshot is a pass like the others; whether it is timed
// from the tone is the start type's business, not this function's.
function scoreRace({ crossings, seats, rules, toneAtMs, endedAtMs = null, decisions = {} }) {
  const { laps = null, timeLimitMs = null, windowMs = 0, minLapMs = 0 } = rules;
  const closesAtMs = timeLimitMs === null ? null : toneAtMs + timeLimitMs + windowMs;
  const ends = [endedAtMs, closesAtMs].filter((ms) => ms !== null);
  const endsAtMs = ends.length ? Math.min(...ends) : null;
  const { itemsByPilot, unscored } = itemsOf(crossings, seats, decisions);
  const context = { toneAtMs, endsAtMs, stopped: new Set(decisions.stopped ?? []) };
  const statusById = new Map(unscored.map((entry) => [entry.id, entry]));
  const pilots = [...itemsByPilot].map(([pilotId, items]) => {
    items.sort((a, b) => a.atMs - b.atMs);
    const { passes, statuses, finishedAtMs } = passesOf(items, { laps, timeLimitMs, minLapMs }, context);
    statuses.forEach(({ id, status }) => statusById.set(id, { id, pilotId, status }));
    return { pilotId, passes, finishedAtMs };
  });
  return { pilots, crossings: crossings.map((crossing) => statusById.get(crossing.id)), endsAtMs };
}

module.exports = { scoreRace };
