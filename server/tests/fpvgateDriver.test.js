const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { once } = require("events");
const path = require("path");
const WebSocket = require("ws");
const { createFpvgateReader, createFpvgateDriver } = require("../services/fpvgate/driver");
const { manualClock, realClock } = require("../services/clock");
const { playFpvgateCapture } = require("../services/timing/playback");
const { readNdjson } = require("../services/timing/raceLog");
const { until } = require("./fpvgateStandIn");

// The FPVGate driver, against crafted messages shaped as a timer on v1.9.1-rc.1 sends them and a
// recording of a real one (the reader, with no network), and against a stand-in timer (the
// driver's connection and HTTP writes). The comment at the top of services/fpvgate/driver.js says
// what a real timer showed.

// A reader on a manual clock starting at 0, collecting every line it hands over.
function reading() {
  const clock = manualClock(0);
  const lines = [];
  const reader = createFpvgateReader({ clock, onLine: (line) => lines.push(line) });
  return { clock, lines, reader };
}

test("a pass becomes a crossing on our clock, from the ping's round trip", () => {
  const { clock, lines, reader } = reading();
  reader.connected();
  reader.message({ type: "hello", bootId: 7, us: 0, gateId: "g1" });
  clock.runUntil(100); // the ping went at our 100
  clock.runUntil(120); // and its answer took 20 ms to come back
  reader.message({ type: "pong", bootId: 7, us: 1000, t: 100 }, { sentAtMs: 100 });
  // measured at the round trip's midpoint: the timer's 1000us is our 110
  clock.runUntil(500);
  reader.message({ type: "pass", bootId: 7, seq: 1, slot: 2, us: 1400, peak: 90, rawPeak: 360 });

  const crossing = lines.find((line) => line.kind === "crossing");
  assert.strictEqual(crossing.timerSlot, 3);
  assert.strictEqual(crossing.number, 1);
  assert.strictEqual(crossing.timerUs, 1400);
  assert.strictEqual(crossing.peak, 90);
  assert.strictEqual(crossing.resent, false);
  assert.strictEqual(crossing.repeat, false);
  // 1400us on the timer is 400us after the pong's 1000us reading, taken at our 110: our 110.4
  assert.ok(Math.abs(crossing.crossedAtMs - 110.4) < 0.001, crossing.crossedAtMs);
});

test("a gap in sequence numbers is missed, and what follows a replay is flagged resent", () => {
  const { lines, reader } = reading();
  reader.message({ type: "pass", seq: 1, slot: 0, us: 0, peak: 1 });
  reader.message({ type: "pass", seq: 3, slot: 0, us: 0, peak: 1 });

  const missed = lines.find((line) => line.kind === "health" && line.event === "missed");
  assert.deepStrictEqual(missed, { kind: "health", atMs: 0, event: "missed", from: 2, until: 2 });

  reader.replaying(true);
  reader.message({ type: "pass", seq: 2, slot: 0, us: 0, peak: 1 });
  reader.message({ type: "pass", seq: 2, slot: 0, us: 0, peak: 1 }); // the live one, arrived after all
  const [first, second] = lines.filter((line) => line.kind === "crossing" && line.number === 2);
  assert.deepStrictEqual([first.resent, first.repeat], [true, false]);
  assert.deepStrictEqual([second.resent, second.repeat], [true, true]);
});

test("passes the timer counted while the connection was down are missed as soon as it is back", () => {
  const { lines, reader } = reading();
  const missed = () => lines.filter((line) => line.event === "missed").map(({ from, until }) => ({ from, until }));
  reader.connected();
  reader.message({ type: "hello", bootId: 7, us: 0, latestPassSeq: 2 });
  reader.message({ type: "pass", bootId: 7, seq: 3, slot: 0, us: 0, peak: 1 });
  reader.disconnected();
  reader.connected();
  reader.message({ type: "hello", bootId: 7, us: 0, latestPassSeq: 5 });
  // 1 and 2 came before the first connection, so only 4 and 5 are missed.
  assert.deepStrictEqual(missed(), [{ from: 4, until: 5 }]);
  // A pong's count, too: one the timer counted but never sent.
  reader.message({ type: "pong", bootId: 7, us: 0, latestPassSeq: 6, t: 0 }, { sentAtMs: 0 });
  assert.deepStrictEqual(missed(), [
    { from: 4, until: 5 },
    { from: 6, until: 6 },
  ]);
});

test("out of touch for longer than its timing lease, it says from when the timer wasn't timing", () => {
  const { clock, lines, reader } = reading();
  const lapses = () => lines.filter((line) => line.event === "lapsed").map(({ atMs, fromMs }) => [fromMs, atMs]);
  const backAt = (atMs, from = reader) => {
    from.disconnected();
    clock.runUntil(atMs);
    from.connected();
  };
  reader.connected();
  reader.message({ type: "hello", bootId: 7, us: 0 });
  clock.runUntil(5000);
  reader.message({ type: "pong", bootId: 7, us: 1000, t: 4990 }, { sentAtMs: 4990 });
  backAt(19_000);
  assert.deepStrictEqual(lapses(), [], "back within the lease its last ping gave it");
  backAt(40_000);
  assert.deepStrictEqual(lapses(), [[34_000, 40_000]]);

  // Race control stopped and started again: what it knew of the lease comes from the race log.
  const again = createFpvgateReader({ clock, onLine: (line) => lines.push(line) });
  again.recall([{ kind: "clock", atMs: 41_000, raw: { type: "pong", bootId: 7, us: 2000, t: 41_000 } }]);
  clock.runUntil(100_000);
  again.connected();
  assert.deepStrictEqual(lapses().at(-1), [56_000, 100_000]);
});

test("carried on from a race log, it knows the timer's clock and numbering, and asks again for what never came", () => {
  const before = reading();
  before.reader.connected();
  before.reader.message({ type: "hello", bootId: 7, us: 0, latestPassSeq: 0 });
  before.clock.runUntil(120);
  before.reader.message({ type: "pong", bootId: 7, us: 1000, t: 100, latestPassSeq: 0 }, { sentAtMs: 100 });
  before.clock.runUntil(500);
  before.reader.message({ type: "pass", bootId: 7, seq: 1, slot: 2, us: 1400, peak: 90 });
  before.reader.message({ type: "pass", bootId: 7, seq: 4, slot: 2, us: 2400, peak: 90 });

  const { clock, lines, reader } = reading();
  clock.runUntil(30000);
  reader.recall(before.lines);
  assert.deepStrictEqual(lines, [], "nothing in the log is handed on again");
  reader.connected();
  reader.message({ type: "hello", bootId: 7, us: 0, latestPassSeq: 6 });
  assert.deepStrictEqual(lines.filter((line) => line.event === "missed").map(({ from, until }) => [from, until]), [[2, 6]]);
  reader.replaying(true);
  reader.message({ type: "pass", bootId: 7, seq: 5, slot: 2, us: 3000, peak: 90 });
  assert.deepStrictEqual(
    lines.filter((line) => line.kind === "crossing").map(({ number, crossedAtMs, repeat }) => ({ number, crossedAtMs, repeat })),
    [{ number: 5, crossedAtMs: 112, repeat: false }],
    "on our clock before it has been read again"
  );
  reader.message({ type: "hello", bootId: 8, us: 0, latestPassSeq: 0 });
  assert.ok(lines.some((line) => line.event === "restarted"), "a timer switched off meanwhile is known by its boot id");
});

test("a changed boot id is a restart", () => {
  const { lines, reader } = reading();
  reader.message({ type: "hello", bootId: 1, us: 0, gateId: "g1" });
  reader.message({ type: "hello", bootId: 2, us: 0, gateId: "g1" });
  assert.ok(lines.some((line) => line.kind === "health" && line.event === "restarted"));
});

test("a message with no event name is garbled", () => {
  const { lines, reader } = reading();
  reader.message({ odd: true });
  assert.deepStrictEqual(
    lines.map((line) => line.event),
    ["garbled"]
  );
});

test("a message without what race control needs of it is garbled, not passed on", () => {
  const { lines, reader } = reading();
  const broken = [null, 5, [], { type: "pass" }, { type: "pass", slot: "3", us: 1, seq: 1 }, { type: "pass", slot: 0, us: null, seq: 1 }, { type: "rssi" }, { type: "rssi", rssi: [1, null] }, { type: "slot", slot: -1 }];
  broken.forEach((message) => reader.message(message));
  assert.deepStrictEqual(lines.map((line) => line.event), broken.map(() => "garbled"));
});

// The guided run of a test timer on its own, stages 1 and 2 (docs/timing-hardware-testing.md),
// played as the driver would hear it on its one connection. The fixture is that recording with
// the signal thinned to its first message each second on each connection, the timer's
// MAC-derived ids replaced with zeros, and the keys typed at the tool left out.
const { lines: recording } = readNdjson(path.join(__dirname, "fixtures", "fpvgate", "fpvgate-2026-12-21T14-36-17.ndjson"));
// A recording line's time on our clock, as playback has it.
const recordedAt = (line) => Date.parse(recording[0].at) - recording[0].ms + line.ms;

// Every driver line the guided run plays back as.
function played() {
  const lines = [];
  playFpvgateCapture(recording, { onLine: (line) => lines.push(line) }).clock.runUntil(Infinity);
  return lines;
}

// Whether `line` came while the guided step titled `title` ran.
function during(title, line) {
  const [started, ended] = recording.filter((step) => step.kind === "step" && step.title === title).map(recordedAt);
  return line.atMs >= started && line.atMs <= ended;
}

test("every message in the guided run is one the reader knows, and each signal has all 8 timer slots", () => {
  const lines = played();
  assert.ok(!lines.some((line) => line.event === "garbled"));
  // Beside its hellos and its timer slots' setups, the timer's one other message was the error it
  // answered the tool's asking for 60 signal messages a second with, past its 50.
  const records = lines.filter((line) => line.kind === "device");
  assert.deepStrictEqual([...new Set(records.map((line) => line.record))].sort(), ["error", "hello", "slot"]);
  assert.ok(during("The signal stream", records.find((line) => line.record === "error")));
  const signals = lines.filter((line) => line.kind === "signal");
  assert.ok(signals.length > 0 && signals.every((line) => line.levels.length === 8));
});

test("the passes the highest gain set off are numbered from 1, each put on our clock at its peak", () => {
  const crossings = played().filter((line) => line.kind === "crossing");
  assert.deepStrictEqual(
    crossings.map((c) => c.number),
    Array.from({ length: 12 }, (_, idx) => idx + 1)
  );
  assert.ok(crossings.every((c) => during("Gain, without a drone", c) && !c.resent && !c.repeat));
  // The two timer slots the gain swamped, the first and the last (the step's finding).
  assert.deepStrictEqual([...new Set(crossings.map((c) => c.timerSlot))].sort(), [1, 8]);
  // The last to arrive, 12.3 s from enter to exit, peaked before the second arrived.
  assert.ok(crossings.every((c) => c.crossedAtMs < c.atMs));
  assert.ok(crossings[11].crossedAtMs < crossings[1].atMs);
  // Each pass's exit, on our clock, comes just before the timer's `exit` message saying so.
  const exits = recording.filter((line) => line.data?.type === "exit");
  for (const c of crossings) {
    const exit = exits.find((line) => line.data.slot === c.raw.slot && line.data.us === c.raw.exitUs);
    const lateMs = recordedAt(exit) - (c.crossedAtMs + (c.raw.exitUs - c.raw.us) / 1000);
    assert.ok(lateMs > 0 && lateMs < 100, `pass ${c.number}'s exit message came ${lateMs} ms after it`);
  }
});

test("the timer switched off and on: the drop, the tries while it was off, and its new boot id", () => {
  const health = played().filter((line) => line.kind === "health");
  assert.deepStrictEqual(
    health.map((line) => line.event),
    ["connected", "disconnected", "failed", "failed", "failed", "failed", "connected", "lapsed", "restarted", "disconnected"]
  );
  // The last is the tool stopping; the rest of the drop and the restart were in the step.
  assert.ok(health.slice(1, -1).every((line) => during("Switched off and on", line)));
});

// A stand-in timer: a WebSocket at /api/v1/ws sending `hello` on connect and `pong` for a ping,
// each with `counted.passes` as its count of passes, and keeping in `ops` what it was sent; and
// an HTTP POST /api/v1/slots that sends each timer slot changed back as a `slot` event, then answers
// ok, as a real one does. `replyTo(body, nth)` can say otherwise for the nth request: a status to
// refuse it with, changing nothing; "lost", as one that never arrived; or "late", taken but never
// answered. `confirms(setup)` can change what is sent back for a timer slot, or be null to send
// nothing. While `link.silent`, nothing it sends arrives and nothing closes, as with a cable pulled at
// a switch.
async function standInTimer({ replyTo = () => 200, confirms = (setup) => setup } = {}) {
  const setups = Array.from({ length: 8 }, (_, slot) => ({ slot, frequencyMhz: 5658, enter: 72, exit: 68 }));
  const posts = [];
  const ops = [];
  const counted = { passes: 0 };
  const link = { silent: false };
  let ws = null;
  const server = http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== "/api/v1/slots") {
      res.writeHead(404);
      return res.end();
    }
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const parsed = JSON.parse(body);
      posts.push(parsed);
      const reply = replyTo(parsed, posts.length);
      if (reply === "lost") return;
      if (reply !== 200 && reply !== "late") return void res.writeHead(reply).end(JSON.stringify({ error: "invalid slot configuration" }));
      for (const change of parsed.slots) {
        Object.assign(setups[change.slot], change);
        const said = link.silent ? null : confirms(setups[change.slot]);
        if (said) ws?.send(JSON.stringify({ type: "slot", ...said }));
      }
      if (reply === 200) res.end(JSON.stringify({ ok: true }));
    });
  });
  const wss = new WebSocket.Server({ server, path: "/api/v1/ws" });
  wss.on("connection", (socket) => {
    ws = socket;
    socket.send(JSON.stringify({ type: "hello", bootId: 1, us: 0, gateId: "stand-in", nodesMax: 8, latestPassSeq: counted.passes }));
    socket.on("message", (raw) => {
      if (link.silent) return;
      const msg = JSON.parse(raw.toString());
      ops.push(msg);
      if (msg.op === "ping") socket.send(JSON.stringify({ type: "pong", t: msg.t, us: 0, bootId: 1, latestPassSeq: counted.passes }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    server.closeAllConnections();
    server.close();
  };
  return { port: server.address().port, posts, ops, counted, link, close, dropConnection: () => ws?.close(), send: (message) => ws.send(JSON.stringify(message)) };
}

// A driver on `clock` connected to a stand-in timer made with `standInOptions`, both closed when
// test `t` ends, with every line the driver has handed over. It waits half a second for an
// answer, so a test of one that never comes needn't take six; less, and a first request under load
// can be late.
async function connectedToTimer(t, standInOptions, clock = realClock) {
  const standIn = await standInTimer(standInOptions);
  const lines = [];
  const driver = createFpvgateDriver({ clock, onLine: (line) => lines.push(line), answerWithinMs: 500 });
  t.after(() => {
    driver.close();
    standIn.close();
  });
  driver.connect({ host: "127.0.0.1", port: standIn.port });
  await until(() => lines.some((line) => line.kind === "health" && line.event === "connected"));
  return { standIn, driver, lines };
}

// The timer slots whose change was refused or unanswered, in the order reported: "3 refused".
const problemsIn = (lines) => lines.filter((line) => ["refused", "unanswered"].includes(line.event)).map(({ timerSlot, event }) => `${timerSlot} ${event}`);
const confirmationsOf = (lines, timerSlot) => lines.filter((line) => line.record === "slot" && line.timerSlot === timerSlot);

test("a race's setup, every timer slot's channel and threshold, goes to the timer in one request", async (t) => {
  const { standIn, driver, lines } = await connectedToTimer(t);
  driver.setExitBelow(5);
  driver.setFrequency(8, null);
  driver.setFrequency(3, 5732);
  driver.setThreshold(3, 70);
  driver.setFrequency(4, 5769);
  driver.setThreshold(4, 80);
  await until(() => [3, 4, 8].every((timerSlot) => confirmationsOf(lines, timerSlot).length));

  assert.deepStrictEqual(
    standIn.posts.map((post) => post.slots),
    [
      [
        { slot: 7, frequencyMhz: 0 },
        { slot: 2, frequencyMhz: 5732, enter: 70, exit: 66 },
        { slot: 3, frequencyMhz: 5769, enter: 80, exit: 76 },
      ],
    ],
    "exit 5% below, rounded down"
  );
  assert.deepStrictEqual(problemsIn(lines), []);
});

test("a change made while a request is on its way waits for it, and only the newest is sent", async (t) => {
  let answered = 0;
  const { standIn, driver, lines } = await connectedToTimer(t, { replyTo: (body, nth) => (nth === 1 ? "late" : (answered += 1) && 200) });
  driver.setFrequency(1, 5658);
  await until(() => standIn.posts.length === 1);
  driver.setFrequency(1, 5695);
  driver.setFrequency(1, 5732);
  assert.strictEqual(standIn.posts.length, 1);
  await until(() => answered === 1);
  assert.deepStrictEqual(standIn.posts[1].slots, [{ slot: 0, frequencyMhz: 5732 }]);
  assert.deepStrictEqual(problemsIn(lines), [], "the first was confirmed, though never answered");
});

test("a request refused for one timer slot is sent again a timer slot at a time, so the others are still set", async (t) => {
  const outOfRange = (body) => body.slots.some((slot) => slot.frequencyMhz > 5917);
  const { driver, lines } = await connectedToTimer(t, { replyTo: (body) => (outOfRange(body) ? 400 : 200) });
  driver.setFrequency(1, 5658);
  driver.setFrequency(2, 5945);
  driver.setFrequency(3, 5732);
  await until(() => confirmationsOf(lines, 1).length && confirmationsOf(lines, 3).length);
  assert.deepStrictEqual(problemsIn(lines), ["2 refused"]);
});

test("a request the timer never answers is sent again once, then said for the timer slots it didn't confirm", async (t) => {
  const once = await connectedToTimer(t, { replyTo: (body, nth) => (nth === 1 ? "lost" : 200) });
  once.driver.setFrequency(1, 5732);
  await until(() => confirmationsOf(once.lines, 1).length);
  assert.deepStrictEqual(problemsIn(once.lines), []);

  const never = await connectedToTimer(t, { replyTo: () => "late", confirms: (setup) => (setup.slot === 1 ? null : setup) });
  never.driver.setFrequency(1, 5658);
  never.driver.setFrequency(2, 5695);
  await until(() => problemsIn(never.lines).length);
  assert.deepStrictEqual(problemsIn(never.lines), ["2 unanswered"]);
  assert.deepStrictEqual(never.standIn.posts.map((post) => post.slots.map(({ slot }) => slot)), [[0, 1], [1]]);
});

test("a timer slot that comes back set to something else is refused, however soon it says so", async (t) => {
  const { driver, lines } = await connectedToTimer(t, { confirms: (setup) => ({ ...setup, frequencyMhz: 5800 }) });
  driver.setFrequency(1, 5732);
  await until(() => problemsIn(lines).length);
  assert.deepStrictEqual(problemsIn(lines), ["1 refused"]);
});

test("every enter goes with an exit below it, at least one level below, and a new percentage sends each enter again at once", async (t) => {
  const { standIn, driver } = await connectedToTimer(t);
  assert.throws(() => driver.setThreshold(1, 72), /exit percentage has to be set/, "no exit to send it with yet");
  driver.setExitBelow(0);
  driver.setThreshold(1, 72);
  driver.setThreshold(2, 1);
  await until(() => standIn.posts.length >= 1);
  assert.deepStrictEqual(
    standIn.posts[0].slots,
    [
      { slot: 0, enter: 72, exit: 71 },
      { slot: 1, enter: 1, exit: 0 },
    ],
    "at 0% exit still sits a level below"
  );

  driver.setExitBelow(10);
  await until(() => standIn.posts.length >= 2);
  assert.deepStrictEqual(standIn.posts[1].slots, [
    { slot: 0, enter: 72, exit: 64 },
    { slot: 1, enter: 1, exit: 0 },
  ]);
});

test("a timer slot the timer isn't meant to have is no reason to stop", async (t) => {
  const { standIn, lines } = await connectedToTimer(t);
  standIn.send({ type: "slot", slot: 200, frequencyMhz: 5800 });
  await until(() => confirmationsOf(lines, 201).length > 0);
});

test("a change the timer accepts but never confirms isn't reported as unanswered", async (t) => {
  const { standIn, driver, lines } = await connectedToTimer(t, { confirms: (setup) => (setup.slot === 1 ? null : setup) });
  driver.setFrequency(2, 5800);
  await until(() => standIn.posts.length >= 1);

  // Nothing else ever says what the API's slot 1 became, so `confirm` has nothing to compare
  // against; the write just never gets a `slot` line confirming it. Send a harmless change to
  // another timer slot to prove the stream itself is still alive.
  driver.setFrequency(3, 5658);
  await until(() => confirmationsOf(lines, 3).length);
  assert.deepStrictEqual(problemsIn(lines), [], "the request itself was answered");
});

test("a dropped connection is made again, and asks for the passes the timer counted while it was down", async (t) => {
  const { standIn, lines } = await connectedToTimer(t);
  await until(() => lines.some((line) => line.kind === "clock")); // the first pong, counting none
  standIn.counted.passes = 3;
  standIn.dropConnection();
  await until(() => lines.filter((line) => line.kind === "health" && line.event === "connected").length >= 2);
  await until(() => standIn.ops.some((op) => op.op === "replay"));
  assert.deepStrictEqual(
    standIn.ops.filter((op) => op.op === "replay"),
    [{ op: "replay", since: 0 }]
  );
  const health = lines.filter((line) => line.kind === "health").map(({ event, from, until: to }) => (event === "missed" ? `missed ${from} to ${to}` : event));
  assert.deepStrictEqual(health, ["connected", "disconnected", "connected", "missed 1 to 3"]);
});

test("a link that goes silent without closing is given up and made again, not left waiting on the computer", async (t) => {
  const clock = manualClock(0);
  const { standIn, lines } = await connectedToTimer(t, {}, clock);
  await until(() => lines.some((line) => line.kind === "clock"));
  const health = () => lines.filter((line) => line.kind === "health").map((line) => line.event);
  standIn.link.silent = true;

  clock.runUntil(6000);
  assert.deepStrictEqual(health(), ["connected", "quiet"], "quiet a while is only reported");
  clock.runUntil(60_000);
  await until(() => health().includes("disconnected"));
  standIn.link.silent = false;
  clock.runUntil(clock.now());
  await until(() => health().filter((event) => event === "connected").length === 2);
  assert.deepStrictEqual(health(), ["connected", "quiet", "disconnected", "connected", "lapsed"]);
});
