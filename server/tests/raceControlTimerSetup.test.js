const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("race-control-timer-setup-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { virtualInProcess, VIRTUAL_SETUP } = require("../services/timing/timers");
const { FPVGATE_SHAPE, LAPRF_SHAPE, MEASURE_MS, blankSetup, levelsOf } = require("../services/timing/timerSetup");
const { readRaceLog } = require("../services/timing/raceLog");
const { handDrawnFormat } = require("./formatFixture");

// The timer's setup through race control's source (docs/design/race-control.md, "The timer's
// setup"): each timer slot's default threshold and background start every race; a save sends the
// gains and stages a staged race again, leaving it staged; the backgrounds are measured over a few
// seconds, and a measurement with a transmitter rising in it is refused; no change is taken while
// a race is counting down or racing; and on FPVGate's setup, its exit percentage and levels, which
// its races are drawn with.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Heats', 1, 1)", { eventId: event.id });
const PILOTS = [401, 402];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));

const START = Date.parse("2026-11-21T10:00:00Z");
// The virtual LapRF, with every gain race control sends it kept, and every setup saved.
const gainsSent = [];
const saved = [];
const { source, clock, logDir } = scratchRaceControl(test, {
  raceStore,
  start: START,
  makeTimer(options) {
    const made = virtualInProcess(options);
    const setGain = made.timer.setGain;
    made.timer.setGain = (receiver, gain) => {
      gainsSent.push([receiver, gain]);
      setGain(receiver, gain);
    };
    return made;
  },
  timerSetup: VIRTUAL_SETUP,
  onTimerSetup: (setup) => saved.push(setup),
});
// Race control on FPVGate's setup, the virtual LapRF standing in for the timer, with every
// threshold and exit percentage sent it kept. Started once the first source has stopped.
const fpvgateSent = [];
const { source: onFpvgate, logDir: fpvgateLogDir } = scratchRaceControl(test, {
  raceStore,
  start: START,
  makeTimer(options) {
    const made = virtualInProcess(options);
    const setThreshold = made.timer.setThreshold;
    made.timer.setThreshold = (timerSlot, value) => {
      fpvgateSent.push(["threshold", timerSlot, value]);
      setThreshold(timerSlot, value);
    };
    made.timer.setExitBelow = (percent) => fpvgateSent.push(["exit below", percent]);
    return made;
  },
  timerShape: FPVGATE_SHAPE,
  timerSetup: blankSetup(FPVGATE_SHAPE),
});
const later = (ms) => clock.runUntil(clock.now() + ms);
const status = () => source.raceControl();
// The setup as the Timing page would send it, with `change(idx)` ({ inUse, threshold, gain }, any
// of them) made to timer slot idx + 1 and its receiver.
const editOf = (setup, change) => ({
  timerSlots: setup.timerSlots.map(({ inUse, threshold }, idx) => {
    const { gain: _gain, ...changed } = change(idx);
    return { inUse, threshold, ...changed };
  }),
  receivers: setup.receivers.map(({ gain }, idx) => ({ gain: "gain" in change(idx) ? change(idx).gain : gain })),
});

test("the timer starts with its setup's gains: none, so the timer's own", () => {
  assert.deepStrictEqual(gainsSent, Array.from({ length: 8 }, (_, idx) => [idx + 1, null]));
});

test("with nothing staged, the backgrounds are measured over a few seconds and saved", async () => {
  source.start();
  assert.strictEqual(status().state, "idle", "no format yet, so nothing staged");
  const measured = source.measureBackgrounds();
  assert.strictEqual(source.timerSetup().measuring, true);
  assert.throws(() => source.measureBackgrounds(), /being measured already/);
  later(MEASURE_MS);
  const setup = await measured;
  assert.deepStrictEqual(
    setup.timerSlots.map(({ background }) => background),
    VIRTUAL_SETUP.timerSlots.map(({ background }) => background),
    "the virtual LapRF's own, with no noise at random 0.5"
  );
  assert.ok(setup.timerSlots.every(({ measuredAtMs }) => measuredAtMs === START + MEASURE_MS), "each with when");
  assert.deepStrictEqual([setup.measuring, saved.length], [false, 1]);
});

test("a race staged starts at each timer slot's default threshold, with its background", () => {
  raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [PILOTS], { rankingMode: "race_result", raceDistance: 2, countdown: "beeps", channelsMhz: [5658, 5769] }));
  source.command({ kind: "stage" });
  assert.strictEqual(status().state, "staged");
  assert.deepStrictEqual(status().race.seats.map(({ timerSlot, background }) => [timerSlot, background]), [
    [1, 843],
    [2, 969],
  ]);
  assert.deepStrictEqual([status().thresholds[1].at(-1).value, status().thresholds[2].at(-1).value], [800, 800]);
});

test("a save sends the gains changed, and stages the staged race again at the new thresholds, leaving it staged", () => {
  const before = status().race;
  later(1000);
  const setup = source.saveTimerSetup(editOf(source.timerSetup(), (idx) => (idx === 1 ? { gain: 47, threshold: 1100 } : {})));
  assert.deepStrictEqual(setup.receivers[1].gain, 47);
  assert.deepStrictEqual(gainsSent.at(-1), [2, 47], "only the gain changed is sent");
  assert.strictEqual(gainsSent.length, 9);
  assert.strictEqual(status().state, "staged");
  assert.deepStrictEqual([status().race.slotKey, status().thresholds[2].at(-1).value], [before.slotKey, 1100], "the same race, at the new threshold");
  assert.deepStrictEqual(saved.at(-1).timerSlots[1], { inUse: true, threshold: 1100, background: 969, measuredAtMs: START + MEASURE_MS });
  assert.deepStrictEqual(saved.at(-1).receivers[1], { gain: 47 });
  // The race log keeps each seat's gain, its timer slot's receiver's.
  const staged = readRaceLog(path.join(logDir, `${status().raceId}.ndjson`)).lines.findLast((line) => line.kind === "race");
  assert.deepStrictEqual(
    staged.race.lineup.map(({ timerSlot, gain }) => [timerSlot, gain]),
    [
      [1, null],
      [2, 47],
    ]
  );
  assert.throws(() => source.saveTimerSetup(editOf(setup, () => ({ gain: 70 }))), /Receiver 1's gain/);
});

test("a measurement with a transmitter coming on in it is refused, keeping the old backgrounds", async () => {
  // The race's made-up pilots switch on 3.5 s after it was staged, part way through.
  const measured = source.measureBackgrounds();
  later(MEASURE_MS);
  await assert.rejects(measured, /rose on timer slots 1 and 2/);
  assert.deepStrictEqual(source.timerSetup().timerSlots.slice(0, 2).map(({ background }) => background), [843, 969]);
  assert.strictEqual(source.timerSetup().measuring, false);
});

test("while a race counts down or races, the setup can't change and the backgrounds can't be measured", () => {
  source.command({ kind: "start" });
  assert.strictEqual(status().state, "armed");
  const setup = source.timerSetup();
  assert.throws(() => source.saveTimerSetup(editOf(setup, () => ({}))), (error) => error.status === 409 && /counting down or being flown/.test(error.message));
  assert.throws(() => source.measureBackgrounds(), /counting down or being flown/);
  later(10000);
  assert.strictEqual(status().state, "racing");
  assert.throws(() => source.saveTimerSetup(editOf(setup, () => ({}))), /counting down or being flown/);
});

test("race control stopped while measuring ends the measurement", async () => {
  source.command({ kind: "end" });
  const measured = source.measureBackgrounds();
  source.stop();
  await assert.rejects(measured, /stopped while its backgrounds were being measured/);
});

test("on FPVGate's setup, the timer has its exit percentage before any threshold, a changed one is sent at once, and thresholds and the race page take its levels", () => {
  const [enter] = FPVGATE_SHAPE.timerSlotFields;
  const [exitBelow] = FPVGATE_SHAPE.timerFields;
  const exitsSent = () => fpvgateSent.filter(([kind]) => kind === "exit below").map(([, percent]) => percent);
  assert.deepStrictEqual(fpvgateSent, [["exit below", exitBelow.initial]], "as race control starts");
  onFpvgate.start();
  const race = onFpvgate.raceControl();
  assert.strictEqual(race.state, "staged");
  assert.deepStrictEqual(fpvgateSent.slice(1, 3), [
    ["threshold", 1, enter.initial],
    ["threshold", 2, enter.initial],
  ]);
  assert.deepStrictEqual(race.race.levels, levelsOf(FPVGATE_SHAPE), "the page draws the race on FPVGate's levels");
  const logged = readRaceLog(path.join(fpvgateLogDir, `${race.raceId}.ndjson`)).lines.find((line) => line.kind === "race");
  assert.deepStrictEqual(logged.race.levels, race.race.levels, "and its log keeps them");

  const [laprfThreshold] = LAPRF_SHAPE.timerSlotFields;
  onFpvgate.command({ kind: "threshold", timerSlot: 1, value: laprfThreshold.lowest - 1 });
  assert.deepStrictEqual(fpvgateSent.at(-1), ["threshold", 1, laprfThreshold.lowest - 1], "under a LapRF's lowest, on FPVGate's levels");
  assert.throws(() => onFpvgate.command({ kind: "threshold", timerSlot: 1, value: enter.highest + 1 }), new RegExp(`from ${enter.lowest} to ${enter.highest}`));

  const setup = onFpvgate.timerSetup();
  const edit = (exitBelowPercent) => ({ timerSlots: setup.timerSlots.map(({ inUse, threshold }) => ({ inUse, threshold })), receivers: setup.receivers, exitBelowPercent });
  assert.strictEqual(onFpvgate.saveTimerSetup(edit(exitBelow.initial + 3)).exitBelowPercent, exitBelow.initial + 3);
  onFpvgate.saveTimerSetup(edit(exitBelow.initial + 3));
  assert.deepStrictEqual(exitsSent(), [exitBelow.initial, exitBelow.initial + 3], "sent once, when it changed");
  onFpvgate.stop();
});
