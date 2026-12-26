"use strict";

// Race control's race as the resolved race the race ingest records and works the figures out
// from (docs/normalized-schema.md, "The resolved race"). Race control knows our pilots, heat and
// slot, so nothing here is inferred, unlike delegated timing's cross-reference.

const { sectorsOf, splitsInLap, splitsTiming } = require("./lapSectors");

// Race control's states as the race's: an ended race shows as finished, its clock stopped and its
// laps and order as they ended, though nothing is recorded as its result until Finalise, which the race ingest is told separately.
const STATES = { idle: "idle", staged: "staging", armed: "arming", racing: "racing", ended: "finished" };

// Lap n ends at pass n. Lap 1 starts at the tone in a race with a common start, so its run from
// the grid is part of it, as timing systems count it, and otherwise at the pilot's first crossing,
// which is their own start. Lap times are to the millisecond, as the timer's crossings are. Each has
// its sectors, `passedAt(lap)` being when it passed each split (lapSectors.js).
function lapsOf(passes, startMs, passedAt) {
  return passes.slice(1).map((pass, idx) => {
    const lapFromMs = idx === 0 ? startMs : passes[idx].atMs;
    return {
      number: idx + 1,
      seconds: Math.round(pass.atMs - lapFromMs) / 1000,
      counts: true,
      sectors: sectorsOf({ startMs: lapFromMs, endMs: pass.atMs, passedAtMs: passedAt(idx + 1) }),
    };
  });
}

// The lap a pilot is on, once they are past a split of it: with no time yet, in nobody's count.
function lapInProgress(passes, startMs, passedAt) {
  const sectors = sectorsOf({ startMs: passes.length === 1 ? startMs : passes.at(-1).atMs, endMs: null, passedAtMs: passedAt(passes.length) });
  return sectors.length ? [{ number: passes.length, seconds: null, counts: false, sectors }] : [];
}

// The split timers, by number, that can say where a pilot is now: each with a timer slot for them, but not
// one quiet or stopped, nor one back from that until it has seen them again (docs/design/split-timing.md, 10).
function workingSplits(splits, pilotId, toneAtMs) {
  const seenSince = (split, atMs) => (split.score?.pilots.find((pilot) => pilot.pilotId === pilotId)?.passes ?? []).some((pass) => pass.atMs > atMs);
  return splits
    .filter((split) => split.seats.some((seat) => seat.pilotId === pilotId))
    .filter((split) => split.silences.every(({ untilMs }) => untilMs !== null && (untilMs <= toneAtMs || seenSince(split, untilMs))))
    .map(({ split }) => split);
}

// One seat's pilot as an entrant. A pilot with no pass once the race is over didn't start.
function entrantOf(seat, scored, { headsUp, toneAtMs, over, passedAt }) {
  const passes = scored?.passes ?? [];
  const startMs = headsUp ? toneAtMs : passes[0]?.atMs ?? null;
  const laps = lapsOf(passes, startMs, passedAt);
  const flying = !over && passes.length > 0 && scored.finishedAtMs === null ? lapInProgress(passes, startMs, passedAt) : [];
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
// slot, session, numbers, name, start type, line-up and split timers), live or read back from its log, with each
// pilot's names as our records have them now (`pilotOf(pilotId)`).
function stagedFrom(race, pilotOf) {
  const { slotKey, sessionId, roundNumber, heatInRound, label, startType } = race;
  const seats = race.lineup.map(({ pilotId, timerSlot, frequencyMhz }) => {
    const pilot = pilotOf(pilotId);
    return { pilotId, timerSlot, frequencyMhz, callsign: pilot?.nickname || null, name: pilot?.name || null, number: pilot?.code || null };
  });
  const timingPoints = (race.splits ?? []).map(({ timingPoint }) => timingPoint ?? null);
  return { slotKey, sessionId, roundNumber, heatInRound, label, className: null, startType, seats, timingPoints };
}

// The resolved race for race control's `status` of the race `staged` ({ slotKey, sessionId,
// roundNumber, heatInRound, label, className, startType, seats: [{ pilotId, callsign, name,
// number, frequencyMhz }] in seat order, timingPoints: the one each split timer stands at, or null }), recorded in `heatId` (null until the first tone).
function resolvedRaceOf({ staged, status, heatId }) {
  const headsUp = staged.startType === "heads_up";
  const over = status.state === "ended";
  const allSplits = status.splits ?? [];
  const splits = splitsTiming(allSplits);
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
      timingPoints: staged.timingPoints ?? [],
    },
    entrants: ordered.map(({ seat, position }) => ({
      ...entrantOf(seat, scoredById.get(seat.pilotId), { headsUp, toneAtMs: status.toneAtMs, over, passedAt: (lap) => splitsInLap(splits, seat.pilotId, lap) }),
      workingSplits: workingSplits(allSplits, seat.pilotId, status.toneAtMs),
      position,
    })),
  };
}

module.exports = { resolvedRaceOf, stagedFrom };
