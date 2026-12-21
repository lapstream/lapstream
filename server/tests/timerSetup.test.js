const test = require("node:test");
const assert = require("node:assert");
const { DEFAULT_THRESHOLD, LAPRF_RECEIVER_FIELDS, LAPRF_TIMER_SLOT_FIELDS, blankSetup, receiverOf, normalizeSetup, editedSetup, inUseTimerSlots, measuredBackgrounds, withBackgrounds } = require("../services/timing/timerSetup");

// The timer's setup as the Timing page keeps it (docs/design/race-control.md, "The timer's
// setup"): each timer slot's default threshold and background, and each receiver's gain; the
// Timing page's edits to it, checked; and a background measured as the middle of a few seconds'
// readings, refused when a transmitter rises meanwhile.

const BACKGROUNDS = [837, 962, 925, 899, 853, 966, 1008, 948];
const eight = (value) => Array.from({ length: 8 }, () => ({ ...value }));
const edit = (timerSlots, receivers = eight({ gain: "" })) => ({ timerSlots, receivers });
// `count` readings at the backgrounds, with `noise` alternately above and below them.
const quiet = (count, noise = 10) => Array.from({ length: count }, (_, idx) => BACKGROUNDS.map((level) => level + (idx % 2 ? noise : -noise)));

test("with nothing set, every timer slot is in use and starts each race at the default threshold, and every receiver is at the timer's own gain", () => {
  const blank = blankSetup();
  assert.strictEqual(blank.timerSlots.length, 8);
  assert.deepStrictEqual(blank.timerSlots[0], { inUse: true, threshold: DEFAULT_THRESHOLD, background: null, measuredAtMs: null });
  assert.deepStrictEqual(blank.receivers, eight({ gain: null }), "a LapRF's receiver for each timer slot");
  assert.deepStrictEqual(blankSetup({ backgrounds: BACKGROUNDS }).timerSlots.map((timerSlot) => timerSlot.background), BACKGROUNDS, "a virtual LapRF's own, known without measuring");
});

test("a timer slot listens through its own receiver on a LapRF, and through the one on a timer with one", () => {
  const laprf = blankSetup();
  assert.deepStrictEqual(
    [1, 5, 8].map((timerSlot) => receiverOf(laprf, timerSlot)),
    [1, 5, 8]
  );
  const oneReceiver = { ...laprf, receivers: [{ gain: null }] };
  assert.deepStrictEqual(
    [1, 5, 8].map((timerSlot) => receiverOf(oneReceiver, timerSlot)),
    [1, 1, 1]
  );
  assert.throws(() => receiverOf({ ...laprf, receivers: eight({ gain: null }).slice(0, 4) }, 1), /isn't one race control knows/);
});

test("a setup read back keeps only what the Dashboard could have saved", () => {
  const fallback = blankSetup({ backgrounds: BACKGROUNDS });
  assert.strictEqual(normalizeSetup(null, fallback), fallback, "none saved yet");
  assert.strictEqual(normalizeSetup({ timerSlots: [], receivers: fallback.receivers }, fallback), fallback, "not eight receivers");
  const stored = { timerSlots: eight({ inUse: false, threshold: 900, background: 840, measuredAtMs: 1000 }), receivers: eight({ gain: 47 }) };
  stored.timerSlots[1] = { inUse: "no", threshold: -5, background: "loud", measuredAtMs: null };
  stored.receivers[1] = { gain: 99 };
  const read = normalizeSetup(stored, fallback);
  assert.deepStrictEqual(read.timerSlots[0], { inUse: false, threshold: 900, background: 840, measuredAtMs: 1000 });
  assert.deepStrictEqual(read.receivers[0], { gain: 47 });
  assert.deepStrictEqual(read.timerSlots[1], { inUse: true, threshold: DEFAULT_THRESHOLD, background: null, measuredAtMs: null }, "each bad value falls back");
  assert.deepStrictEqual(read.receivers[1], { gain: null }, "a bad gain falls back");
  const noGains = normalizeSetup({ timerSlots: stored.timerSlots }, fallback);
  assert.deepStrictEqual([noGains.timerSlots[0], noGains.receivers], [read.timerSlots[0], fallback.receivers], "the timer slots kept without the gains");
});

test("the Timing page's edit sets each timer slot in use or not and its threshold, and each receiver's gain, keeping the backgrounds, and a value the timer can't take is refused naming its timer slot or receiver", () => {
  const setup = withBackgrounds(blankSetup(), BACKGROUNDS, 5000);
  const edits = eight({ inUse: true, threshold: "1100" });
  edits[2].inUse = false;
  const edited = editedSetup(setup, edit(edits));
  assert.deepStrictEqual(edited.timerSlots[0], { inUse: true, threshold: 1100, background: 837, measuredAtMs: 5000 });
  assert.deepStrictEqual(edited.receivers[0], { gain: null }, "a blank gain leaves the timer's own");
  assert.deepStrictEqual(inUseTimerSlots(edited), [1, 2, 4, 5, 6, 7, 8], "timer slot 3 set aside");
  assert.throws(() => editedSetup(setup, edit(eight({ inUse: false, threshold: 800 }))), /At least one timer slot has to be in use/);
  assert.throws(() => editedSetup(setup, edit(eight({ threshold: 800 }))), /has to be in use or not/);
  const inUse = eight({ inUse: true, threshold: 800 });
  const gains = eight({ gain: 40 });
  assert.deepStrictEqual(editedSetup(setup, edit(inUse, gains)).receivers, gains.map(({ gain }) => ({ gain })));
  gains[2].gain = 64;
  assert.throws(() => editedSetup(setup, edit(inUse, gains)), /Receiver 3's gain must be a whole number from 0 to 63/);
  gains[2] = { gain: 1.5 };
  assert.throws(() => editedSetup(setup, edit(inUse, gains)), /Receiver 3's gain/);
  const thresholds = eight({ inUse: true, threshold: 800 });
  thresholds[7].threshold = 4000;
  assert.throws(() => editedSetup(setup, edit(thresholds)), /Timer slot 8's threshold must be a whole number from 100 to 3000/);
  thresholds[7].threshold = 50;
  assert.throws(() => editedSetup(setup, edit(thresholds)), /Timer slot 8's threshold/, "below what the race director could send");
  assert.throws(() => editedSetup(setup, edit(eight({ inUse: true }).slice(0, 4))), /all 8 timer slots/);
  assert.throws(() => editedSetup(setup, { timerSlots: inUse }), /a gain, or a blank, for each of its 8 receivers/);
});

test("the fields the Timing page draws a LapRF's timer slots with take what an edit takes, and no more", () => {
  const setup = blankSetup();
  const timerSlots = eight({ inUse: true, threshold: DEFAULT_THRESHOLD });
  const receivers = eight({ gain: null });
  const cases = [
    ...LAPRF_TIMER_SLOT_FIELDS.map((field) => ({ field, withValue: (value) => edit(timerSlots.map((one) => ({ ...one, [field.name]: value })), receivers) })),
    ...LAPRF_RECEIVER_FIELDS.map((field) => ({ field, withValue: (value) => edit(timerSlots, receivers.map((one) => ({ ...one, [field.name]: value }))) })),
  ];
  for (const { field, withValue } of cases) {
    const { name, lowest, highest, blank } = field;
    assert.doesNotThrow(() => editedSetup(setup, withValue(lowest)), `${name} at its lowest`);
    assert.doesNotThrow(() => editedSetup(setup, withValue(highest)), `${name} at its highest`);
    assert.throws(() => editedSetup(setup, withValue(lowest - 1)), `${name} below its lowest`);
    assert.throws(() => editedSetup(setup, withValue(highest + 1)), `${name} above its highest`);
    if (blank === null) assert.throws(() => editedSetup(setup, withValue(null)), `${name} can't be left blank`);
    else assert.doesNotThrow(() => editedSetup(setup, withValue(null)), `${name} left blank`);
  }
  assert.deepStrictEqual(
    cases.map(({ field }) => field.name).sort(),
    ["gain", "threshold"]
  );
});

test("a background is the middle of its timer slot's readings", () => {
  const readings = quiet(100);
  readings[50] = BACKGROUNDS.map((level) => level + 60);
  assert.deepStrictEqual(measuredBackgrounds(readings), BACKGROUNDS.map((level) => level + 10), "noise and one stray reading don't move it");
});

test("a measurement with a transmitter rising in it is refused, naming the timer slots, and one with too little signal too", () => {
  const readings = quiet(100);
  for (let idx = 60; idx < 70; idx += 1) {
    readings[idx][1] += 600;
    readings[idx][4] += 400;
  }
  assert.throws(() => measuredBackgrounds(readings), /timer slots 2 and 5 rose while measuring\. Switch every video transmitter off/);
  readings[65][6] += 300;
  assert.throws(() => measuredBackgrounds(readings), /timer slots 2, 5 and 7 rose/);
  assert.throws(() => measuredBackgrounds(quiet(20)), /too little signal/, "a second's readings from a LapRF");
});
