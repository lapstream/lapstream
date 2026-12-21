const test = require("node:test");
const assert = require("node:assert");
const { DEFAULT_THRESHOLD, LAPRF_TIMER_SLOT_FIELDS, blankSetup, normalizeSetup, editedSetup, inUseTimerSlots, measuredBackgrounds, withBackgrounds } = require("../services/timing/timerSetup");

// The timer's setup as the Dashboard keeps it (docs/design/race-control.md, "The timer's setup"):
// each receiver's gain, default threshold and background; the Dashboard's edits to it, checked; and
// a background measured as the middle of a few seconds' readings, refused when a transmitter rises
// meanwhile.

const BACKGROUNDS = [837, 962, 925, 899, 853, 966, 1008, 948];
const edit = (timerSlots) => ({ timerSlots });
const eight = (value) => Array.from({ length: 8 }, () => ({ ...value }));
// `count` readings at the backgrounds, with `noise` alternately above and below them.
const quiet = (count, noise = 10) => Array.from({ length: count }, (_, idx) => BACKGROUNDS.map((level) => level + (idx % 2 ? noise : -noise)));

test("with nothing set, every receiver is in use at the timer's own gain and starts each race at the default threshold", () => {
  const blank = blankSetup();
  assert.strictEqual(blank.timerSlots.length, 8);
  assert.deepStrictEqual(blank.timerSlots[0], { inUse: true, gain: null, threshold: DEFAULT_THRESHOLD, background: null, measuredAtMs: null });
  assert.deepStrictEqual(blankSetup({ backgrounds: BACKGROUNDS }).timerSlots.map((timerSlot) => timerSlot.background), BACKGROUNDS, "a virtual LapRF's own, known without measuring");
});

test("a setup read back keeps only what the Dashboard could have saved", () => {
  const fallback = blankSetup({ backgrounds: BACKGROUNDS });
  assert.strictEqual(normalizeSetup(null, fallback), fallback, "none saved yet");
  assert.strictEqual(normalizeSetup({ timerSlots: [] }, fallback), fallback, "not eight receivers");
  const stored = { timerSlots: eight({ inUse: false, gain: 47, threshold: 900, background: 840, measuredAtMs: 1000 }) };
  stored.timerSlots[1] = { inUse: "no", gain: 99, threshold: -5, background: "loud", measuredAtMs: null };
  const read = normalizeSetup(stored, fallback);
  assert.deepStrictEqual(read.timerSlots[0], { inUse: false, gain: 47, threshold: 900, background: 840, measuredAtMs: 1000 });
  assert.deepStrictEqual(read.timerSlots[1], { inUse: true, gain: null, threshold: DEFAULT_THRESHOLD, background: null, measuredAtMs: null }, "each bad value falls back");
});

test("the Dashboard's edit sets each receiver in use or not, its gain and threshold, keeping the backgrounds, and a value the timer can't take is refused naming its receiver", () => {
  const setup = withBackgrounds(blankSetup(), BACKGROUNDS, 5000);
  const edits = eight({ inUse: true, gain: "", threshold: "1100" });
  edits[2].inUse = false;
  const edited = editedSetup(setup, edit(edits));
  assert.deepStrictEqual(edited.timerSlots[0], { inUse: true, gain: null, threshold: 1100, background: 837, measuredAtMs: 5000 }, "a blank gain leaves the timer's own");
  assert.deepStrictEqual(inUseTimerSlots(edited), [1, 2, 4, 5, 6, 7, 8], "receiver 3 set aside");
  assert.throws(() => editedSetup(setup, edit(eight({ inUse: false, gain: null, threshold: 800 }))), /At least one receiver has to be in use/);
  assert.throws(() => editedSetup(setup, edit(eight({ gain: null, threshold: 800 }))), /has to be in use or not/);
  const gains = eight({ inUse: true, gain: 40, threshold: 800 });
  gains[2].gain = 64;
  assert.throws(() => editedSetup(setup, edit(gains)), /Receiver 3's gain must be a whole number from 0 to 63/);
  gains[2] = { inUse: true, gain: 1.5, threshold: 800 };
  assert.throws(() => editedSetup(setup, edit(gains)), /Receiver 3's gain/);
  const thresholds = eight({ inUse: true, gain: null, threshold: 800 });
  thresholds[7].threshold = 4000;
  assert.throws(() => editedSetup(setup, edit(thresholds)), /Receiver 8's threshold must be a whole number from 100 to 3000/);
  thresholds[7].threshold = 50;
  assert.throws(() => editedSetup(setup, edit(thresholds)), /Receiver 8's threshold/, "below what the race director could send");
  assert.throws(() => editedSetup(setup, edit(eight({ inUse: true }).slice(0, 4))), /all 8 receivers/);
});

test("the fields the Timing page draws a LapRF's receivers with take what an edit takes, and no more", () => {
  const setup = blankSetup();
  const withValue = (name, value) => edit(eight({ inUse: true, gain: null, threshold: DEFAULT_THRESHOLD, [name]: value }));
  for (const { name, lowest, highest, blank } of LAPRF_TIMER_SLOT_FIELDS) {
    assert.doesNotThrow(() => editedSetup(setup, withValue(name, lowest)), `${name} at its lowest`);
    assert.doesNotThrow(() => editedSetup(setup, withValue(name, highest)), `${name} at its highest`);
    assert.throws(() => editedSetup(setup, withValue(name, lowest - 1)), `${name} below its lowest`);
    assert.throws(() => editedSetup(setup, withValue(name, highest + 1)), `${name} above its highest`);
    if (blank === null) assert.throws(() => editedSetup(setup, withValue(name, null)), `${name} can't be left blank`);
    else assert.doesNotThrow(() => editedSetup(setup, withValue(name, null)), `${name} left blank`);
  }
});

test("a background is the middle of its receiver's readings", () => {
  const readings = quiet(100);
  readings[50] = BACKGROUNDS.map((level) => level + 60);
  assert.deepStrictEqual(measuredBackgrounds(readings), BACKGROUNDS.map((level) => level + 10), "noise and one stray reading don't move it");
});

test("a measurement with a transmitter rising in it is refused, naming the receivers, and one with too little signal too", () => {
  const readings = quiet(100);
  for (let idx = 60; idx < 70; idx += 1) {
    readings[idx][1] += 600;
    readings[idx][4] += 400;
  }
  assert.throws(() => measuredBackgrounds(readings), /receivers 2 and 5 rose while measuring\. Switch every video transmitter off/);
  readings[65][6] += 300;
  assert.throws(() => measuredBackgrounds(readings), /receivers 2, 5 and 7 rose/);
  assert.throws(() => measuredBackgrounds(quiet(20)), /too little signal/, "a second's readings from a LapRF");
});
