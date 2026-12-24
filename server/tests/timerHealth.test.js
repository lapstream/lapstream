const test = require("node:test");
const assert = require("node:assert");
const { manualClock } = require("../services/clock");
const { createTimerHealth } = require("../services/timing/timerHealth");

// The timer's health as the race bar's pill shows it: live while records arrive, slow after a
// second without one, quiet after fifteen (docs/design/race-control.md, "The race bar").

const START = Date.parse("2026-11-17T10:00:00Z");

// A watch on a clock of its own, counting the changes it reports.
function watched() {
  const clock = manualClock(START);
  let changes = 0;
  const health = createTimerHealth({ clock, onChange: () => (changes += 1) });
  const hear = (line) => health.line({ atMs: clock.now(), ...line });
  return { clock, health, hear, changes: () => changes, later: (ms) => clock.runUntil(clock.now() + ms) };
}

test("live while records arrive, slow after a second without one, quiet after fifteen, and live again when heard", () => {
  const { health, hear, later, changes } = watched();
  assert.strictEqual(health.status().level, "quiet", "never heard");
  hear({ kind: "signal", levels: [] });
  assert.strictEqual(health.status().level, "live");
  later(900);
  assert.strictEqual(health.status().level, "live");
  later(400);
  assert.strictEqual(health.status().level, "slow");
  later(13000);
  assert.strictEqual(health.status().level, "slow", "the driver is still trying to connect again");
  later(1000);
  assert.strictEqual(health.status().level, "quiet");
  hear({ kind: "signal", levels: [] });
  assert.strictEqual(health.status().level, "live");
  assert.strictEqual(changes(), 4, "a change reported each time, and only then");
  health.stop();
});

test("its own health lines aren't the timer speaking, but say whether it is connected and what it missed", () => {
  const { health, hear, later } = watched();
  hear({ kind: "health", event: "connected" });
  assert.deepStrictEqual([health.status().level, health.status().connected], ["quiet", true]);
  hear({ kind: "health", event: "missed", from: 4, until: 6 });
  assert.strictEqual(health.status().missing, 3);
  hear({ kind: "crossing", number: 5, resent: true });
  assert.strictEqual(health.status().missing, 2, "one sent again isn't missing any more");
  health.newRace();
  assert.strictEqual(health.status().missing, 0, "counted again for each race");
  later(10);
  hear({ kind: "health", event: "disconnected" });
  assert.strictEqual(health.status().connected, false);
  health.stop();
});

test("it keeps why the last connection failed until one opens, and each timer slot that didn't take its setup", () => {
  const { health, hear } = watched();
  hear({ kind: "health", event: "failed", message: "192.168.1.10 refused the connection" });
  assert.deepStrictEqual([health.status().connected, health.status().failure], [false, "192.168.1.10 refused the connection"]);
  hear({ kind: "health", event: "connected" });
  assert.strictEqual(health.status().failure, null);
  const answered = (timerSlot) => hear({ kind: "device", record: "rfSetup", timerSlot, fields: [["slot", timerSlot], ["frequencyMhz", 5658]] });
  hear({ kind: "health", event: "unanswered", timerSlot: 5 });
  answered(3);
  hear({ kind: "health", event: "refused", timerSlot: 3 });
  hear({ kind: "health", event: "unanswered", timerSlot: 2 });
  assert.deepStrictEqual(health.status().setupProblems, [
    { timerSlot: 2, event: "unanswered" },
    { timerSlot: 3, event: "refused" },
    { timerSlot: 5, event: "unanswered" },
  ]);
  answered(5);
  assert.deepStrictEqual(health.status().setupProblems.map(({ timerSlot }) => timerSlot), [2, 3], "an answer clears its timer slot");
  health.newRace();
  assert.deepStrictEqual(health.status().setupProblems, [], "forgotten with each race");
  health.stop();
});

test("a setup problem is told of at once, and again when the timer slot answers, whichever timer it is", () => {
  const { health, hear, changes } = watched();
  hear({ kind: "signal", levels: [] });
  const before = changes();
  hear({ kind: "health", event: "unanswered", timerSlot: 3 });
  assert.strictEqual(changes(), before + 1);
  // An FPVGate numbers its timer slots from 0.
  hear({ kind: "device", record: "slot", timerSlot: 3, fields: [["slot", 2], ["frequencyMhz", 5732]] });
  assert.deepStrictEqual([health.status().setupProblems, changes()], [[], before + 2]);
  hear({ kind: "device", record: "slot", timerSlot: 3, fields: [["slot", 2], ["frequencyMhz", 5732]] });
  assert.strictEqual(changes(), before + 2, "nothing new to tell");
  health.stop();
});

test("the timer's clock says when it was switched on", () => {
  const { clock, health, hear } = watched();
  hear({ kind: "clock", timerUs: 38 * 60 * 1e6 });
  assert.deepStrictEqual([health.status().switchedOnAtMs, health.status().lastClockAtMs], [clock.now() - 38 * 60000, clock.now()]);
  health.stop();
});

test("the timer's clock says how far it has drifted from ours once read for a minute, starting again when it restarts", () => {
  const { health, hear, later } = watched();
  const ON_US = 38 * 60 * 1e6;
  hear({ kind: "clock", timerUs: ON_US });
  later(30000);
  hear({ kind: "clock", timerUs: ON_US + 30000 * 1000 + 700 });
  assert.strictEqual(health.status().clockDrift, null, "half a minute is mostly the network's jitter");
  later(30000);
  // 60 s of ours against 60.0014 s of the timer's: 23 parts per million, as block 2b measured.
  hear({ kind: "clock", timerUs: ON_US + 60000 * 1000 + 1400 });
  assert.deepStrictEqual(health.status().clockDrift, { ms: 1, overMs: 60000 });
  hear({ kind: "clock", timerUs: 5 * 1e6 });
  assert.strictEqual(health.status().clockDrift, null, "switched off and on: read afresh");
  health.stop();
});

test("the timer's firmware comes from its descriptor", () => {
  const { health, hear } = watched();
  assert.strictEqual(health.status().firmware, null);
  hear({ kind: "device", record: "descriptor", fields: [["firmware", "6.0.0.1"], ["protocolVersion", 2]] });
  assert.strictEqual(health.status().firmware, "6.0.0.1");
  health.stop();
});

test("a timer slot whose receiver stops answering is told of until it is back, a new race or not", () => {
  const { health, hear, changes } = watched();
  hear({ kind: "signal", levels: [] });
  const before = changes();
  hear({ kind: "health", event: "slot-quiet", timerSlot: 4 });
  hear({ kind: "health", event: "slot-quiet", timerSlot: 2 });
  health.newRace();
  assert.deepStrictEqual([health.status().quietTimerSlots, health.status().level, changes()], [[2, 4], "live", before + 2]);
  hear({ kind: "health", event: "slot-heard", timerSlot: 4 });
  assert.deepStrictEqual([health.status().quietTimerSlots, changes()], [[2], before + 3]);
  health.stop();
});
