const test = require("node:test");
const assert = require("node:assert");
const { manualClock } = require("../services/clock");
const { createRaceControl } = require("../services/timing/raceControl");
const { LATE_MS } = require("../services/timing/lateLaps");
const { createTimerHealth } = require("../services/timing/timerHealth");
const { LAPRF_SHAPE, thresholdsOf } = require("../services/timing/timerSetup");

// Finalise when the timer goes silent around the end of a race: it waits for laps the timer may
// still be holding, and says when some may be missing (docs/design/race-control.md, "Commands").

const START = Date.parse("2026-11-17T10:00:00Z");
const LAP_MS = 10_000;

// A race to one lap, its holeshot heard, run on a timer whose lines `hear` gives. `quietFor(ms)`
// passes time with nothing from the timer, `heardFor(ms)` with a reading every 100 ms.
function raced() {
  const clock = manualClock(START);
  const health = createTimerHealth({ clock, onChange() {} });
  const nothing = () => {};
  const handedOver = [];
  const control = createRaceControl({
    clock,
    timer: { timerSlots: 8, setFrequency: nothing, setThreshold: nothing, start: nothing, stop: nothing },
    thresholdRange: thresholdsOf(LAPRF_SHAPE),
    timerHearing: health.hearing,
    openLog: () => ({ write: nothing, close: nothing }),
    onMessage: (message) => message.kind === "finalised" && handedOver.push(message.status),
  });
  const hear = (line) => {
    health.line({ atMs: clock.now(), ...line });
    control.line({ atMs: clock.now(), ...line });
  };
  const quietFor = (ms) => clock.runUntil(clock.now() + ms);
  const heardFor = (ms) => {
    for (let passed = 0; passed < ms; passed += 100) {
      quietFor(100);
      hear({ kind: "signal", levels: [] });
    }
  };
  const command = (kind) => control.command({ kind });
  const passing = (number, crossedAtMs, resent = false) => hear({ kind: "crossing", timerSlot: 1, crossedAtMs, peak: 1500, number, resent });
  const rules = { laps: 1, timeLimitMs: null, minLapMs: 3000 };
  control.command({ kind: "stage", race: { id: "r1", lineup: [{ pilotId: 1, timerSlot: 1, frequencyMhz: 5658, threshold: 800 }], rules, countdown: "beeps" } });
  command("start");
  heardFor(4000);
  const holeshotAtMs = clock.now();
  passing(1, holeshotAtMs);
  const status = () => control.status();
  return {
    clock, hear, quietFor, heardFor, passing, command, status, handedOver,
    finishAtMs: holeshotAtMs + LAP_MS,
    waits: () => clock.now() < status().finaliseFromMs,
    laps: () => status().score.pilots[0].passes.length - 1,
  };
}

test("a timer silent at the finish: Finalise waits for it, and the lap it held counts once it is back", () => {
  const race = raced();
  race.heardFor(LAP_MS - 1000);
  race.quietFor(3000);
  race.command("end");
  race.quietFor(LATE_MS + 1000);
  assert.deepStrictEqual([race.waits(), race.status().lapsMayBeMissing], [true, true], "still waiting though the late passings' wait is over");
  assert.throws(() => race.command("finalise"), /may still have laps to send/);

  race.hear({ kind: "health", event: "missed", from: 2, until: 2 });
  race.heardFor(LATE_MS + 1000);
  assert.ok(race.waits(), "heard again, but the lap asked for hasn't come");
  race.passing(2, race.finishAtMs, true);
  assert.deepStrictEqual([race.waits(), race.status().lapsMayBeMissing, race.laps()], [false, false, 1]);
  race.command("finalise");
  assert.strictEqual(race.handedOver.length, 1);
});

test("a timer that never comes back doesn't hold Finalise up for good, but laps may be missing", () => {
  const race = raced();
  race.heardFor(LAP_MS - 1000);
  race.quietFor(3000);
  race.command("end");
  race.quietFor(20_000);
  assert.deepStrictEqual([race.waits(), race.status().lapsMayBeMissing], [false, true]);
  race.command("finalise");
  assert.strictEqual(race.handedOver.length, 1);
});

test("passings asked for that never come don't hold Finalise up for good either", () => {
  const race = raced();
  race.hear({ kind: "health", event: "missed", from: 2, until: 2 });
  race.heardFor(LAP_MS);
  race.command("end");
  race.heardFor(20_000);
  assert.deepStrictEqual([race.waits(), race.status().lapsMayBeMissing], [false, true]);
});

test("back from a silence with nothing said to be missing yet, Finalise still gives it a moment", () => {
  const race = raced();
  race.heardFor(LAP_MS - 1000);
  race.quietFor(2000);
  race.command("end");
  race.quietFor(LATE_MS + 1000);
  race.heardFor(100);
  assert.ok(race.waits());
  race.heardFor(LATE_MS);
  assert.deepStrictEqual([race.waits(), race.status().lapsMayBeMissing], [false, false]);
});

test("a timer going silent only once every late passing is in makes no difference", () => {
  const race = raced();
  race.heardFor(LAP_MS);
  race.command("end");
  race.heardFor(LATE_MS + 500);
  race.quietFor(8000);
  assert.deepStrictEqual([race.waits(), race.status().lapsMayBeMissing], [false, false]);
});

test("a timer switched off and on during the race may have lost laps; between races it hasn't", () => {
  const race = raced();
  race.heardFor(2000);
  race.quietFor(6000);
  race.hear({ kind: "health", event: "restarted" });
  race.heardFor(2000);
  assert.strictEqual(race.status().timerStoppedTiming, true);
  race.command("end");
  race.heardFor(LATE_MS + 500);
  assert.deepStrictEqual([race.waits(), race.status().lapsMayBeMissing], [false, true]);

  race.command("re-run");
  race.command("start");
  race.heardFor(6000);
  assert.strictEqual(race.status().timerStoppedTiming, false, "the race flown again is on a timer that stayed on");
  race.command("end");
  race.heardFor(LATE_MS + 500);
  race.quietFor(6000);
  race.hear({ kind: "health", event: "restarted" });
  race.heardFor(LATE_MS + 500);
  assert.deepStrictEqual([race.status().timerStoppedTiming, race.status().lapsMayBeMissing], [false, false], "off only after the race");
});

test("a timer that stopped timing while out of touch may have lost laps, whatever happens to it after the race", () => {
  const race = raced();
  race.quietFor(30_000);
  race.hear({ kind: "health", event: "lapsed", fromMs: race.clock.now() - 15_000 });
  race.heardFor(2000);
  assert.strictEqual(race.status().timerStoppedTiming, true);
  race.command("end");
  race.heardFor(LATE_MS + 500);
  race.quietFor(30_000);
  race.hear({ kind: "health", event: "lapsed", fromMs: race.clock.now() - 15_000 });
  race.heardFor(LATE_MS + 500);
  assert.deepStrictEqual([race.status().timerStoppedTiming, race.status().lapsMayBeMissing], [true, true]);
});
