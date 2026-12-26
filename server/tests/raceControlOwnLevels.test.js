const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("race-control-own-levels-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { virtualInProcess } = require("../services/timing/timers");
const { NAETIME_SHAPE, blankSetup } = require("../services/timing/timerSetup");
const { readRaceLog } = require("../services/timing/raceLog");
const { raceFromLog, statusOf } = require("../services/timing/raceFromLog");
const { handDrawnFormat } = require("./formatFixture");

// Race control on a timer that can set its own levels, on NaeTime's setup with the virtual LapRF
// standing in for the timer: while the timer sets them race control sends none and shows the timer's,
// and set to manual it goes back to sending its own.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Heats', 1, 1)", { eventId: event.id });
const PILOTS = [501, 502];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [PILOTS], { rankingMode: "race_result", raceDistance: 1, repeats: 2, combine: "points", points: [2, 1], countdown: "beeps", channelsMhz: [5658, 5769] }));

const [ENTER] = NAETIME_SHAPE.timerSlotFields;
// What race control sends about levels, and the driver's own way of handing up a line. The virtual
// LapRF keeps its own thresholds, NaeTime's being past its range, so its pilots' laps are still timed.
const sent = [];
let sayFromTimer = null;
const { source, store, clock, logDir } = scratchRaceControl(test, {
  raceStore,
  start: Date.parse("2026-11-22T10:00:00Z"),
  makeTimer(options) {
    const made = virtualInProcess(options);
    sayFromTimer = (values) => options.onLine({ kind: "thresholds", atMs: options.clock.now(), values });
    Object.assign(made.timer, {
      setThreshold: (timerSlot, value) => sent.push(["threshold", timerSlot, value]),
      setExitBelow: () => {},
      setLevelsSetBy: (by) => sent.push(["levels set by", by]),
    });
    return made;
  },
  timerShape: NAETIME_SHAPE,
  timerSetup: blankSetup(NAETIME_SHAPE),
});
const status = () => source.raceControl();
const later = (ms) => clock.runUntil(clock.now() + ms);
const setLevelsBy = (levelsSetBy) => {
  const { timerSlots, exitBelowPercent } = source.timerSetup();
  return source.saveTimerSetup({ timerSlots, receivers: Array(8).fill({}), exitBelowPercent, levelsSetBy });
};
const valuesOn = (timerSlot) => (status().thresholds[timerSlot] ?? []).map(({ value }) => value);

test("with its levels automatic, the timer is told so, sent no threshold, and refuses the race director's", () => {
  source.start();
  assert.strictEqual(status().state, "staged");
  assert.deepStrictEqual(sent, [["levels set by", "timer"]]);
  assert.strictEqual(status().race.levels.threshold.automatic, true);
  assert.strictEqual(store.getState().raceControl.timer.setsOwnLevels, true);
  assert.throws(() => source.command({ kind: "threshold", timerSlot: 1, value: 12000 }), /timer sets its own levels.*manual on the Timing page/);
});

test("the levels the timer says it has are each timer slot's thresholds", () => {
  sayFromTimer([9000, 9500, null, null, null, null, null, null]);
  later(1000);
  sayFromTimer([14000, 9500, null, null, null, null, null, null]);
  assert.deepStrictEqual([valuesOn(1), valuesOn(2)], [[9000, 14000], [9500]]);
  assert.strictEqual(store.getState().raceControl.timer.timerSlots[0].threshold, 14000);
});

test("a race flown reads back from its log with the timer's levels, and keeps who set them until it is finalised", () => {
  source.command({ kind: "start" });
  later(10_000);
  source.command({ kind: "end" });
  const { lines } = readRaceLog(path.join(logDir, `${status().raceId}.ndjson`));
  assert.deepStrictEqual(statusOf(raceFromLog(lines)).thresholds, status().thresholds);
  assert.throws(() => setLevelsBy("race-control"), (error) => error.status === 409 && /Finalise the race/.test(error.message));
  later(60_000);
  source.command({ kind: "finalise" });
  assert.deepStrictEqual(sent, [["levels set by", "timer"]], "none sent for the next race either");
});

test("set to manual, the staged race is staged again at its timer slots' default thresholds, and takes the race director's", () => {
  assert.strictEqual(status().state, "staged");
  setLevelsBy("race-control");
  const since = (kind) => sent.slice(1).filter(([had]) => had === kind);
  assert.deepStrictEqual(since("levels set by"), [["levels set by", "race-control"]]);
  assert.deepStrictEqual(since("threshold"), [["threshold", 1, ENTER.initial], ["threshold", 2, ENTER.initial]]);
  assert.strictEqual(status().race.levels.threshold.automatic, false);
  source.command({ kind: "threshold", timerSlot: 1, value: 15000 });
  assert.deepStrictEqual(sent.at(-1), ["threshold", 1, 15000]);
  sayFromTimer([9000, 9500, null, null, null, null, null, null]);
  assert.strictEqual(valuesOn(1).at(-1), 15000, "a level the timer still says is its own isn't taken for ours");
  source.stop();
});
