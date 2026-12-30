const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { once } = require("events");
const { Server } = require("socket.io");
const { createRotorhazardReader, createRotorhazardDriver } = require("../services/rotorhazard/driver");
const { manualClock, realClock } = require("../services/clock");
const { until } = require("./fpvgateStandIn");

// The RotorHazard driver, against messages as Lapstream's plugin sends them (docs/messages.md in
// its repository): the reader with no network, and the driver against a stand-in for the plugin.

const EIGHT = [40, 41, 42, 43, 44, 45, 46, 47];
const signal = (fields = {}) => ({ type: "signal", bootId: "a", latest: 0, problem: null, us: 0, levels: EIGHT, silent: [], peaks: [], ...fields });
const crossing = (number, fields = {}) => ({ type: "crossing", bootId: "a", number, slot: 2, us: 1400, peak: 90, frequencyMhz: 5732, ...fields });
const health = (lines) => lines.filter((line) => line.kind === "health").map(({ event, timerSlot, from, until: to }) => [event, timerSlot ?? from, to].filter((part) => part !== undefined));

// A reader on a manual clock starting at 0, collecting every line it hands over.
function reading() {
  const clock = manualClock(0);
  const lines = [];
  return { clock, lines, reader: createRotorhazardReader({ clock, onLine: (line) => lines.push(line) }) };
}

test("a crossing is put on our clock from the round trip the timer's was read in", () => {
  const { clock, lines, reader } = reading();
  clock.runUntil(120);
  reader.message({ type: "clock", bootId: "a", t: 100, us: 1000 });
  clock.runUntil(500);
  reader.message(crossing(1));
  const { timerSlot, number, peak, resent, repeat, crossedAtMs } = lines.find((line) => line.kind === "crossing");
  assert.deepStrictEqual({ timerSlot, number, peak, resent, repeat }, { timerSlot: 3, number: 1, peak: 90, resent: false, repeat: false });
  // Asked at 100 and answered at 120, so the timer's 1000 µs is our 110, and 400 µs on is 110.4.
  assert.ok(Math.abs(crossedAtMs - 110.4) < 0.001, crossedAtMs);
});

test("crossings that never came are missed, found by the next one or by the count in the signal", () => {
  const { lines, reader } = reading();
  reader.message(signal());
  reader.message(crossing(2));
  reader.message(signal({ latest: 3 }));
  assert.deepStrictEqual(health(lines), [["missed", 1, 1], ["missed", 3, 3]]);
  reader.message({ type: "resent", bootId: "b", crossings: [crossing(1)] });
  assert.strictEqual(lines.filter((line) => line.resent).length, 0, "from before a restart");
  reader.message({ type: "resent", bootId: "a", crossings: [crossing(1), crossing(2), crossing(3)] });
  assert.deepStrictEqual(lines.filter((line) => line.resent).map(({ number, repeat }) => [number, repeat]), [[1, false], [2, true], [3, false]]);
});

test("a receiver that stops answering has no level, and is told of once, until it is back", () => {
  const { lines, reader } = reading();
  const without = signal({ levels: [40, null, ...EIGHT.slice(2)], silent: [1] });
  [signal(), without, without, signal()].forEach((message) => reader.message(message));
  assert.deepStrictEqual(health(lines), [["slot-quiet", 2], ["slot-heard", 2]]);
  assert.deepStrictEqual(lines.filter((line) => line.kind === "signal")[1].levels, [40, null, ...EIGHT.slice(2)]);
});

test("on a timer with four receivers the other four timer slots aren't answering, told of once", () => {
  const { lines, reader } = reading();
  const four = signal({ levels: EIGHT.slice(0, 4) });
  [four, four].forEach((message) => reader.message(message));
  assert.deepStrictEqual(health(lines), [5, 6, 7, 8].map((timerSlot) => ["slot-quiet", timerSlot]));
  assert.deepStrictEqual(lines.find((line) => line.kind === "signal").levels, [...EIGHT.slice(0, 4), null, null, null, null]);
});

test("carried on from a race log, it knows the numbering, the clock and the receivers already told of", () => {
  const before = reading();
  before.clock.runUntil(120);
  before.reader.message({ type: "clock", bootId: "a", t: 100, us: 1000 });
  before.reader.message(crossing(1));
  before.reader.message(signal({ latest: 1, silent: [1] }));

  const { clock, lines, reader } = reading();
  clock.runUntil(30_000);
  reader.recall(before.lines);
  assert.deepStrictEqual(lines, [], "nothing in the log is handed on again");
  reader.message(signal({ latest: 3, silent: [1] }));
  assert.deepStrictEqual(health(lines), [["missed", 2, 3]]);
  reader.message(signal({ bootId: "b", silent: [1] }));
  assert.deepStrictEqual(health(lines).at(-1), ["restarted"]);
});

test("a message that isn't one is garbled", () => {
  const { lines, reader } = reading();
  [null, "text", { odd: true }].forEach((message) => reader.message(message));
  assert.deepStrictEqual(health(lines), [["garbled"], ["garbled"], ["garbled"]]);
});

test("a message without what race control needs of it is garbled, not passed on", () => {
  const { lines, reader } = reading();
  const clockRead = { type: "clock", bootId: "a", t: 100, us: 1000 };
  const broken = [
    { type: "hello", bootId: "a", latest: 0 },
    signal({ levels: null }),
    signal({ levels: [40, "x"] }),
    signal({ silent: undefined }),
    signal({ latest: null }),
    crossing(1, { slot: "2" }),
    crossing(1, { us: null }),
    crossing("1"),
    { ...clockRead, t: null },
    { ...clockRead, us: "x" },
    { type: "slot", slot: -1 },
    { type: "resent", bootId: "a" },
    { type: "resent", bootId: "a", crossings: [crossing(1), null] },
  ];
  broken.forEach((message) => reader.message(message));
  assert.deepStrictEqual(lines.map((line) => line.event), broken.map(() => "garbled"));
});

// A stand-in for RotorHazard with the plugin, with `receivers` of them. `hello` replaces fields of
// its hello, or is null for RotorHazard without the plugin. `replyTo(message, nth)` says how the nth
// change is answered: true, false to refuse it, changing nothing, or null for no answer.
async function standIn({ receivers = 8, hello = {}, replyTo = () => true } = {}) {
  const slots = Array.from({ length: receivers }, (_, slot) => ({ slot, frequencyMhz: 5658, enter: 96, exit: 80 }));
  const heard = [];
  const crossings = [];
  let sets = 0;
  const server = http.createServer();
  const io = new Server(server);
  io.on("connection", (socket) => {
    const say = (message) => socket.emit("lapstream", message);
    const answers = {
      hello: () => hello && say({ type: "hello", messages: 1, plugin: "0.1.0", rotorhazard: "4.5.2", bootId: "a", latest: crossings.length, problem: null, us: 0, slots, ...hello }),
      clock: ({ t }) => say({ type: "clock", t, us: 0, bootId: "a" }),
      resend: ({ since }) => say({ type: "resent", bootId: "a", crossings: crossings.filter(({ number }) => number > since) }),
      set(message) {
        const taken = message.slots.every(({ slot }) => slot < receivers) && replyTo(message, (sets += 1));
        if (taken) message.slots.forEach((wanted) => say({ type: "slot", ...Object.assign(slots[wanted.slot], wanted) }));
        if (taken !== null) say({ type: "set", id: message.id, taken });
      },
    };
    socket.on("lapstream", (message) => {
      heard.push(message);
      answers[message.type](message);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    port: server.address().port,
    heard,
    crossings,
    changes: () => heard.filter((message) => message.type === "set").map((message) => message.slots),
    say: (message) => io.emit("lapstream", message),
    dropConnection: () => io.sockets.sockets.forEach((socket) => socket.conn.close()),
    close: () => io.close(),
  };
}

// A driver on `clock` started connecting to a stand-in made with `options`, both closed when test
// `t` ends, with every line it has handed over.
async function connecting(t, options, clock = realClock) {
  const timer = await standIn(options);
  const lines = [];
  const driver = createRotorhazardDriver({ clock, onLine: (line) => lines.push(line), answerWithinMs: 300 });
  t.after(() => {
    driver.close();
    timer.close();
  });
  driver.connect({ host: "127.0.0.1", port: timer.port });
  return { timer, driver, lines, had: (event) => lines.some((line) => line.event === event) };
}
async function connected(t, options) {
  const all = await connecting(t, options);
  await until(() => all.had("connected"));
  return all;
}

test("a race's setup goes in one change, a timer slot out of use parked where its background can be measured", async (t) => {
  const { timer, driver, lines, had } = await connected(t);
  driver.setExitBelow(10);
  driver.setFrequency(3, 5732);
  driver.setThreshold(3, 100);
  driver.setFrequency(8, null);
  await until(() => lines.filter((line) => line.record === "slot").length === 2);
  assert.deepStrictEqual(timer.changes(), [[{ slot: 2, frequencyMhz: 5732, enter: 100, exit: 90 }, { slot: 7, frequencyMhz: 5945 }]]);
  assert.ok(!had("refused") && !had("unanswered"));
});

test("on a timer with four receivers the timer slots past them aren't asked for, unless a pilot is on one", async (t) => {
  const { timer, driver, had, lines } = await connected(t, { receivers: 4 });
  for (let timerSlot = 1; timerSlot <= 8; timerSlot += 1) driver.setFrequency(timerSlot, timerSlot === 1 ? 5658 : null);
  await until(() => timer.changes().length === 1);
  assert.deepStrictEqual(timer.changes()[0].map(({ slot }) => slot), [0, 1, 2, 3]);
  driver.setFrequency(6, 5800);
  await until(() => had("refused"));
  assert.deepStrictEqual(health(lines).filter(([event]) => event === "refused"), [["refused", 6]]);
});

test("a change refused or never answered is said of its timer slot", async (t) => {
  const refusing = await connected(t, { replyTo: () => false });
  refusing.driver.setFrequency(1, 5658);
  const silent = await connected(t, { replyTo: () => null });
  silent.driver.setFrequency(2, 5658);
  await until(() => refusing.had("refused") && silent.had("unanswered"));
  assert.strictEqual(silent.timer.changes().length, 2, "sent again before it is given up on");
});

test("crossings from while the connection was down are asked for once it is back, and the setup sent again", async (t) => {
  const { timer, driver, lines, had } = await connected(t);
  driver.setFrequency(1, 5658);
  await until(() => timer.changes().length === 1);
  timer.dropConnection();
  await until(() => had("disconnected"));
  timer.crossings.push(crossing(1), crossing(2));
  await until(() => lines.filter((line) => line.kind === "crossing").length === 2);
  assert.deepStrictEqual(lines.filter((line) => line.kind === "crossing").map(({ number, resent }) => [number, resent]), [[1, true], [2, true]]);
  await until(() => timer.changes().length === 2);
});

test("a plugin it can't use is said, not taken as a timer: another version, or one with no crossings", async (t) => {
  const why = async (hello) => {
    const { lines, had } = await connecting(t, { hello });
    await until(() => had("failed"));
    assert.ok(!had("connected"));
    return lines.find((line) => line.event === "failed").message;
  };
  assert.match(await why({ messages: 2 }), /update Lapstream/);
  assert.match(await why({ messages: 0 }), /too old/);
  assert.match(await why({ problem: "no-callback" }), /can't get crossings/);
  assert.match(await why({ problem: "no-receivers" }), /no receivers/);
});

test("a plugin whose hello can't be read is said, not taken as a timer", { timeout: 5000 }, async (t) => {
  const { lines, had } = await connecting(t, { hello: { slots: undefined } });
  await until(() => had("failed"));
  assert.ok(!had("connected"));
  assert.match(lines.find((line) => line.event === "failed").message, /can't read/);
});

test("a plugin that stops being able to give crossings is no longer connected", async (t) => {
  const { timer, lines, had } = await connected(t);
  timer.say(signal({ problem: "no-callback" }));
  await until(() => had("failed"));
  assert.deepStrictEqual(health(lines), [["connected"], ["disconnected"], ["failed"]]);
});

test("RotorHazard without the plugin is said, and the connection made again", async (t) => {
  const clock = manualClock(0);
  const { timer, lines, had } = await connecting(t, { hello: null }, clock);
  // The manual clock runs with the real one's turns, so the test needn't take the ten seconds.
  await until(() => {
    clock.runUntil(clock.now() + 250);
    return had("failed");
  });
  assert.match(lines.find((line) => line.event === "failed").message, /4\.4\.0 or later, the plugin is installed/);
  const asked = timer.heard.length;
  await until(() => {
    clock.runUntil(clock.now() + 250);
    return timer.heard.length > asked;
  });
});
