"use strict";

// The timer's setup as the Timing page keeps it (docs/design/race-control.md, "The timer's setup"):
// for each timer slot, whether it is in use (one giving trouble is set aside, and seats skip it),
// the threshold every race starts it at, and its background, its level with nothing on, with when
// it was measured (`measuredAtMs`: null for a background known without measuring, as the virtual
// LapRF's are, and for one not measured yet); and each receiver's gain (null leaves the timer's
// own). Race control's source holds it, and it is saved per timer in the settings through race
// control's own route, as a settings save restarts the source.

const TIMER_SLOTS = 8;
// The threshold a timer slot starts every race at until the Timing page sets one. Block 2's
// captures were taken at it.
const DEFAULT_THRESHOLD = 800;
// A LapRF's gain runs 0 to 63 (ideas/laprf.md). Its thresholds, a default here or the race
// director's for one race (raceControl.js), are whole numbers in the race timeline mock-up's
// range, past anything block 2 needed; the timer's own goes to about 3000.
const GAINS = { lowest: 0, highest: 63 };
const THRESHOLDS = { lowest: 100, highest: 3000 };
// What a LapRF's receivers and timer slots are set with, the virtual LapRF's too, as the Timing
// page draws them (docs/design/timing-page.md, 18), so their ranges are typed only here. `blank`
// is what leaving one blank means, null for one that has to be set.
const LAPRF_RECEIVER_FIELDS = [{ name: "gain", label: "Gain", ...GAINS, blank: "Timer's own" }];
const LAPRF_TIMER_SLOT_FIELDS = [{ name: "threshold", label: "Default threshold", ...THRESHOLDS, blank: null }];
// How long "Measure backgrounds" reads for. Over a minute with every transmitter off, a 5-second
// average strayed at most 5 from the minute's (block 2d).
const MEASURE_MS = 5000;
// A reading this far above a timer slot's middle one is a bump: a transmitter on, or carried past.
// Noise alone strayed at most 37 from the mean (block 2d).
const BUMP_ABOVE = 100;
// Fewer readings than this means the timer wasn't sending: a LapRF sends 20 a second.
const FEWEST_READINGS = 40;

const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);
const inRange = (value, { lowest, highest }) => Number.isInteger(value) && value >= lowest && value <= highest;

// A LapRF's setup with nothing set: every timer slot in use, every race at the default threshold,
// and `backgrounds` (by timer slot) as known without measuring, or none; and a receiver for each
// timer slot, at the timer's own gain.
function blankSetup({ backgrounds = null } = {}) {
  return {
    timerSlots: Array.from({ length: TIMER_SLOTS }, (_, idx) => ({ inUse: true, threshold: DEFAULT_THRESHOLD, background: backgrounds?.[idx] ?? null, measuredAtMs: null })),
    receivers: Array.from({ length: TIMER_SLOTS }, () => ({ gain: null })),
  };
}

// The receiver timer slot `timerSlot` listens through (the glossary's "Receiver"): its own, on a
// timer with a receiver for each timer slot, as a LapRF has; the one, on a timer with one
// receiver for them all, as FPVGate has. No other timer is known, so any other is refused.
function receiverOf(setup, timerSlot) {
  if (setup.receivers.length === setup.timerSlots.length) return timerSlot;
  if (setup.receivers.length === 1) return 1;
  throw new Error(`A timer with ${setup.receivers.length} receivers for ${setup.timerSlots.length} timer slots isn't one race control knows`);
}

// A setup read back from the settings, each value kept only if it is one the Timing page could have
// saved, else `fallback`'s; `fallback` whole for anything that isn't a setup.
function normalizeSetup(stored, fallback) {
  if (!Array.isArray(stored?.timerSlots) || stored.timerSlots.length !== fallback.timerSlots.length) return fallback;
  const receivers = Array.isArray(stored.receivers) && stored.receivers.length === fallback.receivers.length ? stored.receivers : fallback.receivers;
  return {
    timerSlots: stored.timerSlots.map((timerSlot, idx) => {
      const otherwise = fallback.timerSlots[idx];
      return {
        inUse: typeof timerSlot?.inUse === "boolean" ? timerSlot.inUse : otherwise.inUse,
        threshold: inRange(timerSlot?.threshold, THRESHOLDS) ? timerSlot.threshold : otherwise.threshold,
        background: finiteOrNull(timerSlot?.background),
        measuredAtMs: finiteOrNull(timerSlot?.measuredAtMs),
      };
    }),
    receivers: receivers.map((receiver, idx) => ({ gain: receiver?.gain === null || inRange(receiver?.gain, GAINS) ? receiver.gain : fallback.receivers[idx].gain })),
  };
}

// `setup` with the Timing page's `edit` ({ timerSlots: [{ inUse, threshold }], receivers: [{
// gain }] }, each list first first): a blank or null gain leaves the timer's own. Throws on a value
// the timer can't take, naming the timer slot or receiver, and when no timer slot is left in use.
function editedSetup(setup, edit) {
  if (!Array.isArray(edit?.timerSlots) || edit.timerSlots.length !== setup.timerSlots.length) throw new Error(`The timer's setup needs all ${setup.timerSlots.length} timer slots`);
  if (!Array.isArray(edit?.receivers) || edit.receivers.length !== setup.receivers.length) throw new Error(`The timer's setup needs a gain, or a blank, for each of its ${setup.receivers.length} receivers`);
  const timerSlots = setup.timerSlots.map((timerSlot, idx) => {
    const { inUse, threshold } = edit.timerSlots[idx] ?? {};
    if (typeof inUse !== "boolean") throw new Error(`Timer slot ${idx + 1} has to be in use or not`);
    if (!inRange(Number(threshold), THRESHOLDS)) throw new Error(`Timer slot ${idx + 1}'s threshold must be a whole number from ${THRESHOLDS.lowest} to ${THRESHOLDS.highest}`);
    return { ...timerSlot, inUse, threshold: Number(threshold) };
  });
  const receivers = setup.receivers.map((receiver, idx) => {
    const { gain } = edit.receivers[idx] ?? {};
    const blankGain = gain === null || gain === undefined || gain === "";
    if (!blankGain && !inRange(Number(gain), GAINS)) {
      throw new Error(`Receiver ${idx + 1}'s gain must be a whole number from ${GAINS.lowest} to ${GAINS.highest}, or blank for the timer's own`);
    }
    return { ...receiver, gain: blankGain ? null : Number(gain) };
  });
  if (!timerSlots.some((timerSlot) => timerSlot.inUse)) throw new Error("At least one timer slot has to be in use");
  return { timerSlots, receivers };
}

// The timer slots in use, in order: seat n of a race takes the nth.
const inUseTimerSlots = (setup) => setup.timerSlots.flatMap((timerSlot, idx) => (timerSlot.inUse ? [idx + 1] : []));

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// Each timer slot's background from `readings` (every timer slot's level, timer slot 1 first, as
// the signal lines carry them): the middle of its readings. Throws when too few came to measure, or
// when any timer slot rose by more than a bump, naming them: a transmitter rising and falling is
// caught, but one left on steadily isn't, which is why the button says to switch them all off.
function measuredBackgrounds(readings) {
  if (readings.length < FEWEST_READINGS) throw new Error("The timer sent too little signal to measure: check it's connected, and measure again");
  const levels = Array.from({ length: TIMER_SLOTS }, (_, idx) => readings.map((reading) => reading[idx]));
  const middles = levels.map(median);
  const bumped = middles.map((middle, idx) => (Math.max(...levels[idx]) - middle > BUMP_ABOVE ? idx + 1 : null)).filter((timerSlot) => timerSlot !== null);
  if (bumped.length) {
    const which = bumped.length === 1 ? `timer slot ${bumped[0]}` : `timer slots ${bumped.slice(0, -1).join(", ")} and ${bumped.at(-1)}`;
    throw new Error(`A transmitter seems to be on: ${which} rose while measuring. Switch every video transmitter off, and measure again.`);
  }
  return middles.map(Math.round);
}

// `setup` with `backgrounds` (by timer slot) measured at `atMs`.
const withBackgrounds = (setup, backgrounds, atMs) => ({
  ...setup,
  timerSlots: setup.timerSlots.map((timerSlot, idx) => ({ ...timerSlot, background: backgrounds[idx], measuredAtMs: atMs })),
});

module.exports = { DEFAULT_THRESHOLD, THRESHOLDS, LAPRF_RECEIVER_FIELDS, LAPRF_TIMER_SLOT_FIELDS, MEASURE_MS, blankSetup, receiverOf, normalizeSetup, editedSetup, inUseTimerSlots, measuredBackgrounds, withBackgrounds };
