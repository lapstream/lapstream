const test = require("node:test");
const assert = require("node:assert");
const { COMMANDS, createPacketReader, decodePacket, framed, packetOf } = require("../services/naetime/protocol");
const { createNaetimeReader, createNaetimeDriver } = require("../services/naetime/driver");
const { manualClock, realClock } = require("../services/clock");
const { until } = require("./fpvgateStandIn");
const { packets, standInNaetime } = require("./naetimeStandIn");

// The NaeTime driver, against packets laid out as its firmware's source sends them: the framing, the
// reader with no network, and the driver against a stand-in timer. None of it has met a real one.

const health = (lines) => lines.filter((line) => line.kind === "health").map(({ event, timerSlot }) => (timerSlot === undefined ? [event] : [event, timerSlot]));
const thresholds = (lines) => lines.filter((line) => line.kind === "thresholds").map(({ values }) => values);

// The timer drops a packet whose checksum is wrong, so ours is held to NaeTime's own: the last of each
// is what its Python CRC16 gives for the packet.
test("a packet's checksum is the one NaeTime's own code gives", () => {
  const checksums = [
    [COMMANDS.tune, "01046416", "258f"],
    [COMMANDS.timeSync, "78563412", "74cd"],
    [COMMANDS.pass, `${"5a5b5c03".repeat(11)}07`, "6626"],
  ];
  for (const [command, payload, checksum] of checksums) {
    const packet = packetOf(command, Buffer.from(payload, "hex"));
    assert.strictEqual(packet.readUInt16LE(1).toString(16).padStart(4, "0"), checksum);
    assert.strictEqual(decodePacket(packet).payload.toString("hex"), payload);
  }
});

test("packets are found however the bytes arrive, and one damaged on the way isn't taken", () => {
  const first = packetOf(COMMANDS.setEnter, Buffer.from([0x5a, 0x5b, 0x5c]));
  const second = packetOf(COMMANDS.setExit, Buffer.from([0x03, 0x00, 0x01]));
  const bytes = Buffer.concat([Buffer.from([0x01, 0x5b]), framed(first), framed(second)]);
  const reader = createPacketReader();
  const oneByOne = [...bytes].flatMap((byte) => reader.push(Buffer.from([byte])));
  assert.deepStrictEqual(oneByOne, [first, second]);
  assert.deepStrictEqual(createPacketReader().push(bytes), [first, second]);
  const damaged = Buffer.from(first);
  damaged[5] ^= 1;
  assert.strictEqual(decodePacket(damaged), null);
  assert.strictEqual(decodePacket(first.subarray(0, 6)), null);
});

// A reader on a manual clock starting at 0, collecting every line it hands over.
function reading() {
  const clock = manualClock(0);
  const lines = [];
  return { clock, lines, reader: createNaetimeReader({ clock, onLine: (line) => lines.push(line) }) };
}

test("a pass becomes a crossing on our clock, from the round trip the timer's was read in", () => {
  const { clock, lines, reader } = reading();
  clock.runUntil(120);
  reader.packet(packets.clock({ sequence: 100, us: 1000 }));
  clock.runUntil(500);
  reader.packet(packets.pass({ slot: 2, count: 9, us: 1400, peak: 31000 }));
  const { timerSlot, number, peak, resent, repeat, crossedAtMs } = lines.find((line) => line.kind === "crossing");
  assert.deepStrictEqual({ timerSlot, number, peak, resent, repeat }, { timerSlot: 3, number: 9, peak: 31000, resent: false, repeat: false });
  // Asked at 100 and answered at 120, so the timer's 1000 µs is our 110, and 400 µs on is 110.4.
  assert.ok(Math.abs(crossedAtMs - 110.4) < 0.001, crossedAtMs);
});

test("the round trip is right on today's clock, past what the request's 32 bits hold", () => {
  const { clock, lines, reader } = reading();
  const askedAtMs = Date.parse("2026-12-26T12:00:00Z");
  clock.runUntil(askedAtMs + 20);
  reader.packet(packets.clock({ sequence: askedAtMs % 2 ** 32, us: 1000 }));
  reader.packet(packets.pass({ slot: 0, count: 1, us: 1000 }));
  assert.ok(Math.abs(lines.find((line) => line.kind === "crossing").crossedAtMs - (askedAtMs + 10)) < 0.01);
});

test("two timer slots' passes with the same count are both crossings, and neither tells of one missed", () => {
  const { lines, reader } = reading();
  [packets.pass({ slot: 0, count: 5, us: 1000 }), packets.pass({ slot: 1, count: 5, us: 2000 }), packets.pass({ slot: 0, count: 9, us: 3000 })].forEach(reader.packet);
  assert.deepStrictEqual(lines.filter((line) => line.kind === "crossing").map(({ timerSlot, repeat }) => [timerSlot, repeat]), [[1, false], [2, false], [1, false]]);
  assert.deepStrictEqual(health(lines), []);
});

test("a timer slot switched off has no level, and those past the timer's receivers are told of once", () => {
  const { lines, reader } = reading();
  const four = packets.status({ levels: [4000, null, 4200, 4300] });
  [four, four].forEach(reader.packet);
  assert.deepStrictEqual(lines.find((line) => line.kind === "signal").levels, [4000, null, 4200, 4300, null, null, null, null]);
  assert.deepStrictEqual(health(lines), [5, 6, 7, 8].map((timerSlot) => ["slot-quiet", timerSlot]));
});

test("the levels the timer sets itself are told of when one has moved enough to see, and not those set by hand", () => {
  const { clock, lines, reader } = reading();
  const at = (enters) => {
    clock.runUntil(clock.now() + 1000);
    reader.packet(packets.detection({ slots: enters.map((enter, slot) => ({ enter, manual: slot === 1 })) }));
  };
  at([9000, 20000]);
  at([9400, 30000]);
  at([14000, 30000]);
  assert.deepStrictEqual(thresholds(lines).map((values) => values.slice(0, 3)), [[9000, null, null], [14000, null, null]]);
  reader.sayLevels();
  at([14000, 30000]);
  assert.strictEqual(thresholds(lines).length, 3, "told again when asked, though none has moved");
});

test("a peak the timer didn't count is kept in the log with why, and is no crossing", () => {
  const { lines, reader } = reading();
  reader.packet(packets.rejected({ slot: 1, why: 2, us: 5000, peak: 12000 }));
  assert.deepStrictEqual(lines.map(({ kind, record }) => [kind, record]), [["device", "rejected"]]);
  assert.deepStrictEqual(Object.fromEntries(lines[0].fields), { slot: 1, why: "below typical", bootId: 1, us: 5000, peak: 12000, floor: 4000, typical: 29000 });
});

test("passes may have been lost over any break in the connection, and a timer restarted is said", () => {
  const { clock, lines, reader } = reading();
  reader.connected();
  clock.runUntil(1000);
  reader.packet(packets.status());
  reader.disconnected();
  clock.runUntil(4000);
  reader.connected();
  assert.deepStrictEqual(health(lines), [["connected"], ["disconnected"], ["connected"], ["lapsed"]]);
  assert.strictEqual(lines.at(-1).fromMs, 1000);
  reader.packet(packets.status({ bootId: 2 }));
  assert.deepStrictEqual(health(lines).at(-1), ["restarted"]);
});

test("carried on from a race log, it knows the timer's clock, and that passes since may be lost", () => {
  const before = reading();
  before.clock.runUntil(120);
  before.reader.packet(packets.clock({ sequence: 100, us: 1000 }));
  const { clock, lines, reader } = reading();
  clock.runUntil(30_000);
  reader.recall(before.lines);
  assert.deepStrictEqual(lines, [], "nothing in the log is handed on again");
  reader.connected();
  assert.strictEqual(lines.find((line) => line.event === "lapsed")?.fromMs, 120);
  reader.packet(packets.pass({ slot: 0, count: 1, us: 1400 }));
  assert.ok(Math.abs(lines.find((line) => line.kind === "crossing").crossedAtMs - 110.4) < 0.001);
});

test("a packet damaged, or shorter than this firmware's, is garbled", () => {
  const { lines, reader } = reading();
  reader.packet(Buffer.from("0102", "hex"));
  reader.packet(packetOf(COMMANDS.pass, Buffer.from([1, 2, 3])));
  assert.deepStrictEqual(health(lines), [["garbled"], ["garbled"]]);
});

test("timer slots past the eighth are nothing to tell of", () => {
  const { lines, reader } = reading();
  reader.packet(packets.status({ levels: Array(40).fill(4000) }));
  assert.deepStrictEqual(health(lines), []);
  assert.strictEqual(lines.find((line) => line.kind === "signal").levels.length, 8);
});

// A driver on `clock` started connecting to a stand-in made with `options`, both closed when test `t`
// ends, with every line it has handed over. `before(driver)` is called before it connects.
async function connecting(t, options, { clock = realClock, before = () => {} } = {}) {
  const timer = await standInNaetime(options);
  const lines = [];
  const driver = createNaetimeDriver({ clock, onLine: (line) => lines.push(line), answerWithinMs: 300 });
  t.after(() => {
    driver.close();
    timer.close();
  });
  before(driver);
  driver.connect({ host: "127.0.0.1", port: timer.port });
  return { timer, driver, lines, had: (event) => lines.some((line) => line.event === event) };
}
async function connected(t, options, settings) {
  const all = await connecting(t, options, settings);
  await until(() => all.had("connected"));
  return all;
}
// The timer slots a change was refused on.
const refusedOn = (lines) => lines.filter((line) => line.event === "refused").map(({ timerSlot }) => timerSlot);
const failure = (lines) => lines.find((line) => line.event === "failed")?.message;

test("on connecting, every timer slot is switched on, so its background can be measured, and 20 readings a second asked for", async (t) => {
  const { timer, lines } = await connected(t);
  await until(() => timer.slots.every(({ on }) => on) && timer.changes(COMMANDS.configureNode).length === 1);
  assert.strictEqual(Buffer.from(timer.changes(COMMANDS.configureNode)[0]).readInt32LE(1), 20);
  assert.ok(lines.some((line) => line.kind === "clock"));
});

test("manual levels switch the timer's own off and set each slot's enter and exit; automatic ones switch it back, the club's other settings kept throughout", async (t) => {
  const { timer, driver, had } = await connected(t);
  const asLeft = timer.slots.map(({ settings }) => settings.subarray(1).toString("hex"));
  const automatic = () => timer.slots.map(({ settings }) => settings[0]);
  driver.setLevelsSetBy("timer");
  driver.setExitBelow(10);
  driver.setFrequency(3, 5732);
  await until(() => timer.slots[2].mhz === 5732);
  assert.deepStrictEqual([timer.changes(COMMANDS.setDetection), timer.changes(COMMANDS.setEnter)], [[], []], "as it came, so nothing to change");

  driver.setLevelsSetBy("race-control");
  driver.setThreshold(3, 15000);
  await until(() => automatic().every((value) => value === 0) && timer.slots[2].exit === 13500);
  assert.strictEqual(timer.slots[2].enter, 15000);
  driver.setLevelsSetBy("timer");
  await until(() => automatic().every((value) => value === 1));
  assert.deepStrictEqual(timer.slots.map(({ settings }) => settings.subarray(1).toString("hex")), asLeft);
  assert.ok(!had("refused") && !had("unanswered"));
});

test("each race's staging tunes a timer slot again, on the same channel too, so the timer forgets the pilot before; a connection made again doesn't", async (t) => {
  const { timer, driver, lines } = await connected(t);
  const tunes = () => timer.changes(COMMANDS.tune).length;
  driver.setFrequency(1, 5658);
  await until(() => tunes() === 1);
  driver.setFrequency(1, 5658);
  await until(() => tunes() === 2);
  await until(() => lines.filter((line) => line.record === "ack" && line.fields[0][1] === COMMANDS.tune).length === 2);

  timer.dropConnection();
  await until(() => lines.filter((line) => line.event === "connected").length === 2);
  // Once a change made since has gone, so has the setup sent again on connecting.
  driver.setFrequency(2, 5700);
  await until(() => timer.slots[1].mhz === 5700);
  assert.deepStrictEqual(timer.changes(COMMANDS.tune).slice(2).map(([slot]) => slot), [1]);
});

test("a race picked back up doesn't tune a timer slot already on its channel, and does one that isn't", async (t) => {
  const { timer, driver } = await connected(t, {}, {
    before(starting) {
      starting.recall([]);
      starting.setFrequency(1, 5658);
      starting.setFrequency(2, 5800);
    },
  });
  await until(() => timer.slots[1].mhz === 5800);
  assert.deepStrictEqual(timer.changes(COMMANDS.tune).map(([slot]) => slot), [1]);
  driver.setFrequency(1, 5658);
  await until(() => timer.changes(COMMANDS.tune).length === 2);
});

test("a timer slot out of use is parked, and on a timer with four receivers those past them aren't asked for unless a pilot is on one", async (t) => {
  const { timer, driver, had, lines } = await connected(t, { receivers: 4 });
  [5658, null, null, null, null, null, null, null].forEach((mhz, idx) => driver.setFrequency(idx + 1, mhz));
  await until(() => timer.slots[3].mhz === 5945);
  assert.strictEqual(timer.changes(COMMANDS.tune).length, 4);
  assert.ok(!had("refused"));
  driver.setFrequency(6, 5800);
  await until(() => had("refused"));
  assert.deepStrictEqual(refusedOn(lines), [6]);
});

test("a change refused or never answered is said of its timer slot", async (t) => {
  const onTune = (answer) => ({ replyTo: (command) => (command === COMMANDS.tune ? answer : true) });
  const refusing = await connected(t, onTune(false));
  refusing.driver.setFrequency(1, 5658);
  const silent = await connected(t, onTune(null));
  silent.driver.setFrequency(2, 5658);
  await until(() => refusing.had("refused") && silent.had("unanswered"));
  assert.strictEqual(silent.timer.changes(COMMANDS.tune).length, 2, "sent again before it is given up on");
});

test("a timer slot that won't change who sets its levels is said", async (t) => {
  const { driver, had, lines } = await connected(t, { replyTo: (command, slot) => !(command === COMMANDS.setDetection && slot === 4) });
  driver.setLevelsSetBy("race-control");
  await until(() => had("refused"));
  assert.deepStrictEqual(refusedOn(lines), [5]);
});

test("a timer on older firmware, or busy with another program, is said, and never taken as connected", async (t) => {
  const old = await connecting(t, { knows: (command) => command !== COMMANDS.requestDetection });
  const busy = await connecting(t, { busy: true });
  await until(() => old.had("failed") && busy.had("failed"));
  assert.match(failure(old.lines), /9 December 2026 or later/);
  assert.match(failure(busy.lines), /NaeTime's own app/);
  assert.ok(!old.had("connected") && !busy.had("connected"));
});

test("a timer gone quiet is connected to again", async (t) => {
  const clock = manualClock(0);
  const { timer, lines } = await connected(t, { knows: (command) => command !== COMMANDS.timeSync }, { clock });
  // The manual clock runs with the real one's turns, so the test needn't take the ten seconds.
  await until(() => {
    clock.runUntil(clock.now() + 500);
    return lines.filter((line) => line.event === "connected").length === 2;
  });
  assert.ok(timer.heard.length > 0);
  assert.deepStrictEqual(health(lines).slice(0, 4), [["connected"], ["quiet"], ["disconnected"], ["connected"]]);
});
