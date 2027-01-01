const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, query, raceStore } = scratchStore("custom-thresholds-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { createFinishedRaces } = require("../services/timing/finishedRaces");
const { raceFromLog } = require("../services/timing/raceFromLog");
const { readRaceLog } = require("../services/timing/raceLog");
const { customThresholdsOf, keptFrom, thresholdFor } = require("../services/timing/customThresholds");
const { FPVGATE_SHAPE, LAPRF_SHAPE, levelsOf } = require("../services/timing/timerSetup");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

// Custom thresholds (docs/design/race-control.md, "Custom thresholds"): what one comes to on each type of timer, and a race
// flown with them, from the threshold sent to the race read back from its log.

const LAPRF = levelsOf(LAPRF_SHAPE).threshold;
const FPVGATE = levelsOf(FPVGATE_SHAPE).threshold;
// What pilot 1 has on `slot`, with `kept` as their custom threshold.
const onSlot = (slot, kept, levels) => thresholdFor({ customThresholds: [{ pilotId: 1, ...kept }] }, 1, slot, levels);

test("a custom threshold is a part of the height from the background to the default, on each timer's own scale", () => {
  const kept = keptFrom(640, { threshold: 800, background: 900 }, LAPRF);
  assert.strictEqual(onSlot({ threshold: 800, background: 912 }, kept, LAPRF), 640, "a LapRF's is a height already, whatever its background");
  assert.strictEqual(onSlot({ threshold: 100, background: 34 }, kept, FPVGATE), 87);
  assert.strictEqual(onSlot({ threshold: 1000, background: 900 }, kept, LAPRF), 800, "it moves with the default");
  assert.strictEqual(onSlot({ threshold: 100, background: null }, kept, FPVGATE), onSlot({ threshold: 100, background: FPVGATE.usualBackground }, kept, FPVGATE), "one not measured is taken as the usual one");
  assert.strictEqual(onSlot({ threshold: 800, background: 900 }, { ...kept, on: false }, LAPRF), 800);
});

test("the number sent is the number used, on every timer", () => {
  const slot = { threshold: 100, background: 33 };
  for (let value = 67; value <= 255; value += 1) if (value !== 100) assert.strictEqual(onSlot(slot, keptFrom(value, slot, FPVGATE), FPVGATE), value);
  assert.strictEqual(keptFrom(100, slot, FPVGATE), null, "the default's own number is no custom threshold");
});

test("one can be no lower than half the default's height, and none can be sent where the default isn't above the background", () => {
  assert.throws(() => keptFrom(399, { threshold: 800, background: 900 }, LAPRF), /from 400 to 3000/);
  assert.throws(() => keptFrom(900.5, { threshold: 800, background: 900 }, LAPRF), /whole number/);
  const sunk = { threshold: 30, background: 34 };
  assert.throws(() => keptFrom(40, sunk, FPVGATE), /isn't above the background/);
  assert.strictEqual(onSlot(sunk, { ofDefault: 0.8, on: true }, FPVGATE), 30, "and one sent elsewhere leaves them on the default there");
});

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Finals', 1, 1)", { eventId: event.id });
const [WEAK, OTHER] = [701, 702];
[WEAK, OTHER].forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
saveFormat(raceStore, event.id, handDrawnFormat(1, [[WEAK, OTHER]], { rankingMode: "race_result", raceDistance: 2, repeats: 3, countdown: "beeps", channelsMhz: [5658, 5843] }));

test("one sent mid-race counts from then, is there at the next race's staging, and is in the race's log", () => {
  const { source, clock, logDir, customs } = scratchRaceControl(test, { raceStore, start: Date.parse("2026-12-31T10:00:00Z") });
  const later = (ms) => clock.runUntil(clock.now() + ms);
  const status = () => source.raceControl();
  const values = (timerSlot) => status().thresholds[timerSlot].map(({ value }) => value);
  const send = (value) => source.command({ kind: "threshold", pilotId: WEAK, value });
  const own = (page = status()) => page.customThresholds.find(({ pilotId }) => pilotId === WEAK);
  source.start();
  later(10_000);
  source.command({ kind: "start" });
  later(5000);
  assert.strictEqual(status().state, "racing");
  send(640);
  assert.deepStrictEqual([values(1), values(2)], [[800, 640], [800]]);
  assert.strictEqual(status().thresholds[1].at(-1).atMs, clock.now());
  assert.deepStrictEqual([own().defaultThreshold, own().custom, own().on], [800, 640, true]);

  customs.set(WEAK, { ...customs.get(WEAK), on: false });
  source.customThresholdsChanged();
  assert.deepStrictEqual([values(1), own().custom, own().on], [[800, 640, 800], 640, false], "turned off mid-race, from that moment, its number kept");
  send(700);

  source.command({ kind: "end" });
  send(600);
  assert.deepStrictEqual([values(1).at(-1), own().custom], [700, 600], "once it is over, the timer is left as it was flown");
  const { heatId } = status();
  later(30_000);
  source.command({ kind: "finalise" });
  assert.deepStrictEqual(values(1), [600], "and the next race is staged at it");
  const read = createFinishedRaces({ raceStore, raceLogDir: () => logDir }).get(heatId);
  assert.deepStrictEqual([own(read).custom, own(read).on, read.thresholds[1].map(({ value }) => value)], [700, true, [800, 640, 800, 700]], "read back as it was flown");

  send(800);
  assert.deepStrictEqual([own().custom, customs.size], [null, 0], "the default's own number takes it away");
  source.stop();
});

test("a re-run starts on what was sent once the race was over", () => {
  query("SELECT id FROM heats").forEach(({ id }) => raceStore.deleteHeat(id));
  const { source, clock } = scratchRaceControl(test, { raceStore, start: Date.parse("2026-12-31T12:00:00Z") });
  const later = (ms) => clock.runUntil(clock.now() + ms);
  source.start();
  later(10_000);
  source.command({ kind: "start" });
  later(5000);
  source.command({ kind: "end" });
  source.command({ kind: "threshold", pilotId: WEAK, value: 600 });
  source.command({ kind: "re-run" });
  assert.strictEqual(source.raceControl().thresholds[1].at(-1).value, 600);
  source.stop();
});

test("a re-run takes the default thresholds saved since, before or after Re-run, the custom ones moving with them, and its log says so", () => {
  query("SELECT id FROM heats").forEach(({ id }) => raceStore.deleteHeat(id));
  const { source, clock, logDir } = scratchRaceControl(test, { raceStore, start: Date.parse("2026-12-31T14:00:00Z"), customs: new Map([[WEAK, { pilotId: WEAK, ofDefault: 0.75, on: true }]]) });
  const later = (ms) => clock.runUntil(clock.now() + ms);
  const flownAt = () => [1, 2].map((timerSlot) => source.raceControl().thresholds[timerSlot].at(-1).value);
  const setDefaults = (threshold) => {
    const { timerSlots, receivers } = source.timerSetup();
    source.saveTimerSetup({ receivers, timerSlots: timerSlots.map(({ inUse }) => ({ inUse, threshold })) });
  };
  const fly = () => {
    source.command({ kind: "start" });
    later(5000);
    source.command({ kind: "end" });
  };
  source.start();
  later(10_000);
  fly();
  const { raceId } = source.raceControl();
  setDefaults(1200);
  assert.deepStrictEqual(flownAt(), [600, 800], "the race flown keeps what it was flown at");
  source.command({ kind: "re-run" });
  assert.deepStrictEqual(flownAt(), [900, 1200]);
  setDefaults(1000);
  assert.deepStrictEqual(flownAt(), [750, 1000]);
  assert.strictEqual(source.raceControl().raceId, raceId, "it is still the same race");
  fly();
  const { lines } = readRaceLog(path.join(logDir, `${raceId}.ndjson`));
  assert.deepStrictEqual(raceFromLog(lines).race.lineup.map(({ threshold }) => threshold), [1000, 1000]);
  source.stop();
});

test("a race with nobody on a custom threshold has the default for everyone, a split timer that sets its own levels left out", () => {
  const seats = [{ pilotId: 1, timerSlot: 1 }];
  const race = { levels: { threshold: LAPRF }, lineup: [{ pilotId: 1, timerSlot: 1, threshold: 800, background: null }], splits: [{ split: 1, levels: { threshold: { ...FPVGATE, automatic: true } }, lineup: [{ pilotId: 1, timerSlot: 1, threshold: 100, background: 34 }] }] };
  assert.deepStrictEqual(customThresholdsOf(race, seats), [{ split: 0, pilotId: 1, defaultThreshold: 800, lowest: 400, highest: 3000, custom: null, on: false }]);
});
