const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { openRaceLog, readNdjson, readRaceLog } = require("../services/timing/raceLog");
const { FPVGATE_SHAPE, LAPRF_SHAPE, levelsOf } = require("../services/timing/timerSetup");
const { playCapture, playRaceLog } = require("../services/timing/playback");
const { makeUpRace } = require("../services/timing/madeUpRace");
const { manualClock, pace } = require("../services/clock");

// The race log written as a race is played back, and played back again from the file: the
// driver's lines come out exactly as they went in.

const scratch = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "race-log-")), "race.ndjson");

// A made-up race's driver lines, as playback hands them up.
function driverLines() {
  const race = makeUpRace({
    seed: 4,
    pilots: [
      { pilotId: 1, timerSlot: 1, laps: 3 },
      { pilotId: 2, timerSlot: 6, laps: 3 },
    ],
    troubles: [{ kind: "bleed", pilotId: 1, onto: 6, lap: 1 }],
  });
  const lines = [];
  playCapture(race.capture, { onLine: (line) => lines.push(line) }).clock.runUntil(Infinity);
  return lines;
}

test("a race log written and played back gives the same lines", () => {
  const lines = driverLines();
  const file = scratch();
  const log = openRaceLog(file);
  lines.forEach(log.write);
  log.close();
  const { lines: stored, unreadable } = readNdjson(file);
  assert.deepStrictEqual(unreadable, []);
  const again = [];
  const { clock } = playRaceLog(stored, { onLine: (line) => again.push({ line, playedAtMs: clock.now() }) });
  clock.runUntil(Infinity);
  assert.deepStrictEqual(
    again.map((a) => a.line),
    lines
  );
  assert.ok(
    again.every((a) => a.playedAtMs === a.line.atMs),
    "each at its own time"
  );
});

test("playback hands on the driver's lines only, not race control's", () => {
  const out = [];
  const lines = [
    { kind: "race", atMs: 1000, id: "r1" },
    { kind: "crossing", atMs: 1500, timerSlot: 1 },
    { kind: "decision", atMs: 1600 },
    { kind: "health", atMs: 1700, event: "quiet" },
  ];
  playRaceLog(lines, { onLine: (line) => out.push(line.kind) }).clock.runUntil(Infinity);
  assert.deepStrictEqual(out, ["crossing", "health"]);
});

test("a last line cut short by a crash is reported, and the rest still read", () => {
  const file = scratch();
  const log = openRaceLog(file);
  log.write({ kind: "health", atMs: 1, event: "connected" });
  log.close();
  fs.appendFileSync(file, '{"kind":"crossing","atMs":2,"rec');
  const { lines, unreadable } = readNdjson(file);
  assert.strictEqual(lines.length, 1);
  assert.deepStrictEqual(
    unreadable.map((u) => u.lineNumber),
    [2]
  );
  // Opened again, the log goes on where it ended.
  const resumed = openRaceLog(file);
  resumed.write({ kind: "health", atMs: 3, event: "heard" });
  resumed.close();
  assert.deepStrictEqual(readNdjson(file).lines.map((line) => line.atMs), [1, 3], "on a line of its own, not on the end of the cut one");
});

test("a log written when timer slots were called receivers reads in today's terms, beside a line added since", () => {
  const file = scratch();
  const log = openRaceLog(file);
  log.write({ kind: "race", atMs: 1, race: { id: "r1", lineup: [{ pilotId: 4, receiver: 2, frequencyMhz: 5695 }], spares: [{ receiver: 5, background: 900 }] } });
  log.write({ kind: "timer", atMs: 2, command: "threshold", receiver: 2, value: 800 });
  log.write({ kind: "seat", atMs: 3, pilotId: 4, receiver: 5 });
  log.write({ kind: "crossing", atMs: 4, receiver: 5, crossedAtMs: 3.5, peak: 2000 });
  log.write({ kind: "crossing", atMs: 5, timerSlot: 5, crossedAtMs: 4.5, peak: 2100 });
  log.close();
  const { lines } = readRaceLog(file);
  assert.ok(!JSON.stringify(lines).includes("receiver"));
  assert.deepStrictEqual(lines[0].race.lineup, [{ pilotId: 4, frequencyMhz: 5695, timerSlot: 2 }]);
  assert.deepStrictEqual(lines[0].race.spares, [{ background: 900, timerSlot: 5 }]);
  assert.deepStrictEqual(
    lines.slice(1).map((line) => line.timerSlot),
    [2, 5, 5, 5]
  );
});

test("a race written before races kept their timer's levels reads with a LapRF's, and one since keeps its own", () => {
  const file = scratch();
  const log = openRaceLog(file);
  log.write({ kind: "race", atMs: 1, race: { id: "r1" } });
  log.write({ kind: "race", atMs: 2, race: { id: "r2", levels: levelsOf(FPVGATE_SHAPE) } });
  log.close();
  const [before, since] = readRaceLog(file).lines;
  assert.deepStrictEqual(before.race.levels, levelsOf(LAPRF_SHAPE));
  assert.deepStrictEqual(since.race.levels, levelsOf(FPVGATE_SHAPE));
});

test("paced, a clock moves with real time, as many times as fast as asked", (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
  const clock = manualClock(1000000);
  const fired = [];
  clock.schedule(() => fired.push(clock.now()), 5000);
  clock.schedule(() => fired.push(clock.now()), 9000);
  const paced = pace(clock, { speed: 10 });
  t.mock.timers.tick(400);
  assert.deepStrictEqual(fired, [], "4 s in, nothing due");
  t.mock.timers.tick(200);
  assert.deepStrictEqual(fired, [1005000], "each fires with the clock at its own time");
  t.mock.timers.tick(400);
  assert.deepStrictEqual(fired, [1005000, 1009000]);
  paced.stop();
});
