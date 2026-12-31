const test = require("node:test");
const assert = require("node:assert");
const { LAPRF_SHAPE, FPVGATE_SHAPE, ROTORHAZARD_SHAPE, NAETIME_SHAPE, blankSetup, receiverOf, normalizeSetup, editedSetup, levelsOf, timerSlotsInUse, measuredBackgrounds, withBackgrounds } = require("../services/timing/timerSetup");

// The timer's setup as the Timing page keeps it (docs/design/race-control.md, "The timer's
// setup"): each timer slot's default threshold and background, each receiver's gain, and what is
// set for the whole timer, each in its type's shape; the Timing page's edits to it, checked; and a
// background measured as the middle of a few seconds' readings, refused when a transmitter rises
// meanwhile.

const BACKGROUNDS = [837, 962, 925, 899, 853, 966, 1008, 948];
const eight = (value) => Array.from({ length: 8 }, () => ({ ...value }));
const edit = (timerSlots, receivers = eight({ gain: "" })) => ({ timerSlots, receivers });
// Each type's first timer slot field, its threshold.
const [LAPRF_THRESHOLD] = LAPRF_SHAPE.timerSlotFields;
const [FPVGATE_ENTER] = FPVGATE_SHAPE.timerSlotFields;
const [EXIT_BELOW] = FPVGATE_SHAPE.timerFields;
// `count` readings at `backgrounds`, with `noise` alternately above and below them.
const quiet = (count, noise = 10, backgrounds = BACKGROUNDS) => Array.from({ length: count }, (_, idx) => backgrounds.map((level) => level + (idx % 2 ? noise : -noise)));

test("with nothing set, every timer slot is in use and starts each race at the default threshold, and every receiver is at the timer's own gain", () => {
  const blank = blankSetup(LAPRF_SHAPE);
  assert.strictEqual(blank.timerSlots.length, 8);
  assert.deepStrictEqual(blank.timerSlots[0], { inUse: true, threshold: LAPRF_THRESHOLD.initial, background: null, measuredAtMs: null });
  assert.deepStrictEqual(blank.receivers, eight({ gain: null }), "a LapRF's receiver for each timer slot");
  assert.deepStrictEqual(blankSetup(LAPRF_SHAPE, { backgrounds: BACKGROUNDS }).timerSlots.map((timerSlot) => timerSlot.background), BACKGROUNDS, "a virtual LapRF's own, known without measuring");
});

test("FPVGate's setup with nothing set has one receiver, every enter inside its own levels, and its exit percentage", () => {
  const blank = blankSetup(FPVGATE_SHAPE);
  assert.strictEqual(blank.timerSlots.length, 8);
  assert.deepStrictEqual(blank.receivers, [{ gain: null }], "one receiver for every timer slot, at the timer's own gain");
  assert.ok(
    blank.timerSlots.every(({ threshold }) => threshold === FPVGATE_ENTER.initial && threshold <= FPVGATE_ENTER.highest),
    "each timer slot starts at FPVGate's own enter"
  );
  assert.ok(FPVGATE_ENTER.lowest < LAPRF_THRESHOLD.lowest, "and can go below a LapRF's range");
  assert.strictEqual(blank.exitBelowPercent, EXIT_BELOW.initial);
  assert.strictEqual("exitBelowPercent" in blankSetup(LAPRF_SHAPE), false, "a LapRF has nothing set for the whole timer");
});

test("a timer slot listens through its own receiver on a LapRF, and through the one on a timer with one", () => {
  const laprf = blankSetup(LAPRF_SHAPE);
  assert.deepStrictEqual(
    [1, 5, 8].map((timerSlot) => receiverOf(laprf, timerSlot)),
    [1, 5, 8]
  );
  const oneReceiver = blankSetup(FPVGATE_SHAPE);
  assert.deepStrictEqual(
    [1, 5, 8].map((timerSlot) => receiverOf(oneReceiver, timerSlot)),
    [1, 1, 1]
  );
  assert.throws(() => receiverOf({ ...laprf, receivers: eight({ gain: null }).slice(0, 4) }, 1), /isn't one race control knows/);
});

test("a setup read back keeps only what the Dashboard could have saved", () => {
  const fallback = blankSetup(LAPRF_SHAPE, { backgrounds: BACKGROUNDS });
  assert.strictEqual(normalizeSetup(null, fallback, LAPRF_SHAPE), fallback, "none saved yet");
  assert.strictEqual(normalizeSetup({ timerSlots: [], receivers: fallback.receivers }, fallback, LAPRF_SHAPE), fallback, "not eight receivers");
  const stored = { timerSlots: eight({ inUse: false, threshold: 900, background: 840, measuredAtMs: 1000 }), receivers: eight({ gain: 47 }) };
  stored.timerSlots[1] = { inUse: "no", threshold: -5, background: "loud", measuredAtMs: null };
  stored.receivers[1] = { gain: 99 };
  const read = normalizeSetup(stored, fallback, LAPRF_SHAPE);
  assert.deepStrictEqual(read.timerSlots[0], { inUse: false, threshold: 900, background: 840, measuredAtMs: 1000 });
  assert.deepStrictEqual(read.receivers[0], { gain: 47 });
  assert.deepStrictEqual(read.timerSlots[1], { inUse: true, threshold: LAPRF_THRESHOLD.initial, background: null, measuredAtMs: null }, "each bad value falls back");
  assert.deepStrictEqual(read.receivers[1], { gain: null }, "a bad gain falls back");
  const noGains = normalizeSetup({ timerSlots: stored.timerSlots }, fallback, LAPRF_SHAPE);
  assert.deepStrictEqual([noGains.timerSlots[0], noGains.receivers], [read.timerSlots[0], fallback.receivers], "the timer slots kept without the gains");
});

test("an FPVGate setup read back is checked against FPVGate's levels, its exit percentage with it", () => {
  const fallback = blankSetup(FPVGATE_SHAPE);
  const stored = { timerSlots: eight({ inUse: true, threshold: 60 }), receivers: [{ gain: 75 }], exitBelowPercent: 8 };
  stored.timerSlots[1].threshold = 300;
  const read = normalizeSetup(stored, fallback, FPVGATE_SHAPE);
  assert.deepStrictEqual([read.timerSlots[0].threshold, read.receivers, read.exitBelowPercent], [60, [{ gain: 75 }], 8], "each one FPVGate takes, a LapRF or not");
  assert.strictEqual(read.timerSlots[1].threshold, FPVGATE_ENTER.initial, "an enter past its levels falls back");
  assert.strictEqual(normalizeSetup({ ...stored, exitBelowPercent: "lots" }, fallback, FPVGATE_SHAPE).exitBelowPercent, EXIT_BELOW.initial, "so does a bad percentage");
  assert.deepStrictEqual(normalizeSetup({ ...stored, receivers: eight({ gain: 40 }) }, fallback, FPVGATE_SHAPE).receivers, fallback.receivers, "not its one receiver");
});

test("the Timing page's edit sets each timer slot in use or not and its threshold, and each receiver's gain, keeping the backgrounds, and a value the timer can't take is refused naming its timer slot or receiver", () => {
  const setup = withBackgrounds(blankSetup(LAPRF_SHAPE), BACKGROUNDS, 5000, LAPRF_SHAPE);
  const edits = eight({ inUse: true, threshold: "1100" });
  edits[2].inUse = false;
  const edited = editedSetup(setup, edit(edits), LAPRF_SHAPE);
  assert.deepStrictEqual(edited.timerSlots[0], { inUse: true, threshold: 1100, background: 837, measuredAtMs: 5000 });
  assert.deepStrictEqual(edited.receivers[0], { gain: null }, "a blank gain leaves the timer's own");
  assert.deepStrictEqual(timerSlotsInUse(edited).map((slot) => slot.timerSlot), [1, 2, 4, 5, 6, 7, 8], "timer slot 3 set aside");
  assert.throws(() => editedSetup(setup, edit(eight({ inUse: false, threshold: 800 })), LAPRF_SHAPE), /At least one timer slot has to be in use/);
  assert.throws(() => editedSetup(setup, edit(eight({ threshold: 800 })), LAPRF_SHAPE), /has to be in use or not/);
  const inUse = eight({ inUse: true, threshold: 800 });
  const gains = eight({ gain: 40 });
  assert.deepStrictEqual(editedSetup(setup, edit(inUse, gains), LAPRF_SHAPE).receivers, gains.map(({ gain }) => ({ gain })));
  gains[2].gain = 64;
  assert.throws(() => editedSetup(setup, edit(inUse, gains), LAPRF_SHAPE), /Receiver 3's gain must be a whole number from 0 to 63, or blank for the timer's own/);
  gains[2] = { gain: 1.5 };
  assert.throws(() => editedSetup(setup, edit(inUse, gains), LAPRF_SHAPE), /Receiver 3's gain/);
  const thresholds = eight({ inUse: true, threshold: 800 });
  thresholds[7].threshold = 4000;
  assert.throws(() => editedSetup(setup, edit(thresholds), LAPRF_SHAPE), /Timer slot 8's default threshold must be a whole number from 100 to 3000/);
  thresholds[7].threshold = 50;
  assert.throws(() => editedSetup(setup, edit(thresholds), LAPRF_SHAPE), /Timer slot 8's default threshold/, "below what the race director could send");
  assert.throws(() => editedSetup(setup, edit(eight({ inUse: true }).slice(0, 4)), LAPRF_SHAPE), /all 8 timer slots/);
  assert.throws(() => editedSetup(setup, { timerSlots: inUse }, LAPRF_SHAPE), /a gain, or a blank, for each of its 8 receivers/);
});

test("an FPVGate edit takes its one receiver's gain and its exit percentage, against FPVGate's levels", () => {
  const setup = blankSetup(FPVGATE_SHAPE);
  const enters = eight({ inUse: true, threshold: 60 });
  const edited = editedSetup(setup, { timerSlots: enters, receivers: [{ gain: "45" }], exitBelowPercent: "8" }, FPVGATE_SHAPE);
  assert.deepStrictEqual([edited.timerSlots[0].threshold, edited.receivers, edited.exitBelowPercent], [60, [{ gain: 45 }], 8]);
  assert.throws(() => editedSetup(setup, { timerSlots: enters, receivers: [{ gain: 45 }] }, FPVGATE_SHAPE), /The timer's exit below enter \(%\) must be a whole number/, "the percentage can't be left out");
  assert.throws(() => editedSetup(setup, { timerSlots: enters, receivers: eight({ gain: 45 }), exitBelowPercent: 5 }, FPVGATE_SHAPE), /a gain, or a blank, for its receiver/);
  enters[0].threshold = FPVGATE_ENTER.highest + 1;
  assert.throws(() => editedSetup(setup, { timerSlots: enters, receivers: [{ gain: 45 }], exitBelowPercent: 5 }, FPVGATE_SHAPE), /Timer slot 1's default enter must be a whole number from 1 to 255/);
});

test("a NaeTime setup keeps who sets its levels, automatic as it comes, and takes only a choice it has", () => {
  const blank = blankSetup(NAETIME_SHAPE);
  assert.strictEqual(blank.levelsSetBy, "timer");
  const sent = (levelsSetBy) => ({ timerSlots: blank.timerSlots, receivers: blank.receivers, exitBelowPercent: 16, levelsSetBy });
  const manual = editedSetup(blank, sent("race-control"), NAETIME_SHAPE);
  assert.strictEqual(manual.levelsSetBy, "race-control");
  assert.throws(() => editedSetup(blank, sent("nobody"), NAETIME_SHAPE), /The timer's levels must be one of timer, race-control/);
  assert.throws(() => editedSetup(blank, sent(undefined), NAETIME_SHAPE), /The timer's levels/);
  assert.strictEqual(normalizeSetup(manual, blank, NAETIME_SHAPE).levelsSetBy, "race-control", "read back as saved");
  assert.strictEqual(normalizeSetup({ ...manual, levelsSetBy: "nobody" }, blank, NAETIME_SHAPE).levelsSetBy, "timer");
  assert.deepStrictEqual(
    [levelsOf(NAETIME_SHAPE, blank), levelsOf(NAETIME_SHAPE, manual), levelsOf(FPVGATE_SHAPE, blankSetup(FPVGATE_SHAPE))].map(({ threshold }) => threshold.automatic),
    [true, false, false]
  );
});

test("the fields the Timing page draws each type's timer slots, receivers and whole timer with take what an edit takes, and no more", () => {
  const covered = [];
  for (const shape of [LAPRF_SHAPE, FPVGATE_SHAPE]) {
    const setup = blankSetup(shape);
    const typed = (fields, entry) => Object.fromEntries(fields.map(({ name }) => [name, entry[name]]));
    const sent = {
      timerSlots: setup.timerSlots.map((timerSlot) => ({ inUse: true, ...typed(shape.timerSlotFields, timerSlot) })),
      receivers: setup.receivers.map((receiver) => typed(shape.receiverFields, receiver)),
      ...typed(shape.timerFields, setup),
    };
    const cases = [
      ...shape.timerSlotFields.map((field) => ({ field, withValue: (value) => ({ ...sent, timerSlots: sent.timerSlots.map((one) => ({ ...one, [field.name]: value })) }) })),
      ...shape.receiverFields.map((field) => ({ field, withValue: (value) => ({ ...sent, receivers: sent.receivers.map((one) => ({ ...one, [field.name]: value })) }) })),
      ...shape.timerFields.map((field) => ({ field, withValue: (value) => ({ ...sent, [field.name]: value }) })),
    ];
    for (const { field, withValue } of cases) {
      const { name, lowest, highest, initial, blank } = field;
      assert.doesNotThrow(() => editedSetup(setup, withValue(initial), shape), `${name} at its initial value`);
      assert.doesNotThrow(() => editedSetup(setup, withValue(lowest), shape), `${name} at its lowest`);
      assert.doesNotThrow(() => editedSetup(setup, withValue(highest), shape), `${name} at its highest`);
      assert.throws(() => editedSetup(setup, withValue(lowest - 1), shape), `${name} below its lowest`);
      assert.throws(() => editedSetup(setup, withValue(highest + 1), shape), `${name} above its highest`);
      if (blank === null) assert.throws(() => editedSetup(setup, withValue(null), shape), `${name} can't be left blank`);
      else assert.doesNotThrow(() => editedSetup(setup, withValue(null), shape), `${name} left blank`);
    }
    covered.push(cases.map(({ field }) => field.name).sort());
  }
  assert.deepStrictEqual(covered, [
    ["gain", "threshold"],
    ["exitBelowPercent", "gain", "threshold"],
  ]);
});

test("a background is the middle of its timer slot's readings", () => {
  const readings = quiet(100);
  readings[50] = BACKGROUNDS.map((level) => level + 60);
  assert.deepStrictEqual(measuredBackgrounds(readings, LAPRF_SHAPE), BACKGROUNDS.map((level) => level + 10), "noise and one stray reading don't move it");
});

test("a measurement with a transmitter rising in it is refused, naming the timer slots, and one with too little signal too", () => {
  const readings = quiet(100);
  for (let idx = 60; idx < 70; idx += 1) {
    readings[idx][1] += 600;
    readings[idx][4] += 400;
  }
  assert.throws(() => measuredBackgrounds(readings, LAPRF_SHAPE), /rose on timer slots 2 and 5\. Switch off every drone/);
  readings[65][6] += 300;
  assert.throws(() => measuredBackgrounds(readings, LAPRF_SHAPE), /rose on timer slots 2, 5 and 7\./);
  assert.throws(() => measuredBackgrounds(quiet(20), LAPRF_SHAPE), /didn't hear enough from the timer/, "a second's readings from a LapRF");
});

test("a timer slot with no receiver answering has no background, and the others are still measured", () => {
  const readings = quiet(50, 1, [31, 32, 33, 34, 0, 0, 0, 0]).map((levels) => levels.map((level, idx) => (idx < 4 ? level : null)));
  const backgrounds = measuredBackgrounds(readings, ROTORHAZARD_SHAPE);
  assert.deepStrictEqual(backgrounds, [32, 33, 34, 35, null, null, null, null]);
  const { timerSlots } = withBackgrounds(blankSetup(ROTORHAZARD_SHAPE), backgrounds, 1000, ROTORHAZARD_SHAPE);
  assert.deepStrictEqual([timerSlots[3].measuredAtMs, timerSlots[4].measuredAtMs], [1000, null]);
});

test("on FPVGate's levels, a rise a LapRF's noise would hide is a transmitter", () => {
  // As the test timer's quiet readings were: backgrounds in the low 30s, each wandering by 3.
  const backgrounds = [33, 32, 34, 33, 35, 31, 33, 34];
  const readings = quiet(100, 3, backgrounds);
  assert.deepStrictEqual(measuredBackgrounds(readings, FPVGATE_SHAPE), backgrounds.map((level) => level + 3), "its noise alone is no transmitter");
  const rise = FPVGATE_SHAPE.bumpAbove + 5;
  assert.ok(rise < LAPRF_SHAPE.bumpAbove);
  for (let idx = 60; idx < 70; idx += 1) readings[idx][3] += rise;
  assert.throws(() => measuredBackgrounds(readings, FPVGATE_SHAPE), /rose on timer slot 4/);
  assert.doesNotThrow(() => measuredBackgrounds(readings, LAPRF_SHAPE), "a LapRF would take it for noise");
});
