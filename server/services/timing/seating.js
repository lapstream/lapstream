"use strict";

// Who is on which timer slot, and when (docs/design/race-control.md, "Swapping a timer slot"): the
// seats a race was staged with, and the race director's swaps (raceChanges.js, `move`). A swap
// puts its pilot on the spare from that moment and nobody on the timer slot they left, so the
// timer's crossings on that one go to no pilot from then; undone, it puts them back from the
// undo. Scoring, race control and the Race control page all read seats through here, so a swap
// reads the same everywhere, live or from a race's log.

const { decisionsOf } = require("./raceChanges");

// Every seat taken, in time order: `seats` as staged ({ pilotId, timerSlot }, from before the
// race), and for each of `moves` ({ pilotId, from, to, atMs, untilMs }) the pilot on `to` and
// nobody on `from` from `atMs`, and back again from `untilMs` if it was undone. A seat with no
// `fromMs` was taken before the race.
function seatsInForce(seats, moves = []) {
  const taken = moves.flatMap(({ pilotId, from, to, atMs, untilMs }) => [
    { pilotId, timerSlot: to, fromMs: atMs },
    { pilotId: null, timerSlot: from, fromMs: atMs },
    ...(untilMs === null ? [] : [{ pilotId, timerSlot: from, fromMs: untilMs }, { pilotId: null, timerSlot: to, fromMs: untilMs }]),
  ]);
  return [...seats, ...taken.sort((a, b) => a.fromMs - b.fromMs)];
}

// The pilot on `timerSlot` at `atMs`, whoever took it last by then; null for nobody. `seats` are
// in time order, as seatsInForce gives them.
function pilotOn(seats, timerSlot, atMs) {
  let pilotId = null;
  for (const seat of seats) {
    if (seat.timerSlot === timerSlot && (seat.fromMs ?? -Infinity) <= atMs) pilotId = seat.pilotId;
  }
  return pilotId;
}

// The timer slot `pilotId` is on at `atMs`, or null.
const timerSlotOf = (seats, pilotId, atMs) => seats.find((seat) => seat.pilotId === pilotId && pilotOn(seats, seat.timerSlot, atMs) === pilotId)?.timerSlot ?? null;

// Each stretch of the race `pilotId` was on one timer slot, in order: [{ timerSlot, fromMs,
// untilMs }], `fromMs` null for the timer slot they were staged on, `untilMs` null for the one
// they are on now.
function stintsOf(seats, pilotId) {
  const taken = seats.filter((seat) => seat.pilotId === pilotId).sort((a, b) => (a.fromMs ?? -Infinity) - (b.fromMs ?? -Infinity));
  return taken.map((seat, idx) => ({ timerSlot: seat.timerSlot, fromMs: seat.fromMs ?? null, untilMs: taken[idx + 1]?.fromMs ?? null }));
}

// The seats of staged `race` with the race director's `changes` in force.
const seatsOfChanges = (race, changes) => seatsInForce(race.lineup, decisionsOf(changes).moves);

// A timer slot's background as `race` was staged with it, from its line-up or its spares; null
// where it isn't known. Race logs written before spares were kept (22 Nov) have none, and no swaps.
const backgroundOf = (race, timerSlot) => [...race.lineup, ...(race.spares ?? [])].find((entry) => entry.timerSlot === timerSlot)?.background ?? null;

// Each of staged `race`'s seats in seat order, with the race director's `changes`: the timer slot
// its pilot is on at `atMs` and its background, and each stretch they were on one timer slot
// (stintsOf) with its background.
function seatsOfRace(race, changes, atMs) {
  const seated = seatsOfChanges(race, changes);
  return race.lineup.map(({ pilotId, frequencyMhz }) => {
    const timerSlot = timerSlotOf(seated, pilotId, atMs);
    const stints = stintsOf(seated, pilotId).map((stint) => ({ ...stint, background: backgroundOf(race, stint.timerSlot) }));
    return { pilotId, frequencyMhz, timerSlot, background: backgroundOf(race, timerSlot), stints };
  });
}

// The timer slots of staged `race`'s spares (in use, with no seat) still free at `atMs` with the
// race director's `changes`: not one a pilot is on, nor one a move in force took a pilot off, as
// it was giving trouble. One whose move was undone is free again.
function sparesNow(race, changes, atMs) {
  const { moves } = decisionsOf(changes);
  const left = new Set(moves.filter((move) => move.untilMs === null).map((move) => move.from));
  const seated = seatsInForce(race.lineup, moves);
  return (race.spares ?? []).map((spare) => spare.timerSlot).filter((timerSlot) => !left.has(timerSlot) && pilotOn(seated, timerSlot, atMs) === null);
}

module.exports = { seatsInForce, pilotOn, timerSlotOf, seatsOfRace, sparesNow };
