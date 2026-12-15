"use strict";

// The timer's setup as the Timing page keeps it (docs/design/race-control.md, "The timer's setup"):
// whether each receiver is in use (one giving trouble is set aside, and seats skip it), its gain
// (null leaves the timer's own), the threshold every race starts it at, and its background, its
// level with nothing on, with when it was measured (`measuredAtMs`: null for a background known
// without measuring, as the virtual LapRF's are, and for one not measured yet). Race control's
// source holds it, and it is saved per timer in the settings through race control's own route, as a
// settings save restarts the source.

const RECEIVERS = 8;
// The threshold a receiver starts every race at until the Timing page sets one. Block 2's captures
// were taken at it.
const DEFAULT_THRESHOLD = 800;
// A LapRF's gain runs 0 to 63 (ideas/laprf.md). Its thresholds, a default here or the race
// director's for one race (raceControl.js), are whole numbers in the race timeline mock-up's
// range, past anything block 2 needed; the timer's own goes to about 3000.
const GAINS = { lowest: 0, highest: 63 };
const THRESHOLDS = { lowest: 100, highest: 3000 };
// What a LapRF's receivers are set with, the virtual LapRF's too, as the Timing page draws them
// (docs/design/timing-page.md, 18), so their ranges are typed only here. `blank` is what leaving
// one blank means, null for one that has to be set.
const LAPRF_RECEIVER_FIELDS = [
  { name: "gain", label: "Gain", ...GAINS, blank: "Timer's own" },
  { name: "threshold", label: "Default threshold", ...THRESHOLDS, blank: null },
];
// How long "Measure backgrounds" reads for. Over a minute with every transmitter off, a 5-second
// average strayed at most 5 from the minute's (block 2d).
const MEASURE_MS = 5000;
// A reading this far above a receiver's middle one is a bump: a transmitter on, or carried past.
// Noise alone strayed at most 37 from the mean (block 2d).
const BUMP_ABOVE = 100;
// Fewer readings than this means the timer wasn't sending: a LapRF sends 20 a second.
const FEWEST_READINGS = 40;

const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);
const inRange = (value, { lowest, highest }) => Number.isInteger(value) && value >= lowest && value <= highest;

// A setup with nothing set: every receiver in use at the timer's own gain, every race at the
// default threshold, and `backgrounds` (by receiver) as known without measuring, or none.
function blankSetup({ backgrounds = null } = {}) {
  return {
    receivers: Array.from({ length: RECEIVERS }, (_, idx) => ({ inUse: true, gain: null, threshold: DEFAULT_THRESHOLD, background: backgrounds?.[idx] ?? null, measuredAtMs: null })),
  };
}

// A setup read back from the settings, each value kept only if it is one the Timing page could have
// saved, else `fallback`'s; `fallback` whole for anything that isn't a setup.
function normalizeSetup(stored, fallback) {
  if (!Array.isArray(stored?.receivers) || stored.receivers.length !== RECEIVERS) return fallback;
  return {
    receivers: stored.receivers.map((receiver, idx) => {
      const otherwise = fallback.receivers[idx];
      return {
        inUse: typeof receiver?.inUse === "boolean" ? receiver.inUse : otherwise.inUse,
        gain: receiver?.gain === null || inRange(receiver?.gain, GAINS) ? receiver.gain : otherwise.gain,
        threshold: inRange(receiver?.threshold, THRESHOLDS) ? receiver.threshold : otherwise.threshold,
        background: finiteOrNull(receiver?.background),
        measuredAtMs: finiteOrNull(receiver?.measuredAtMs),
      };
    }),
  };
}

// `setup` with the Timing page's `edit` ({ receivers: [{ inUse, gain, threshold }], receiver 1
// first}): a blank or null gain leaves the timer's own. Throws on a value the timer can't take,
// naming the receiver, and when no receiver is left in use.
function editedSetup(setup, edit) {
  if (!Array.isArray(edit?.receivers) || edit.receivers.length !== RECEIVERS) throw new Error(`The timer's setup needs all ${RECEIVERS} receivers`);
  const receivers = setup.receivers.map((receiver, idx) => {
    const { inUse, gain, threshold } = edit.receivers[idx] ?? {};
    const blankGain = gain === null || gain === undefined || gain === "";
    if (typeof inUse !== "boolean") throw new Error(`Receiver ${idx + 1} has to be in use or not`);
    if (!blankGain && !inRange(Number(gain), GAINS)) {
      throw new Error(`Receiver ${idx + 1}'s gain must be a whole number from ${GAINS.lowest} to ${GAINS.highest}, or blank for the timer's own`);
    }
    if (!inRange(Number(threshold), THRESHOLDS)) throw new Error(`Receiver ${idx + 1}'s threshold must be a whole number from ${THRESHOLDS.lowest} to ${THRESHOLDS.highest}`);
    return { ...receiver, inUse, gain: blankGain ? null : Number(gain), threshold: Number(threshold) };
  });
  if (!receivers.some((receiver) => receiver.inUse)) throw new Error("At least one receiver has to be in use");
  return { receivers };
}

// The receivers in use, in order: seat n of a race takes the nth.
const inUseReceivers = (setup) => setup.receivers.flatMap((receiver, idx) => (receiver.inUse ? [idx + 1] : []));

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// Each receiver's background from `readings` (every receiver's level, receiver 1 first, as the
// signal lines carry them): the middle of its readings. Throws when too few came to measure, or
// when any receiver rose by more than a bump, naming them: a transmitter rising and falling is
// caught, but one left on steadily isn't, which is why the button says to switch them all off.
function measuredBackgrounds(readings) {
  if (readings.length < FEWEST_READINGS) throw new Error("The timer sent too little signal to measure: check it's connected, and measure again");
  const levels = Array.from({ length: RECEIVERS }, (_, idx) => readings.map((reading) => reading[idx]));
  const middles = levels.map(median);
  const bumped = middles.map((middle, idx) => (Math.max(...levels[idx]) - middle > BUMP_ABOVE ? idx + 1 : null)).filter((receiver) => receiver !== null);
  if (bumped.length) {
    const which = bumped.length === 1 ? `receiver ${bumped[0]}` : `receivers ${bumped.slice(0, -1).join(", ")} and ${bumped.at(-1)}`;
    throw new Error(`A transmitter seems to be on: ${which} rose while measuring. Switch every video transmitter off, and measure again.`);
  }
  return middles.map(Math.round);
}

// `setup` with `backgrounds` (by receiver) measured at `atMs`.
const withBackgrounds = (setup, backgrounds, atMs) => ({
  receivers: setup.receivers.map((receiver, idx) => ({ ...receiver, background: backgrounds[idx], measuredAtMs: atMs })),
});

module.exports = { DEFAULT_THRESHOLD, THRESHOLDS, LAPRF_RECEIVER_FIELDS, MEASURE_MS, blankSetup, normalizeSetup, editedSetup, inUseReceivers, measuredBackgrounds, withBackgrounds };
