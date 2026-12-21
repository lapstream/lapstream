const test = require("node:test");
const assert = require("node:assert");
const { manualClock } = require("../services/clock");
const { seededRandom } = require("../services/raceDraws");
const { createVirtualTimer } = require("../services/timing/virtualTimer");
const { createMadeUpPilots } = require("../services/timing/madeUpPilots");
const { VIRTUAL_SETUP } = require("../services/timing/timers");

// The virtual LapRF in process, as race control uses it: its lines as a race goes,
// timing the made-up pilots, whom a staged race brings onto its channels and the tone sends
// flying, with a trouble now and then, and thresholds that count from the moment they are sent
//.

const START = Date.parse("2026-11-16T10:00:00Z");
// Timer slot 1's background on the virtual LapRF, from the club V1.
const BACKGROUND_1 = 843;

// Made-up pilots and a virtual LapRF on a clock of their own, and every line the timer has sent.
// `options` go to the pilots, with `pilotsRandom` their own random stream if given.
function onVirtualLaprf(random, { pilotsRandom = random, ...options } = {}) {
  const clock = manualClock(START);
  const lines = [];
  const pilots = createMadeUpPilots({ clock, random: pilotsRandom, ...options });
  const timer = createVirtualTimer({ clock, onLine: (line) => lines.push(line), random, pilots });
  const later = (ms) => clock.runUntil(clock.now() + ms);
  const crossings = (timerSlot) => lines.filter((line) => line.kind === "crossing" && line.timerSlot === timerSlot);
  const levelAt = (timerSlot, atMs) => lines.findLast((line) => line.kind === "signal" && line.atMs <= atMs).levels[timerSlot - 1];
  // A race staged as race control stages one: its pilots onto the channels, told its `laps`, and
  // timer slot n tuned to the nth.
  const stage = (channels, laps) => {
    pilots.stage(channels, laps);
    channels.forEach((mhz, idx) => timer.setFrequency(idx + 1, mhz));
  };
  return { clock, timer, pilots, lines, later, crossings, levelAt, stage };
}

// A random stream that gives `values` first, then 0.5.
function scripted(values) {
  const queue = [...values];
  return () => (queue.length ? queue.shift() : 0.5);
}

test("each pilot's transmitter shows on the pads a few seconds after their race is staged, until they take off", () => {
  // 0.5 every time: on 3.5 s after staging, and no trouble.
  const { clock, pilots, lines, later, levelAt, stage, timer } = onVirtualLaprf(() => 0.5);
  stage([5658]);
  later(2000);
  assert.ok(Math.abs(levelAt(1, clock.now()) - BACKGROUND_1) < 20, "not on yet");
  later(2000);
  assert.ok(levelAt(1, clock.now()) > BACKGROUND_1 + 400, "on the pads");
  assert.strictEqual(lines.filter((line) => line.kind === "signal").length, 81, "a status every 50 ms");
  pilots.fly();
  later(3000);
  assert.ok(levelAt(1, clock.now()) < BACKGROUND_1 + 100, "flying, away from the line");
  timer.close();
});

test("at the tone every pilot whose transmitter is on flies, and one not on yet misses the start", () => {
  // The first pilot's transmitter comes on 3.5 s after staging, the second's, late, at 21 s.
  const { timer, pilots, later, crossings, stage } = onVirtualLaprf(() => 0.5, { pilotsRandom: scripted([0.9, 0.5, 0, 0.5]) });
  stage([5658, 5843]);
  later(5000);
  pilots.fly();
  later(5 * 60000);
  assert.strictEqual(crossings(1).length, 7, "a holeshot and six laps");
  assert.deepStrictEqual(crossings(2), [], "powered on after the start");
  assert.deepStrictEqual(
    crossings(1).map((line) => line.number),
    [1, 2, 3, 4, 5, 6, 7],
    "numbered as the timer sent them"
  );
  timer.close();
});

test("a race to more laps than the pilots fly by default is flown to its laps and one more", () => {
  // 0.5 every time: on 3.5 s after staging, and no trouble.
  const { timer, pilots, later, crossings, stage } = onVirtualLaprf(() => 0.5);
  stage([5658], 10);
  later(5000);
  pilots.fly();
  later(15 * 60000);
  assert.strictEqual(crossings(1).length, 12, "a holeshot and eleven laps");
  timer.close();
});

test("the timer's start and stop move nobody: only the tone does", () => {
  const { timer, later, crossings, stage } = onVirtualLaprf(() => 0.5);
  stage([5658]);
  later(5000);
  timer.start();
  later(60000);
  timer.stop();
  assert.deepStrictEqual(crossings(1), []);
  timer.close();
});

test("a threshold sent mid-race counts from that moment: crossings before it stand", () => {
  const { clock, timer, pilots, later, crossings, stage } = onVirtualLaprf(() => 0.5);
  stage([5658]);
  later(5000);
  pilots.fly();
  later(80000);
  const before = crossings(1).length;
  assert.ok(before >= 2, `${before} crossings by 1:20`);
  const sentAtMs = clock.now();
  timer.setThreshold(1, 5000);
  later(4 * 60000);
  const after = crossings(1).filter((line) => line.crossedAtMs > sentAtMs);
  assert.deepStrictEqual(after, [], "no bump rises past 5000");
  assert.ok(crossings(1).length >= before, "and none taken back");
  timer.close();
});

test("a spare timer slot tuned to a pilot's channel mid-race times them from then, and the one taken out of use no more", () => {
  const { clock, timer, pilots, later, crossings, stage } = onVirtualLaprf(() => 0.5);
  stage([5658]);
  later(5000);
  pilots.fly();
  later(80000);
  const swappedAtMs = clock.now();
  timer.setFrequency(1, null);
  timer.setFrequency(7, 5658);
  later(4 * 60000);
  assert.ok(crossings(1).length >= 2, "timer slot 1 timed the start");
  assert.ok(crossings(1).every((line) => line.crossedAtMs < swappedAtMs), "and nothing after it was taken out of use");
  assert.ok(crossings(7).length >= 2, "timer slot 7 took over");
  assert.strictEqual(crossings(1).length + crossings(7).length, 7, "every pass timed once");
  timer.close();
});

test("a channel sent again, as a driver does on every connection, leaves its pilot as they were", () => {
  const fly = (again) => {
    const flown = onVirtualLaprf(() => 0.5);
    flown.stage([5658]);
    flown.later(5000);
    flown.pilots.fly();
    flown.later(60000);
    if (again) flown.timer.setFrequency(1, 5658);
    flown.later(4 * 60000);
    flown.timer.close();
    return flown.crossings(1).map((line) => line.timerUs);
  };
  assert.deepStrictEqual(fly(true), fly(false));
});

test("now and then a race has a trouble: a crossing more or one fewer than the laps flown", () => {
  const random = seededRandom(7);
  const { timer, pilots, later, crossings, lines, stage } = onVirtualLaprf(random);
  stage([5658, 5732, 5843, 5917]);
  later(40000);
  const races = [];
  for (let race = 0; race < 8; race += 1) {
    const from = lines.length;
    pilots.fly();
    later(4.5 * 60000);
    const counts = [1, 2, 3, 4].map((timerSlot) => crossings(timerSlot).filter((line) => lines.indexOf(line) >= from).length);
    races.push(counts.every((count) => count === 7) ? "clean" : "trouble");
  }
  const clean = races.filter((race) => race === "clean").length;
  assert.ok(clean >= 2 && clean <= 6, `${clean} of 8 races clean`);
  timer.close();
});

test("its network dropped, nothing arrives for a few seconds, then the passings it held", () => {
  // The same race with the drop and without it.
  const fly = (dropShare) => {
    const flown = onVirtualLaprf(seededRandom(3), { dropShare });
    flown.stage([5658]);
    // Past the latest a transmitter comes on.
    flown.later(31000);
    flown.pilots.fly();
    flown.later(4 * 60000);
    flown.timer.close();
    return flown;
  };
  const { lines, crossings } = fly(1);
  const heard = lines.filter((line) => line.kind !== "health").map((line) => line.atMs);
  const longest = Math.max(...heard.slice(1).map((atMs, idx) => atMs - heard[idx]));
  assert.ok(longest >= 4000 && longest <= 10000, `a silence of ${longest} ms`);
  assert.deepStrictEqual(
    lines.filter((line) => line.kind === "health").map((line) => line.event),
    ["connected", "quiet", "heard", "disconnected"],
    "the reader saw it go quiet and come back"
  );
  // In time order: held passings can arrive in another order (race-log.md).
  const times = (flown) => flown.crossings(1).map((line) => line.crossedAtMs).sort((a, b) => a - b);
  assert.deepStrictEqual(times({ crossings }), times(fly(0)), "every passing arrived, at the time it happened");
});

test("it says what it is and how many timer slots it has, and its setup knows each one's background", () => {
  const { timer } = onVirtualLaprf(() => 0.5);
  assert.strictEqual(timer.name, "Virtual LapRF");
  assert.strictEqual(timer.timerSlots, 8);
  assert.deepStrictEqual(VIRTUAL_SETUP.timerSlots.slice(0, 2).map((timerSlot) => timerSlot.background), [BACKGROUND_1, 969]);
  timer.close();
});

test("closed, it sends nothing more", () => {
  const { timer, lines, later } = onVirtualLaprf(() => 0.5);
  later(1000);
  timer.close();
  const sent = lines.length;
  later(60000);
  assert.strictEqual(lines.length, sent);
  assert.strictEqual(lines.at(-1).event, "disconnected");
});
