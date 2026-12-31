"use strict";

// The timer's setup as the Timing page keeps it (docs/design/race-control.md, "The timer's setup"):
// for each timer slot, whether it is in use (one giving trouble is set aside, and seats skip it),
// the threshold every race starts it at, and its background, its level with nothing on, with when
// it was measured (`measuredAtMs`: null for a background known without measuring, as the virtual
// LapRF's are, and for one not measured yet); each receiver's gain (null leaves the timer's own);
// and what its type sets for the whole timer, such as FPVGate's `exit` percentage. Race control's source
// holds it, and it is saved per timer through race control's own route, as a settings save restarts the
// source: its levels in the event's profile, for other events to use, and which timer slots are in use, and
// their backgrounds, with the event (levelsIn and keptByEvent).

// What each type of timer's setup holds (docs/design/timing-page.md, 18), its shape: how many
// timer slots and receivers it has, and the fields each timer slot, each receiver and the whole
// timer are set with, as the Timing page draws them, so their ranges are typed only here; and how
// far a reading rises above its timer slot's middle one, while the backgrounds are measured, to be
// a transmitter on or carried past; and how far it stands above its background with its pilot's
// drone on the pads (`seenAbove`, padWatch.js); and `gainMovesBackgrounds` where a change of gain does.
// Its levels' `usualBackground` stands in for one not measured yet where a custom threshold needs it
// (customThresholds.js); one set too low could put a threshold under the true background. A field's
// `initial` is its value until the Timing page sets one, and its `blank` what leaving it blank means,
// null for one that has to be set. One with `options`
// is a choice of them, not a number, and one `forManualLevels` counts only while race control sets the
// levels (`levelsSetBy`, on a timer that can set its own). Every
// timer slot's `threshold` is the driver interface's (docs/design/race-log.md). `levels` are how the Race
// control page's lanes set and draw them (levelsOf).
//
// A LapRF's, the virtual LapRF's too. Its gain runs 0 to 63 (timers/laprf.md). Its thresholds are
// in the race timeline mock-up's range, past anything block 2 needed, and start where block 2's
// captures were taken; the timer's own go to about 3000. Its noise alone strayed at most 37 from
// the mean (block 2d). A threshold is a height above the timer slot's background. The lanes'
// scale takes in the club V1's backgrounds, near 850 to 1000, and passes 1000 to 1700 above them. Its
// `seenAbove` is a guess: the made-up pads stand 480 above, and a drone on the club V1's stood 220
// to 720 above at 2 m, about 260 at 5 m and 12 to 40 at 10 m, all indoors.
const LAPRF_SHAPE = {
  timerSlots: 8,
  receivers: 8,
  timerSlotFields: [{ name: "threshold", label: "Default threshold", lowest: 100, highest: 3000, initial: 800, blank: null }],
  receiverFields: [{ name: "gain", label: "Gain", lowest: 0, highest: 63, initial: null, blank: "Timer's own" }],
  timerFields: [],
  bumpAbove: 100,
  seenAbove: 200,
  levels: { thresholdStep: 50, thresholdAboveBackground: true, signal: { lowest: 700, highest: 2900 }, peakAbove: 120 },
};
// FPVGate's, with the ESP32-C5 receiver, as the test timer reports it: levels 0 to 255, and one
// receiver whose gain runs 0 to 89 (docs/timing-hardware-testing.md). A threshold is its `enter`,
// which the timer takes only above its `exit`, so from 1; `exit` follows it, a percentage below
// set for the whole timer (docs/design/timing-paths.md). The starting `enter` and the
// percentage come from one drone, walked and flown past the test timer (docs/design/
// timing-paths.md). The bump is provisional: quiet readings rose at most 4 above their middle. An `enter` is a level of its own, not a height above the background. Its
// lanes' levels are provisional too: a step of 2, about half the noise; the whole scale, as a
// drone right beside the timer read 235; and a peak 24 above, six times the noise, as the LapRF's 120 is.
// Its `seenAbove` is measured, at gain 30: over a second a timer slot rose at most 2 with no drone of
// its own on, and a drone on the pads 9 to 76 at 2 and 5 m, but at 10 m as little as nothing. Its gain moves its
// backgrounds, where a LapRF's leaves them as they were (docs/timing-hardware-testing.md, stage 2). Its usual background is the
// test timer's.
const FPVGATE_SHAPE = {
  timerSlots: 8,
  receivers: 1,
  timerSlotFields: [{ name: "threshold", label: "Default enter", lowest: 1, highest: 255, initial: 100, blank: null }],
  receiverFields: [{ name: "gain", label: "Gain", lowest: 0, highest: 89, initial: null, blank: "Timer's own" }],
  timerFields: [{ name: "exitBelowPercent", label: "Exit below enter (%)", lowest: 0, highest: 100, initial: 20, blank: null }],
  gainMovesBackgrounds: true,
  bumpAbove: 20,
  seenAbove: 6,
  levels: { thresholdStep: 2, thresholdAboveBackground: false, usualBackground: 34, signal: { lowest: 0, highest: 255 }, peakAbove: 24 },
};
// RotorHazard's receivers', levels 0 to 255 as FPVGate's, an `enter` with its `exit` following it,
// and no gain, as an RX5808 has none to set. All of it is provisional until it has been tried on
// real receivers (docs/timers/rotorhazard.md): the starting levels are the receivers' firmware's
// own, 96 and 80, its usual background is a guess a little over FPVGate's, and the rest is FPVGate's.
const ROTORHAZARD_SHAPE = {
  timerSlots: 8,
  receivers: 8,
  timerSlotFields: [{ name: "threshold", label: "Default enter", lowest: 2, highest: 254, initial: 96, blank: null }],
  receiverFields: [],
  timerFields: [{ name: "exitBelowPercent", label: "Exit below enter (%)", lowest: 0, highest: 100, initial: 16, blank: null }],
  bumpAbove: 20,
  seenAbove: 6,
  levels: { thresholdStep: 2, thresholdAboveBackground: false, usualBackground: 40, signal: { lowest: 0, highest: 255 }, peakAbove: 24 },
};
// NaeTime's, levels 0 to 65535, an `enter` with its `exit` following it, or both set by the timer itself
// as it learns the signal (docs/timers/naetime.md), as it comes. No gain, as its receivers are RX5808s.
// All of it is provisional until it has been tried on a timer: the starting levels are RotorHazard's, of
// the same receiver, carried over to its scale, and the rest goes by its own detection's defaults (a
// drone is on 1000 above the background, and a pass stands at least 5000).
const NAETIME_SHAPE = {
  timerSlots: 8,
  receivers: 8,
  timerSlotFields: [{ name: "threshold", label: "Default enter", lowest: 1, highest: 65535, initial: 12000, blank: null, forManualLevels: true }],
  receiverFields: [],
  timerFields: [
    {
      name: "levelsSetBy",
      label: "Levels",
      options: [
        { value: "timer", label: "Automatic, set by the timer" },
        { value: "race-control", label: "Manual, set here" },
      ],
      initial: "timer",
      blank: null,
    },
    { name: "exitBelowPercent", label: "Exit below enter (%)", lowest: 0, highest: 100, initial: 16, blank: null, forManualLevels: true },
  ],
  bumpAbove: 2000,
  seenAbove: 1000,
  levels: { thresholdStep: 500, thresholdAboveBackground: false, usualBackground: 5000, signal: { lowest: 0, highest: 65535 }, peakAbove: 3000 },
};
// How long "Measure backgrounds" reads for. Over a minute with every transmitter off, a 5-second
// average strayed at most 5 from the minute's on a LapRF (block 2d), and within 0.4 on FPVGate.
const MEASURE_MS = 5000;
// Fewer readings than this means the timer wasn't sending: a LapRF sends 20 a second, the FPVGate
// driver asks for 20, and RotorHazard's receivers give 10.
const FEWEST_READINGS = 25;

const finiteOrNull = (value) => (Number.isFinite(value) ? value : null);
const inRange = (value, { lowest, highest }) => Number.isInteger(value) && value >= lowest && value <= highest;
// Whether `field` can hold `value`: one of its `options`, or a whole number in its range, or null where
// it can be blank.
const holds = (field, value) => (value === null && field.blank !== null) || (field.options ? field.options.some((option) => option.value === value) : inRange(value, field));
const initialValues = (fields) => Object.fromEntries(fields.map(({ name, initial }) => [name, initial]));

// The range a timer slot's threshold takes on a timer of `shape`.
const thresholdsOf = (shape) => {
  const { lowest, highest } = shape.timerSlotFields.find(({ name }) => name === "threshold");
  return { lowest, highest };
};

// Whether a timer with `setup` sets its own levels, so race control has none to send it.
const setsOwnLevels = (setup) => setup?.levelsSetBy === "timer";

// The levels of a timer of `shape`, set up as `setup`, as the Race control page sets and draws them (docs/design/
// race-control.md, "The race timeline"), kept with each race staged on it: the threshold's range,
// the step its control moves in, and whether it is a height above the timer slot's background or
// a level of its own, with the background to take one not measured as, and `automatic` when the timer sets its own; the lanes' signal scale, one for every lane so heights compare; and how far
// above its background a peak stands for the magnet to take it.
function levelsOf(shape, setup) {
  const { thresholdStep, thresholdAboveBackground, usualBackground = null, signal, peakAbove } = shape.levels;
  return { threshold: { ...thresholdsOf(shape), step: thresholdStep, aboveBackground: thresholdAboveBackground, usualBackground, automatic: setsOwnLevels(setup) }, signal, peakAbove };
}

// A setup of `shape` with nothing set: every timer slot in use, with each field's initial value,
// and `backgrounds` (by timer slot) as known without measuring, or none; and every receiver, and
// the whole timer, with theirs.
function blankSetup(shape, { backgrounds = null } = {}) {
  return {
    timerSlots: Array.from({ length: shape.timerSlots }, (_, idx) => ({ inUse: true, ...initialValues(shape.timerSlotFields), background: backgrounds?.[idx] ?? null, measuredAtMs: null })),
    receivers: Array.from({ length: shape.receivers }, () => initialValues(shape.receiverFields)),
    ...initialValues(shape.timerFields),
  };
}

// A setup in the two parts it is kept in: its levels, which a profile has, and what the event keeps.
function levelsIn({ timerSlots, measuredGain: _gain, ...levels }) {
  return { ...levels, timerSlots: timerSlots.map(({ inUse: _inUse, background: _background, measuredAtMs: _at, ...own }) => own) };
}
function keptByEvent({ timerSlots, measuredGain }) {
  return { timerSlots: timerSlots.map(({ inUse, background, measuredAtMs }) => ({ inUse, background, measuredAtMs })), measuredGain };
}

// The setup those make, for normalizeSetup to fill in: either can be missing, as a timer new to an event may have levels in
// its profile, and one new to a profile may have been measured at the event. Null with neither.
function setupFrom(levels, kept) {
  const timerSlots = (levels ?? kept)?.timerSlots?.map((_, idx) => ({ ...levels?.timerSlots?.[idx], ...kept?.timerSlots?.[idx] }));
  return timerSlots ? { ...levels, ...kept, timerSlots } : null;
}

// Whether a timer of `shape` was measured at another gain than it has now, which moves its backgrounds.
const needsMeasuringAgain = ({ receivers, measuredGain }, shape) => Boolean(shape.gainMovesBackgrounds) && measuredGain !== undefined && measuredGain !== receivers[0].gain;

// What an event keeps of its timers (`setups`, by the key each is kept under) for another event, their backgrounds not yet
// measured there. A virtual LapRF knows its own.
function withoutBackgrounds(setups) {
  const unmeasured = ({ measuredGain: _gain, ...setup }) => ({ ...setup, timerSlots: setup.timerSlots.map((timerSlot) => ({ ...timerSlot, background: null, measuredAtMs: null })) });
  return Object.fromEntries(Object.entries(setups).map(([key, setup]) => [key, key.startsWith("virtual") ? setup : unmeasured(setup)]));
}

// The receiver timer slot `timerSlot` listens through (the glossary's "Receiver"): its own, on a
// timer with a receiver for each timer slot, as a LapRF has; the one, on a timer with one
// receiver for them all, as FPVGate has. No other timer is known, so any other is refused.
function receiverOf(setup, timerSlot) {
  if (setup.receivers.length === setup.timerSlots.length) return timerSlot;
  if (setup.receivers.length === 1) return 1;
  throw new Error(`A timer with ${setup.receivers.length} receivers for ${setup.timerSlots.length} timer slots isn't one race control knows`);
}

// Each of `fields` from `stored`, where it holds one the field can, else `otherwise`'s.
const keptValues = (stored, otherwise, fields) => Object.fromEntries(fields.map((field) => [field.name, holds(field, stored?.[field.name]) ? stored[field.name] : otherwise[field.name]]));

// A setup of `shape` read back from the settings, each value kept only if it is one the Timing page
// could have saved, else `fallback`'s; `fallback` whole for anything that isn't a setup.
function normalizeSetup(stored, fallback, shape) {
  if (!Array.isArray(stored?.timerSlots) || stored.timerSlots.length !== fallback.timerSlots.length) return fallback;
  const receivers = Array.isArray(stored.receivers) && stored.receivers.length === fallback.receivers.length ? stored.receivers : fallback.receivers;
  return {
    timerSlots: stored.timerSlots.map((timerSlot, idx) => ({
      inUse: typeof timerSlot?.inUse === "boolean" ? timerSlot.inUse : fallback.timerSlots[idx].inUse,
      ...keptValues(timerSlot, fallback.timerSlots[idx], shape.timerSlotFields),
      background: timerSlot?.background === undefined ? fallback.timerSlots[idx].background : finiteOrNull(timerSlot.background),
      measuredAtMs: finiteOrNull(timerSlot?.measuredAtMs),
    })),
    receivers: receivers.map((receiver, idx) => keptValues(receiver, fallback.receivers[idx], shape.receiverFields)),
    ...keptValues(stored, fallback, shape.timerFields),
    ...(stored.measuredGain === undefined ? {} : { measuredGain: finiteOrNull(stored.measuredGain) }),
  };
}

// What `field` takes, as an error says it.
const takes = (field) => (field.options ? `one of ${field.options.map(({ value }) => value).join(", ")}` : `a whole number from ${field.lowest} to ${field.highest}`);

// Each of `fields` as the Timing page sent it in `sent`: a blank (empty or null) as null where the
// field can be left blank, the rest as one of its options or a whole number in its range. Throws on any
// other, naming `whose` it is ("Timer slot 3's") and the field.
function editedValues(sent, fields, whose) {
  return Object.fromEntries(
    fields.map((field) => {
      const typed = sent?.[field.name];
      const value = typed === null || typed === undefined || typed === "" ? null : field.options ? typed : Number(typed);
      if (!holds(field, value)) {
        const orBlank = field.blank === null ? "" : `, or blank for the ${field.blank.toLowerCase()}`;
        throw new Error(`${whose} ${field.label.toLowerCase()} must be ${takes(field)}${orBlank}`);
      }
      return [field.name, value];
    })
  );
}

// `setup`, of `shape`, with the Timing page's `edit` ({ timerSlots: [{ inUse, threshold }],
// receivers: [{ gain }] }, each list first first, and the whole timer's fields beside them): a
// blank or null gain leaves the timer's own. Throws on a value the timer can't take, naming the
// timer slot or receiver, and when no timer slot is left in use.
function editedSetup(setup, edit, shape) {
  if (!Array.isArray(edit?.timerSlots) || edit.timerSlots.length !== setup.timerSlots.length) throw new Error(`The timer's setup needs all ${setup.timerSlots.length} timer slots`);
  if (!Array.isArray(edit?.receivers) || edit.receivers.length !== setup.receivers.length) {
    throw new Error(`The timer's setup needs a gain, or a blank, for ${setup.receivers.length === 1 ? "its receiver" : `each of its ${setup.receivers.length} receivers`}`);
  }
  const timerSlots = setup.timerSlots.map((timerSlot, idx) => {
    const sent = edit.timerSlots[idx];
    if (typeof sent?.inUse !== "boolean") throw new Error(`Timer slot ${idx + 1} has to be in use or not`);
    return { ...timerSlot, inUse: sent.inUse, ...editedValues(sent, shape.timerSlotFields, `Timer slot ${idx + 1}'s`) };
  });
  const receivers = setup.receivers.map((receiver, idx) => ({ ...receiver, ...editedValues(edit.receivers[idx], shape.receiverFields, `Receiver ${idx + 1}'s`) }));
  if (!timerSlots.some((timerSlot) => timerSlot.inUse)) throw new Error("At least one timer slot has to be in use");
  return { ...setup, timerSlots, receivers, ...editedValues(edit, shape.timerFields, "The timer's") };
}

// The timer slots in use, in order, seat n of a race taking the nth: each with its default threshold, and
// its gain (its receiver's) and background, null where the timer's own, or not known.
const timerSlotsInUse = (setup) =>
  setup.timerSlots.flatMap(({ inUse, threshold, background }, idx) => {
    const timerSlot = idx + 1;
    return inUse ? [{ timerSlot, threshold, gain: setup.receivers[receiverOf(setup, timerSlot) - 1].gain ?? null, background }] : [];
  });

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// Each timer slot's background from `readings` (every timer slot's level, timer slot 1 first, as
// the signal lines carry them) on a timer of `shape`: the middle of its readings. Throws when too
// few came to measure, or when any timer slot rose by more than the shape's bump, naming them: a
// transmitter rising and falling is caught, but one left on steadily isn't, which is why the
// button says to switch them all off. Null for a timer slot with too few levels of its own, as a
// RotorHazard timer with four receivers sends none for the other four.
function measuredBackgrounds(readings, shape) {
  if (readings.length < FEWEST_READINGS) throw new Error("Lapstream didn't hear enough from the timer to measure. Check that it's connected, and measure again.");
  const levels = Array.from({ length: shape.timerSlots }, (_, idx) => readings.map((reading) => reading[idx]).filter((level) => level !== null));
  const middles = levels.map((read) => (read.length < FEWEST_READINGS ? null : median(read)));
  const bumped = middles.map((middle, idx) => (middle !== null && Math.max(...levels[idx]) - middle > shape.bumpAbove ? idx + 1 : null)).filter((timerSlot) => timerSlot !== null);
  if (bumped.length) {
    const which = bumped.length === 1 ? `timer slot ${bumped[0]}` : `timer slots ${bumped.slice(0, -1).join(", ")} and ${bumped.at(-1)}`;
    throw new Error(`A drone seems to be switched on, because the signal rose on ${which}. Switch off every drone, and measure again.`);
  }
  return middles.map((middle) => (middle === null ? null : Math.round(middle)));
}

// `setup`, of `shape`, with `backgrounds` (by timer slot) measured at `atMs`, and the gain they were measured at where it moves
// them.
const withBackgrounds = (setup, backgrounds, atMs, shape) => ({
  ...setup,
  ...(shape.gainMovesBackgrounds ? { measuredGain: setup.receivers[0].gain } : {}),
  timerSlots: setup.timerSlots.map((timerSlot, idx) => ({ ...timerSlot, background: backgrounds[idx], measuredAtMs: backgrounds[idx] === null ? null : atMs })),
});

module.exports = { LAPRF_SHAPE, FPVGATE_SHAPE, ROTORHAZARD_SHAPE, NAETIME_SHAPE, MEASURE_MS, levelsOf, blankSetup, levelsIn, keptByEvent, setupFrom, needsMeasuringAgain, withoutBackgrounds, receiverOf, normalizeSetup, editedSetup, timerSlotsInUse, measuredBackgrounds, withBackgrounds };
