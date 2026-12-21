const test = require("node:test");
const assert = require("node:assert");
const net = require("net");
const { manualClock } = require("../services/clock");
const { TYPE, encodeRecord, createRecordReader, decodeRecord } = require("../services/laprf/protocol");
const { createLaprfDriver, PARKED_MHZ } = require("../services/laprf/driver");
const { timeRecord } = require("../services/timing/madeUpRace");
const { START, settle, servedVirtualLaprf } = require("./virtualLaprfFixture");

// The LapRF driver (docs/design/race-log.md) against the virtual LapRF on a local port: it
// sets the timer up on every connection, sends race control's commands, takes a timer back that
// has gone quiet, asks for the passings it missed, and says what is wrong when a connection fails
// or a change isn't taken.

const OTHER_CHANNELS = [2, 3, 4, 5, 6, 7, 8];

// The virtual LapRF on a port and the driver connected to it, on a manual clock, both closed when
// test `t` ends. `before(driver)` runs before the driver connects. `later(ms, stepMs)` moves the
// clock on `stepMs` at a time, letting the bytes arrive between: by default the driver's gap between
// records, so each step sends one; a race with nothing to send can go a second at a time.
async function rig(t, { before = () => {} } = {}) {
  const { clock, pilots, server, address } = await servedVirtualLaprf(t);
  const lines = [];
  const driver = createLaprfDriver({ clock, onLine: (line) => lines.push(line) });
  t.after(() => driver.close());
  before(driver);
  driver.connect({ host: address.address, port: address.port });
  await settle();
  const later = async (ms, stepMs = 250) => {
    for (let done = 0; done < ms; done += stepMs) {
      clock.runUntil(clock.now() + Math.min(stepMs, ms - done));
      await settle();
    }
  };
  const events = () => lines.filter((line) => line.kind === "health").map((line) => line.event);
  const crossings = (timerSlot) => lines.filter((line) => line.kind === "crossing" && line.timerSlot === timerSlot && !line.repeat);
  // A race on timer slot 1 as race control stages one: its pilot onto R1, timer slot 1 tuned to it
  // at `threshold`, and every other timer slot out of use.
  const stage = (threshold = 800) => {
    pilots.stage([5658]);
    driver.setFrequency(1, 5658);
    driver.setThreshold(1, threshold);
    OTHER_CHANNELS.forEach((timerSlot) => driver.setFrequency(timerSlot, null));
  };
  return { clock, pilots, server, address, driver, lines, later, events, crossings, stage };
}

test("connected, it sets the timer up: status every 50 ms, the clock read, and no minimum lap of the timer's own", async (t) => {
  const { clock, server, lines, later } = await rig(t);
  await later(2000);
  const signals = lines.filter((line) => line.kind === "signal" && line.atMs > START + 1000);
  assert.ok(signals.length >= 18, `${signals.length} signal readings in a second`);
  assert.ok(lines.some((line) => line.kind === "clock"), "the clock read");
  assert.ok(lines.some((line) => line.kind === "device" && line.record === "descriptor"), "the version asked for");
  [0, 1000].forEach((afterMs) => server.device.judge({ atMs: clock.now() + afterMs, height: 1500, frequencyMhz: 5658 }));
  await later(3000);
  assert.strictEqual(lines.filter((line) => line.kind === "crossing").length, 2, "a passing a second after another isn't dropped, as at the timer's 1500 ms");
});

test("race control's commands reach the timer, and those sent before it connected go once it does", async (t) => {
  const { driver, server, later, events } = await rig(t, {
    before(given) {
      given.setFrequency(1, 5843);
      given.setThreshold(1, 1200);
      given.setGain(1, 47);
      given.setGain(2, null);
    },
  });
  await later(4000);
  const timerSlot = (n) => server.device.tuning()[n - 1];
  assert.deepStrictEqual(timerSlot(1), { timerSlot: 1, enabled: true, frequencyMhz: 5843, threshold: 1200, gain: 47 });
  assert.strictEqual(timerSlot(2).gain, 59, "no gain sent: the timer's own");
  driver.setFrequency(3, null);
  await later(1000);
  assert.deepStrictEqual(timerSlot(3), { timerSlot: 3, enabled: true, frequencyMhz: PARKED_MHZ, threshold: 800, gain: 59 }, "out of use: parked, not switched off");
  assert.ok(!events().includes("refused") && !events().includes("unanswered"), "every change taken");
});

test("a race through the driver: each pass of the made-up pilot arrives as a crossing on our clock", async (t) => {
  const { pilots, server, later, events, crossings, stage } = await rig(t);
  stage();
  await later(10000);
  assert.deepStrictEqual(
    server.device.tuning().map(({ frequencyMhz }) => frequencyMhz),
    [5658, ...OTHER_CHANNELS.map(() => PARKED_MHZ)],
    "every change taken by a timer that takes only the first of several arriving together"
  );
  pilots.fly();
  await later(5 * 60000, 1000);
  assert.strictEqual(crossings(1).length, 7, "a holeshot and six laps");
  assert.ok(crossings(1).every((line) => line.crossedAtMs !== null), "each one on our clock");
  assert.deepStrictEqual(crossings(2), []);
  assert.ok(!events().includes("refused"));
});

test("switched off and on mid-race, the timer comes back with the race's channels, thresholds and gains", async (t) => {
  const { driver, pilots, server, later, events, crossings, stage } = await rig(t);
  stage(1200);
  driver.setGain(1, 40);
  await later(10000);
  pilots.fly();
  await later(60000, 1000);
  const before = crossings(1).length;
  server.restart();
  await later(10000);
  assert.deepStrictEqual(server.device.tuning()[0], { timerSlot: 1, enabled: true, frequencyMhz: 5658, threshold: 1200, gain: 40 });
  assert.ok(server.device.tuning().slice(1).every((timerSlot) => timerSlot.frequencyMhz === PARKED_MHZ), "and the rest parked, not on Raceband as it came up");
  assert.ok(events().includes("disconnected") && events().lastIndexOf("connected") > events().indexOf("disconnected"), "connected again");
  await later(4 * 60000, 1000);
  assert.ok(crossings(1).length > before, "timing again");
});

test("a timer serving a newer connection is taken back after 10 s, and the passings missed are asked for", async (t) => {
  const { address, pilots, later, events, crossings, stage, lines } = await rig(t);
  stage();
  await later(10000);
  pilots.fly();
  await later(30000, 1000);
  // Another client takes the timer, as the capture tool would, for 20 seconds.
  const other = net.connect(address.port, address.address);
  other.on("error", () => {});
  await later(20000, 1000);
  other.destroy();
  await later(4 * 60000, 1000);
  assert.ok(events().includes("quiet"), "it went quiet");
  assert.ok(events().filter((event) => event === "connected").length >= 2, "and was connected again");
  assert.ok(events().includes("missed"), "the passings sent to the other client were missed");
  assert.ok(lines.some((line) => line.kind === "crossing" && line.resent), "and asked for again");
  assert.strictEqual(crossings(1).length, 7, "so every pass arrived once");
});

test("hung, the timer is connected to again every 10 s until it is switched off and on", async (t) => {
  const { server, later, events, lines } = await rig(t);
  await later(2000);
  server.hang();
  await later(25000);
  assert.ok(events().filter((event) => event === "connected").length >= 3, "tried again twice");
  server.restart();
  await later(10000);
  const heardAt = lines.findLast((line) => line.kind === "signal")?.atMs;
  assert.ok(heardAt > START + 30000, "heard again once it is back");
});

// A pretend timer that answers its clock and version being asked for, and each change to a
// timer slot's setup with threshold 800, whatever was sent, or not at all (`answers` false), or
// only the second time the same change comes (`secondTime`). It keeps every record it was sent,
// with the time on its manual clock, and how many came in each chunk. It sends nothing unasked, so
// 10 s after its last answer the driver connects again.
async function stubbornTimer(t, { answers, secondTime = false }) {
  const clock = manualClock(START);
  const received = [];
  const chunks = [];
  const server = net.createServer((socket) => {
    socket.on("error", () => {});
    const records = createRecordReader();
    socket.on("data", (chunk) => {
      const items = records.push(chunk).filter((item) => item.raw);
      chunks.push(items.length);
      for (const item of items) {
        const record = decodeRecord(item.raw);
        const before = received.some((other) => other.raw.equals(item.raw));
        received.push({ ...record, raw: item.raw, atMs: clock.now() });
        if (record.name === "time") socket.write(timeRecord(60000));
        if (record.name === "descriptor") socket.write(encodeRecord(TYPE.descriptor, [[0x21, "u8", 2]]));
        if (!answers || record.name !== "rfSetup" || (secondTime && !before)) continue;
        const slot = record.fields.find((field) => field.name === "slot").value;
        socket.write(encodeRecord(TYPE.rfSetup, [[0x01, "u8", slot], [0x20, "u16", 1], [0x23, "f32", 800], [0x24, "u16", 59], [0x25, "u16", 5658]]));
      }
    });
  });
  t.after(() => server.close());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { clock, address: server.address(), received, chunks };
}

// The driver connected to `timer` (a stubbornTimer) on its clock, closed when test `t` ends.
// `later(ms)` moves the clock on a tenth of a second at a time, the driver's shortest wait, letting
// the bytes arrive between: records sent in one step of a manual clock arrive together, as they
// couldn't in real time.
async function onStubborn(t, timer) {
  const { clock } = timer;
  const lines = [];
  const driver = createLaprfDriver({ clock, onLine: (line) => lines.push(line) });
  t.after(() => driver.close());
  driver.connect({ host: timer.address.address, port: timer.address.port });
  await settle();
  const later = async (ms) => {
    for (let done = 0; done < ms; done += 100) {
      clock.runUntil(clock.now() + Math.min(100, ms - done));
      await settle();
    }
  };
  const reported = () => lines.filter((line) => line.kind === "health" && ["refused", "unanswered"].includes(line.event));
  const changesTo = (timerSlot) => timer.received.filter((record) => record.name === "rfSetup" && record.fields.some((f) => f.name === "slot" && f.value === timerSlot));
  return { driver, later, reported, changesTo };
}

test("it sends the timer one record at a time, a quarter of a second apart", async (t) => {
  const timer = await stubbornTimer(t, { answers: true });
  const { driver, later, changesTo } = await onStubborn(t, timer);
  driver.setFrequency(1, 5658);
  driver.setThreshold(1, 800);
  OTHER_CHANNELS.forEach((timerSlot) => driver.setFrequency(timerSlot, null));
  await later(5000);
  assert.deepStrictEqual([1, ...OTHER_CHANNELS].map((timerSlot) => changesTo(timerSlot).length), [2, 1, 1, 1, 1, 1, 1, 1], "every change went");
  assert.ok(timer.chunks.every((count) => count <= 1), `records in each chunk: ${timer.chunks.join(" ")}`);
  // At least 200 ms, as the clock moves on a tenth of a second at a time.
  const gaps = timer.received.slice(1).map((record, i) => record.atMs - timer.received[i].atMs);
  assert.ok(gaps.every((gap) => gap >= 200), `ms between records: ${gaps.join(" ")}`);
});

test("a change the timer doesn't take is reported", async (t) => {
  const { driver, later, reported } = await onStubborn(t, await stubbornTimer(t, { answers: true }));
  driver.setFrequency(1, 5658);
  driver.setThreshold(1, 1200);
  await later(3000);
  assert.deepStrictEqual(reported().map(({ event, timerSlot, got }) => [event, timerSlot, got.threshold]), [["refused", 1, 800]]);
});

test("a change the timer doesn't answer is sent again, and reported if it still isn't", async (t) => {
  const timer = await stubbornTimer(t, { answers: false });
  const { driver, later, reported, changesTo } = await onStubborn(t, timer);
  driver.setFrequency(1, 5658);
  driver.setThreshold(1, 1200);
  await later(10000);
  assert.deepStrictEqual(reported().map(({ event, timerSlot }) => [event, timerSlot]), [["unanswered", 1], ["unanswered", 1]], "the frequency, then the threshold");
  assert.strictEqual(changesTo(1).length, 4, "each sent twice");
});

test("a change answered only when sent again isn't reported", async (t) => {
  const timer = await stubbornTimer(t, { answers: true, secondTime: true });
  const { driver, later, reported, changesTo } = await onStubborn(t, timer);
  driver.setFrequency(1, 5658);
  await later(4000);
  assert.deepStrictEqual(reported(), []);
  assert.strictEqual(changesTo(1).length, 2);
});

test("a connection that fails says what to check, and is tried again", async (t) => {
  // A port with nothing listening on it.
  const free = net.createServer();
  await new Promise((resolve) => free.listen(0, "127.0.0.1", resolve));
  const { port } = free.address();
  await new Promise((resolve) => free.close(resolve));
  const clock = manualClock(START);
  const lines = [];
  const driver = createLaprfDriver({ clock, onLine: (line) => lines.push(line) });
  t.after(() => driver.close());
  driver.connect({ host: "127.0.0.1", port });
  await settle();
  clock.runUntil(START + 3000);
  await settle();
  const failed = lines.filter((line) => line.kind === "health" && line.event === "failed");
  assert.strictEqual(failed.length, 2, "and again 3 s later");
  assert.match(failed[0].message, /127\.0\.0\.1 refused the connection: check it is the timer's address, and that the timer is on/);
});

test("start and stop send the timer nothing", async (t) => {
  const timer = await stubbornTimer(t, { answers: false });
  const { driver, later } = await onStubborn(t, timer);
  await later(1000);
  const { received } = timer;
  const sent = received.length;
  assert.ok(received.some((record) => record.name === "settings"), "its setup arrived");
  driver.start();
  driver.stop();
  await settle();
  assert.strictEqual(received.length, sent);
  assert.ok(!received.some((record) => record.name === "stateControl" || record.fields.some((field) => field.name === "saveSettings")), "and never state control or a save");
});

test("closed, it stops trying", async (t) => {
  const { driver, server, later, lines, events } = await rig(t);
  await later(1000);
  driver.close();
  const heard = lines.length;
  server.restart();
  await later(15000);
  assert.strictEqual(events().at(-1), "disconnected");
  assert.strictEqual(lines.length, heard, "nothing after closing");
});
