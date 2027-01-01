"use strict";

// Who is on which timer slot (docs/design/race-control.md, "Moving a pilot to a spare timer slot").
// `seats` are a race's as race control has them ({ pilotId, timerSlot }): the line-up's as staged,
// but for a pilot the race director has moved onto a spare before the start. They hold for the
// whole of an attempt. Scoring, race control and the Race control page all read them through here.

// The pilot on `timerSlot`, or null for nobody.
const pilotOn = (seats, timerSlot) => seats.find((seat) => seat.timerSlot === timerSlot)?.pilotId ?? null;

// Every timer slot staged `race` can use, its line-up's and its spares, each with its background
// and default threshold as the race was staged with them. Race logs written before spares were kept
// have none.
const usableSlots = (race) => [...race.lineup, ...(race.spares ?? [])];

// The levels of each timer slot of `part`, a staged race or a split timer's part in one: its default threshold, gain and background.
const levelsOnSlots = (part) => usableSlots(part).map(({ timerSlot, threshold, gain, background }) => ({ timerSlot, threshold, gain, background }));

// `part` with the levels `slots` has for its timer slots. One that `slots` lacks, as it has gone from use, keeps its own.
function withLevelsOnSlots(part, slots) {
  const levelled = (entry) => ({ ...entry, ...slots.find(({ timerSlot }) => timerSlot === entry.timerSlot) });
  return { ...part, lineup: part.lineup.map(levelled), ...(part.spares && { spares: part.spares.map(levelled) }) };
}

// Each of staged `race`'s pilots in seat order, on the timer slot `seats` has them on, with its
// background (null where it isn't known), and the one they were moved from, null if they weren't.
function seatsOfRace(race, seats) {
  return race.lineup.map(({ pilotId, frequencyMhz, timerSlot: stagedOn }) => {
    const { timerSlot } = seats.find((seat) => seat.pilotId === pilotId);
    const { background = null } = usableSlots(race).find((slot) => slot.timerSlot === timerSlot);
    return { pilotId, frequencyMhz, timerSlot, background, movedFrom: timerSlot === stagedOn ? null : stagedOn };
  });
}

// The timer slots staged `race` can use that nobody in `seats` is on, lowest first. One a pilot was
// moved off is among them: it is free, and the race director may want it back.
const sparesOf = (race, seats) =>
  usableSlots(race)
    .map((slot) => slot.timerSlot)
    .filter((timerSlot) => pilotOn(seats, timerSlot) === null)
    .sort((a, b) => a - b);

// The seats for `next`, the race staged as `race` staged again (its settings or the timer's setup
// changed), keeping each pilot `seats` has moved where they were moved to. The line-up's own when
// that can't be: a timer slot gone from use, or taken by someone else.
function keptSeats({ race, seats }, next) {
  const movedTo = new Map(seatsOfRace(race, seats).filter((seat) => seat.movedFrom !== null).map((seat) => [seat.pilotId, seat.timerSlot]));
  const kept = next.lineup.map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot: movedTo.get(pilotId) ?? timerSlot }));
  const taken = new Set(kept.map((seat) => seat.timerSlot));
  const fits = taken.size === kept.length && usableSlots(next).filter((slot) => taken.has(slot.timerSlot)).length === kept.length;
  return fits ? kept : next.lineup.map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot }));
}

module.exports = { pilotOn, usableSlots, levelsOnSlots, withLevelsOnSlots, seatsOfRace, sparesOf, keptSeats };
