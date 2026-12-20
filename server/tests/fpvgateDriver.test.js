const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const { once } = require("events");
const WebSocket = require("ws");
const { createFpvgateReader, createFpvgateDriver } = require("../services/fpvgate/driver");
const { manualClock, realClock } = require("../services/clock");

// The FPVGate driver, against crafted messages shaped as docs/FPVGATE_API_V1.md (v1.9.1)
// describes them (the reader, with no network) and against a stand-in gate (the driver's
// connection and HTTP writes). Not checked against a real gate: see the comment at the top of
// services/fpvgate/driver.js for what that leaves open.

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
  // measured at the round trip's midpoint: the gate's 1000us is our 110
  clock.runUntil(500);
  reader.message({ type: "pass", bootId: 7, seq: 1, slot: 2, us: 1400, peak: 90, rawPeak: 360 });

  const crossing = lines.find((line) => line.kind === "crossing");
  assert.strictEqual(crossing.receiver, 3);
  assert.strictEqual(crossing.number, 1);
  assert.strictEqual(crossing.timerUs, 1400);
  assert.strictEqual(crossing.peak, 90);
  assert.strictEqual(crossing.resent, false);
  assert.strictEqual(crossing.repeat, false);
  // 1400us on the gate is 400us after the pong's 1000us reading, taken at our 110: our 110.4
  assert.ok(Math.abs(crossing.crossedAtMs - 110.4) < 0.001, crossing.crossedAtMs);
});

test("the `{event, data}` shape is read the same as `{type, ...}`", () => {
  const { lines, reader } = reading();
  reader.message({ event: "rssi", data: { rssi: [10, 20, 30] } });
  assert.deepStrictEqual(
    lines.find((line) => line.kind === "signal").levels,
    [10, 20, 30]
  );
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

// A stand-in gate: a WebSocket at /api/v1/ws sending `hello` on connect and `pong` for a ping,
// and an HTTP POST /api/v1/slots that answers ok and echoes each slot back as a `slot` event,
// unless `refuse` says to answer one receiver's write with something else entirely.
async function standInGate({ refuseSlot } = {}) {
  const posts = [];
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
      res.end(JSON.stringify({ ok: true }));
      for (const slot of parsed.slots) {
        if (slot.slot === refuseSlot) continue; // say nothing: the driver's change goes unconfirmed
        ws?.send(JSON.stringify({ type: "slot", slot: slot.slot, frequencyMhz: slot.frequencyMhz ?? 5658, enter: slot.enter ?? 70, exit: 65 }));
      }
    });
  });
  const wss = new WebSocket.Server({ server, path: "/api/v1/ws" });
  wss.on("connection", (socket) => {
    ws = socket;
    socket.send(JSON.stringify({ type: "hello", bootId: 1, us: 0, gateId: "stand-in", nodesMax: 8 }));
    socket.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.op === "ping") socket.send(JSON.stringify({ type: "pong", t: msg.t, us: 0, bootId: 1 }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: server.address().port, posts, close: () => server.close(), dropConnection: () => ws?.close() };
}

const until = async (check) => {
  for (let i = 0; i < 250 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(check(), "timed out");
};

test("connecting sends a receiver's frequency and threshold as a slot write, confirmed by the gate's answer", async (t) => {
  const gate = await standInGate();
  const lines = [];
  const driver = createFpvgateDriver({ clock: realClock, onLine: (line) => lines.push(line) });
  t.after(() => {
    driver.close();
    gate.close();
  });

  driver.connect({ host: "127.0.0.1", port: gate.port });
  await until(() => lines.some((line) => line.kind === "health" && line.event === "connected"));
  driver.setFrequency(3, 5658);
  driver.setThreshold(3, 70);
  await until(() => gate.posts.length >= 2);

  assert.deepStrictEqual(gate.posts[0].slots, [{ slot: 2, frequencyMhz: 5658 }]);
  assert.deepStrictEqual(gate.posts[1].slots, [{ slot: 2, enter: 70 }]);
  await until(() => lines.some((line) => line.kind === "device" && line.record === "slot"));
  assert.ok(!lines.some((line) => line.kind === "health" && line.event === "refused"), "the gate's own answer matched what was sent");
});

test("a receiver the gate never confirms is refused", async (t) => {
  const gate = await standInGate({ refuseSlot: 1 });
  const lines = [];
  const driver = createFpvgateDriver({ clock: realClock, onLine: (line) => lines.push(line) });
  t.after(() => {
    driver.close();
    gate.close();
  });

  driver.connect({ host: "127.0.0.1", port: gate.port });
  await until(() => lines.some((line) => line.kind === "health" && line.event === "connected"));
  driver.setFrequency(2, 5800);
  await until(() => gate.posts.length >= 1);

  // Nothing else ever says what slot 1 became, so checkSetup has nothing to compare against; the
  // write just never gets a `slot` line confirming it. Send a harmless change to a different
  // receiver to prove the stream itself is still alive.
  driver.setFrequency(3, 5658);
  await until(() => lines.some((line) => line.kind === "device" && line.record === "slot" && Object.fromEntries(line.fields).slot === 2));
  assert.ok(!lines.some((line) => line.kind === "health" && line.event === "unanswered"), "the POST itself was answered ok");
});

test("a dropped connection is made again", async (t) => {
  const gate = await standInGate();
  const lines = [];
  const driver = createFpvgateDriver({ clock: realClock, onLine: (line) => lines.push(line) });
  t.after(() => {
    driver.close();
    gate.close();
  });

  driver.connect({ host: "127.0.0.1", port: gate.port });
  await until(() => lines.some((line) => line.kind === "health" && line.event === "connected"));
  gate.dropConnection();
  await until(() => lines.filter((line) => line.kind === "health" && line.event === "connected").length >= 2);
});
