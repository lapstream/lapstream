const test = require("node:test");
const assert = require("node:assert");
const net = require("net");
const { manualClock } = require("../services/clock");
const { seededRandom } = require("../services/raceDraws");
const { requests, createRecordReader, decodeRecord } = require("../services/laprf/protocol");
const { createLaprfReader, PARKED_MHZ } = require("../services/laprf/driver");
const { createVirtualLaprf, createVirtualLaprfServer } = require("../services/timing/virtualLaprf");
const { createMadeUpPilots } = require("../services/timing/madeUpPilots");
const { createVirtualTimer } = require("../services/timing/virtualTimer");
const { START, settle, servedVirtualLaprf } = require("./virtualLaprfFixture");

// The virtual LapRF (docs/design/race-log.md, "The virtual LapRF"): it answers each request as the
// club's V1 answered it in the home captures (docs/timers/laprf.md), and on a port it is a timer the
// LapRF driver can be tried against, switched off and on, or hung.

const RACEBAND = [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917];
// The timer slots a two-pilot race doesn't use, which race control takes out of use.
const OUT_OF_USE = [3, 4, 5, 6, 7, 8];

const fieldsOf = (record) => record.fields.map((f) => [f.name, f.value]);
const decodeAll = (bytes) =>
  createRecordReader()
    .push(bytes)
    .filter((item) => item.raw)
    .map((item) => decodeRecord(item.raw));

// A virtual LapRF on a clock of its own, every record it sent with when, and a way to ask it.
function device(setup) {
  const clock = manualClock(START);
  const pilots = createMadeUpPilots({ clock, random: () => 0.5 });
  const sent = [];
  const laprf = createVirtualLaprf({ clock, random: () => 0.5, pilots, transmit: (bytes) => decodeAll(bytes).forEach((record) => sent.push({ atMs: clock.now(), record })), setup });
  pilots.watchedBy(laprf);
  const later = (ms) => clock.runUntil(clock.now() + ms);
  // What it sends back to `bytes` within `ms`, leaving out its status records.
  const ask = (bytes, ms = 1000) => {
    const from = sent.length;
    laprf.receive(bytes);
    later(ms);
    return sent.slice(from).filter(({ record }) => record.name !== "status");
  };
  const statuses = () => sent.filter(({ record }) => record.name === "status");
  return { clock, laprf, sent, later, ask, statuses };
}

test("it answers as the club's V1 answered in the captures", () => {
  const { ask, later, statuses } = device();
  assert.deepStrictEqual(fieldsOf(ask(requests.version())[0].record), [
    ["firmware", "6.0.0.1"],
    ["protocolVersion", 2],
  ]);
  assert.deepStrictEqual(fieldsOf(ask(requests.ping(7))[0].record), [["ping", 7]]);
  const [time] = ask(requests.time());
  assert.strictEqual(time.record.name, "time");
  assert.ok(Math.abs(Number(fieldsOf(time.record)[0][1]) / 1e6 - 20 * 60 - 2) < 1, "on since 20 minutes before it was made");

  const setups = ask(requests.rfSetup());
  assert.deepStrictEqual(
    setups.map(({ record }) => fieldsOf(record)),
    RACEBAND.map((mhz, idx) => [
      ["slot", idx + 1],
      ["enabled", 1],
      ["band", 2],
      ["channel", idx + 1],
      ["gain", 59],
      ["threshold", 800],
      ["frequencyMhz", mhz],
    ]),
    "every timer slot on Raceband at gain 59 and threshold 800, as it comes up"
  );
  assert.deepStrictEqual(
    setups.slice(1).map(({ atMs }, idx) => atMs - setups[idx].atMs),
    Array(7).fill(41),
    "one every 41 ms"
  );

  const answer = (bytes) => Object.fromEntries(fieldsOf(ask(bytes)[0].record));
  assert.strictEqual(answer(requests.setSlot(3, 5843)).frequencyMhz, 5843, "a change answered with the timer slot's new setup");
  assert.strictEqual(answer(requests.setThreshold(3, 1100)).threshold, 1100);
  assert.strictEqual(answer(requests.setGain(3, 40)).gain, 40);
  assert.strictEqual(answer(requests.slotOff(3)).enabled, 0);

  assert.deepStrictEqual(fieldsOf(ask(requests.minLap(0))[0].record), [["minLapMs", 1500]], "0 reads the minimum lap");
  assert.deepStrictEqual(ask(requests.minLap(5000)), [], "setting it gets no answer");
  assert.deepStrictEqual(fieldsOf(ask(requests.minLap(0))[0].record), [["minLapMs", 5000]]);

  const from = statuses().length;
  later(10000);
  assert.strictEqual(statuses().length - from, 5, "status every 2 s as it comes up");
  ask(requests.statusInterval(50), 0);
  const fast = statuses().length;
  later(1000);
  assert.strictEqual(statuses().length - fast, 20, "and every 50 ms once asked");
});

test("a timer slot switched off reads 0, and each one above it reads the background of the one below, as on a V1", () => {
  const { laprf, ask, later, statuses } = device();
  const levels = () => statuses().at(-1).record.fields.filter((field) => field.name === "rssi").map((field) => field.value);
  ask(requests.slotOff(4), 0);
  later(2100);
  const [b1, b2, b3, b4, b5, b6, b7] = laprf.backgrounds;
  assert.deepStrictEqual(levels(), [b1, b2, b3, 0, b4, b5, b6, b7]);
  ask(requests.setSlot(4, 5769), 0);
  later(2100);
  assert.deepStrictEqual(levels(), laprf.backgrounds, "and every background back once it is on again");
});

test("a timer slot takes no passing within the minimum lap of its last", () => {
  const judged = (minLapMs) => {
    const { clock, laprf, sent, later } = device({ minLapMs });
    [0, 1000, 2000].forEach((afterMs) => {
      clock.runUntil(START + 10000 + afterMs);
      laprf.judge({ atMs: clock.now(), height: 1500, frequencyMhz: 5658 });
    });
    later(5000);
    return sent.filter(({ record }) => record.name === "passing").length;
  };
  assert.strictEqual(judged(1500), 2, "the second is a second after the first");
  assert.strictEqual(judged(1), 3);
});

test("passings asked for again come back at once, flagged", () => {
  const { clock, laprf, ask, later } = device();
  laprf.judge({ atMs: clock.now(), height: 1500, frequencyMhz: 5658 });
  later(5000);
  laprf.judge({ atMs: clock.now(), height: 1500, frequencyMhz: 5732 });
  later(5000);
  const again = ask(requests.resend(1, 2), 0).map(({ record }) => Object.fromEntries(fieldsOf(record)));
  assert.deepStrictEqual(
    again.map((passing) => [passing.slot, passing.passingNumber, passing.flags]),
    [
      [1, 1, 255],
      [3, 2, 255],
    ]
  );
});

test("switched off and on, it says nothing until it is back, then comes up afresh", () => {
  const { clock, laprf, sent, ask, later, statuses } = device({ statusIntervalMs: 50, minLapMs: 1 });
  laprf.judge({ atMs: clock.now(), height: 1500, frequencyMhz: 5658 });
  later(5000);
  ask(requests.setThreshold(1, 1200));
  laprf.restart(3000);
  const at = sent.length;
  assert.deepStrictEqual(ask(requests.version(), 2000), [], "nothing while it starts");
  assert.strictEqual(sent.length, at);
  later(1000);
  assert.strictEqual(Object.fromEntries(fieldsOf(ask(requests.rfSetup([1]))[0].record)).threshold, 800, "its setup as it comes up");
  assert.deepStrictEqual(fieldsOf(ask(requests.minLap(0))[0].record), [["minLapMs", 1500]]);
  assert.ok(Number(fieldsOf(ask(requests.time())[0].record)[0][1]) < 10e6, "its clock from 0");
  const from = statuses().length;
  later(10000);
  assert.strictEqual(statuses().length - from, 5, "status every 2 s again");
  laprf.judge({ atMs: clock.now(), height: 1500, frequencyMhz: 5658 });
  later(5000);
  assert.strictEqual(Object.fromEntries(fieldsOf(sent.findLast(({ record }) => record.name === "passing").record)).passingNumber, 1, "its passings from 1");
});

test("hung, it says nothing and answers nothing until it is switched off and on", () => {
  const { clock, laprf, sent, ask, later } = device();
  laprf.hang();
  const at = sent.length;
  laprf.judge({ atMs: clock.now(), height: 1500, frequencyMhz: 5658 });
  assert.deepStrictEqual(ask(requests.version(), 10000), []);
  assert.strictEqual(sent.length, at, "no status either");
  laprf.restart(3000);
  later(3000);
  assert.strictEqual(ask(requests.version())[0].record.name, "descriptor");
});

// A client on the virtual LapRF's port, closed when test `t` ends: the records it received, and a
// way to send. It waits for the server to have taken the connection.
async function connectTo(t, address) {
  const socket = net.connect(address.port, address.address);
  t.after(() => socket.destroy());
  const received = [];
  const records = createRecordReader();
  socket.on("data", (chunk) => records.push(chunk).forEach((item) => item.raw && received.push(decodeRecord(item.raw))));
  // Listened for first: a refused connection can close while it is still being taken.
  const closed = new Promise((resolve) => socket.once("close", resolve));
  socket.on("error", () => {});
  await new Promise((resolve) => socket.once("connect", resolve));
  await settle();
  return { socket, received, closed, named: (name) => received.filter((record) => record.name === name) };
}

// A virtual LapRF on a port of its own, closed when test `t` ends, on a manual clock moved by
// `later(ms)`, which lets the bytes arrive.
async function served(t) {
  const { clock, server, address } = await servedVirtualLaprf(t);
  const later = async (ms) => {
    clock.runUntil(clock.now() + ms);
    await settle();
  };
  return { clock, server, address, later };
}

test("on a port, it answers over the network, to its newest connection only", async (t) => {
  const { address, later } = await served(t);
  const first = await connectTo(t, address);
  first.socket.write(requests.version());
  await later(4000);
  assert.strictEqual(first.named("descriptor").length, 1);
  assert.strictEqual(first.named("status").length, 2, "and sends its status");
  const second = await connectTo(t, address);
  const heard = first.received.length;
  first.socket.write(requests.version());
  second.socket.write(requests.version());
  await later(4000);
  assert.strictEqual(first.received.length, heard, "the older connection hears nothing more, though open");
  assert.strictEqual(second.named("descriptor").length, 1);
  assert.strictEqual(second.named("status").length, 2);
});

test("on a port, of several records that arrive together it takes only the first, as a V1 does", async (t) => {
  const { server, address, later } = await served(t);
  const client = await connectTo(t, address);
  client.socket.write(Buffer.concat([requests.setSlot(3, 5843), requests.setSlot(4, 5880)]));
  await later(100);
  assert.deepStrictEqual(
    server.device.tuning().slice(2, 4).map((timerSlot) => timerSlot.frequencyMhz),
    [5843, 5769]
  );
  assert.strictEqual(client.named("rfSetup").length, 1, "and answers only that one");
});

test("switched off and on, it drops its connection and refuses one until it is back", async (t) => {
  const { server, address, later } = await served(t);
  const client = await connectTo(t, address);
  server.restart();
  await client.closed;
  const early = await connectTo(t, address);
  await early.closed;
  await later(3000);
  const again = await connectTo(t, address);
  again.socket.write(requests.minLap(0));
  await later(100);
  assert.deepStrictEqual(fieldsOf(again.named("settings")[0]), [["minLapMs", 1500]]);
});

test("tuned over the network as race control tunes it in process, it times the same passings", async (t) => {
  // In process: the virtual LapRF, set up as a driver would set it.
  const flyInProcess = () => {
    const clock = manualClock(START);
    const pilots = createMadeUpPilots({ clock, random: seededRandom(5) });
    const lines = [];
    const timer = createVirtualTimer({ clock, onLine: (line) => lines.push(line), random: () => 0.5, pilots });
    pilots.stage([5658, 5843]);
    timer.setFrequency(1, 5658);
    timer.setFrequency(2, 5843);
    OUT_OF_USE.forEach((timerSlot) => timer.setFrequency(timerSlot, null));
    clock.runUntil(START + 10000);
    pilots.fly();
    clock.runUntil(START + 5 * 60000);
    timer.close();
    return lines.filter((line) => line.kind === "crossing");
  };
  // Over the network: the same pilots, the timer set up through its requests, read by the LapRF
  // reader.
  const clock = manualClock(START);
  const pilots = createMadeUpPilots({ clock, random: seededRandom(5) });
  const server = createVirtualLaprfServer({ clock, random: () => 0.5, pilots });
  t.after(() => server.close());
  const address = await server.listen();
  const lines = [];
  const reader = createLaprfReader({ clock, onLine: (line) => lines.push(line) });
  const socket = net.connect(address.port, address.address);
  t.after(() => socket.destroy());
  await new Promise((resolve) => socket.once("connect", resolve));
  socket.on("data", (chunk) => reader.bytes(chunk));
  for (const bytes of [requests.statusInterval(50), requests.minLap(1), requests.setSlot(2, 5843), ...OUT_OF_USE.map((slot) => requests.setSlot(slot, PARKED_MHZ))]) {
    socket.write(bytes);
    await settle();
  }
  pilots.stage([5658, 5843]);
  for (let atMs = START + 1000; atMs <= START + 5 * 60000; atMs += 1000) {
    clock.runUntil(atMs);
    if (atMs === START + 10000) pilots.fly();
    await settle();
  }
  const timed = (crossings) => crossings.map(({ timerSlot, timerUs, peak }) => [timerSlot, timerUs, peak]).sort((a, b) => a[1] - b[1]);
  const overNetwork = lines.filter((line) => line.kind === "crossing");
  assert.ok(overNetwork.length >= 12, `${overNetwork.length} crossings`);
  assert.deepStrictEqual(timed(overNetwork), timed(flyInProcess()));
});
