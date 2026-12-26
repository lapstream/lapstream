"use strict";

// Race control's race as the resolved race the race ingest records and works the figures out
// from (docs/normalized-schema.md, "The resolved race"). Race control knows our pilots, heat and
// slot, so nothing here is inferred, unlike delegated timing's cross-reference.

const { sectorsOf, splitTimesOf } = require("./lapSectors");

// Race control's states as the race's: an ended race shows as finished, its clock stopped and its
// laps and order as they ended, though nothing is recorded as its result until Finalise, which the race ingest is told separately.
const STATES = { idle: "idle", staged: "staging", armed: "arming", racing: "racing", ended: "finished" };

// Lap n ends at pass n. Lap 1 starts at the tone in a race with a common start, so its run from
// the grid is part of it, as timing systems count it, and otherwise at the pilot's first crossing,
// which is their own start. Lap times are to the millisecond, as the timer's crossings are. Each has
// its sectors, from the split timers (`splitTimes`, lapSectors.js).
function lapsOf(passes, startMs, splitTimes) {
  return passes.slice(1).map((pass, idx) => {
    const fromMs = passes[idx].atMs;
    const lapFromMs = idx === 0 ? startMs : fromMs;
    return {
      number: idx + 1,
      seconds: Math.round(pass.atMs - lapFromMs) / 1000,
      counts: true,
      sectors: sectorsOf({ startMs: lapFromMs, fromMs, endMs: pass.atMs, splitTimes }),
    };
  });
}

// The lap a pilot is on, once they are past a split of it: with no time yet, in nobody's count.
function lapInProgress(passes, startMs, splitTimes) {
  const fromMs = passes.at(-1).atMs;
  const sectors = sectorsOf({ startMs: passes.length === 1 ? startMs : fromMs, fromMs, endMs: null, splitTimes });
  return sectors.length ? [{ number: passes.length, seconds: null, counts: false, sectors }] : [];
}

// One seat's pilot as an entrant. A pilot with no pass once the race is over didn't start.
function entrantOf(seat, scored, { headsUp, toneAtMs, over, splits }) {
  const passes = scored?.passes ?? [];
  const startMs = headsUp ? toneAtMs : passes[0]?.atMs ?? null;
  const splitTimes = toneAtMs === null ? [] : splitTimesOf(splits, seat.pilotId, toneAtMs);
  const laps = lapsOf(passes, startMs, splitTimes);
  const flying = !over && passes.length > 0 && scored.finishedAtMs === null ? lapInProgress(passes, startMs, splitTimes) : [];
  const last = passes[passes.length - 1];
  return {
    pilotId: seat.pilotId,
    callsign: seat.callsign,
    name: seat.name,
    number: seat.number,
    frequencyMhz: seat.frequencyMhz,
    startedAtMs: headsUp ? null : passes[0]?.atMs ?? null,
    scoredLaps: laps.length,
    totalSeconds: laps.length ? Math.round(last.atMs - startMs) / 1000 : null,
    didNotStart: over && passes.length === 0,
    laps: [...laps, ...flying],
    speedTraps: [],
    pitStops: [],
  };
}

// Race control's order: more passes ahead, then whoever made their last one first; those yet to
// cross stay in seat order behind. Positions count from 1. The figures rank by the group's
// ranking mode; this order only breaks ties they can't.
function inRaceOrder(entries) {
  const lastAt = (entry) => entry.passes[entry.passes.length - 1]?.atMs ?? Infinity;
  return [...entries]
    .sort((a, b) => b.passes.length - a.passes.length || lastAt(a) - lastAt(b) || a.seatIndex - b.seatIndex)
    .map((entry, idx) => ({ ...entry, position: idx + 1 }));
}

// The race as resolvedRaceOf takes it, from the race as race control was given it (`race`: its
// slot, session, numbers, name, start type and line-up), live or read back from its log, with each
// pilot's names as our records have them now (`pilotOf(pilotId)`).
function stagedFrom(race, pilotOf) {
  const { slotKey, sessionId, roundNumber, heatInRound, label, startType } = race;
  const seats = race.lineup.map(({ pilotId, timerSlot, frequencyMhz }) => {
    const pilot = pilotOf(pilotId);
    return { pilotId, timerSlot, frequencyMhz, callsign: pilot?.nickname || null, name: pilot?.name || null, number: pilot?.code || null };
  });
  return { slotKey, sessionId, roundNumber, heatInRound, label, className: null, startType, seats };
}

// The resolved race for race control's `status` of the race `staged` ({ slotKey, sessionId,
// roundNumber, heatInRound, label, className, startType, seats: [{ pilotId, callsign, name,
// number, frequencyMhz }] in seat order }), recorded in `heatId` (null until the first tone).
function resolvedRaceOf({ staged, status, heatId }) {
  const headsUp = staged.startType === "heads_up";
  const over = status.state === "ended";
  const { splits = [] } = status;
  const scoredById = new Map((status.score?.pilots ?? []).map((pilot) => [pilot.pilotId, pilot]));
  const ordered = inRaceOrder(staged.seats.map((seat, seatIndex) => ({ seat, seatIndex, passes: scoredById.get(seat.pilotId)?.passes ?? [] })));
  return {
    source: { kind: "raceControl" },
    race: {
      heatId,
      sessionId: staged.sessionId,
      slotKey: staged.slotKey,
      roundNumber: staged.roundNumber,
      heatInRound: staged.heatInRound,
      label: staged.label,
      className: staged.className,
      state: STATES[status.state],
      startedAtMs: status.toneAtMs,
    },
    entrants: ordered.map(({ seat, position }) => ({
      ...entrantOf(seat, scoredById.get(seat.pilotId), { headsUp, toneAtMs: status.toneAtMs, over, splits }),
      position,
    })),
  };
}

module.exports = { resolvedRaceOf, stagedFrom };
