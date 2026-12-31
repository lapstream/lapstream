"use strict";

const { usableSlots } = require("./seating");

// Custom thresholds (docs/design/race-control.md, "Custom thresholds"): a pilot who is hard to detect, or detected too easily,
// has a threshold of their own at every timer. It is kept as `ofDefault`, how high it stands above the background against
// how high the default threshold does (0.8 for 20% below), as each type of timer has a scale of its own. Never
// rounded, so the number sent on a timer is the number it is given in the next race.
//
// A `slot` here is a timer slot as a race is staged with it ({ threshold, background }), its default threshold and its
// background, and `levels` its timer's (timerSetup.levelsOf's `threshold`).

// The least a custom threshold can be of the default's height: any lower, and it would count other pilots' passes. In the one
// LapRF test flown, another channel rose 346 above the background, against a default of 800 (docs/timers/laprf.md).
// To look at again once there are more of them.
const LEAST_OF_DEFAULT = 0.5;

// The level a threshold's height is counted from. A background not measured yet is taken as the usual one for its type of timer.
const groundOf = ({ background }, { aboveBackground, usualBackground }) => (aboveBackground ? 0 : (background ?? usualBackground ?? 0));

// The lowest and highest custom threshold `slot` takes. Only its default, where that isn't above the background, so there
// is no height for one to be a part of.
function customRange(slot, levels) {
  const ground = groundOf(slot, levels);
  const height = slot.threshold - ground;
  if (height <= 0) return { lowest: slot.threshold, highest: slot.threshold };
  return { lowest: Math.max(levels.lowest, Math.ceil(ground + height * LEAST_OF_DEFAULT)), highest: levels.highest };
}

// What a custom threshold, `ofDefault`, comes to on `slot`.
function customOn(slot, ofDefault, levels) {
  const ground = groundOf(slot, levels);
  const { lowest, highest } = customRange(slot, levels);
  return Math.min(highest, Math.max(lowest, Math.round(ground + (slot.threshold - ground) * ofDefault)));
}

// `value`, sent for a pilot on `slot`, as it is kept: null for the default itself. Throws on one the slot can't take.
function keptFrom(value, slot, levels) {
  if (value === slot.threshold) return null;
  const { lowest, highest } = customRange(slot, levels);
  if (lowest === highest) throw new Error("The default threshold isn't above the background, so nobody can have a threshold of their own. Raise it on the Timing page, or measure the backgrounds again");
  if (!Number.isInteger(value) || value < lowest || value > highest) throw new Error(`This threshold has to be a whole number from ${lowest} to ${highest}`);
  const ground = groundOf(slot, levels);
  return { ofDefault: (value - ground) / (slot.threshold - ground), on: true };
}

const customOf = (race, pilotId) => race.customThresholds?.find((custom) => custom.pilotId === pilotId) ?? null;

// The threshold `pilotId` has on `slot` in `race`: their custom one while it is on, or else the default.
function thresholdFor(race, pilotId, slot, levels) {
  const custom = customOf(race, pilotId);
  return custom?.on ? customOn(slot, custom.ofDefault, levels) : slot.threshold;
}

// The timer slot `pilotId` is on, and its timer's levels: on the start/finish timer as `seats` have them, or on split timer
// `split` as staged. Null with none there.
function slotOf(race, seats, pilotId, split = 0) {
  if (split === 0) {
    const seat = seats.find((candidate) => candidate.pilotId === pilotId);
    return seat ? { slot: usableSlots(race).find(({ timerSlot }) => timerSlot === seat.timerSlot), levels: race.levels.threshold } : null;
  }
  const part = race.splits?.find((candidate) => candidate.split === split);
  const slot = part?.lineup.find((entry) => entry.pilotId === pilotId);
  return slot ? { slot, levels: part.levels.threshold } : null;
}

// What the Race control page's panel says of each pilot's threshold on each timer (`split`, 0 for the start/finish line): the
// default there, the range a custom one takes, and theirs, with whether it is on, or null. Nothing for a timer that
// sets its own levels.
function customThresholdsOf(race, seats) {
  return [0, ...(race.splits ?? []).map(({ split }) => split)].flatMap((split) =>
    race.lineup.flatMap(({ pilotId }) => {
      const at = slotOf(race, seats, pilotId, split);
      if (!at || at.levels.automatic) return [];
      const custom = customOf(race, pilotId);
      return [{ split, pilotId, defaultThreshold: at.slot.threshold, ...customRange(at.slot, at.levels), custom: custom && customOn(at.slot, custom.ofDefault, at.levels), on: custom?.on ?? false }];
    })
  );
}

module.exports = { customThresholdsOf, keptFrom, slotOf, thresholdFor };
