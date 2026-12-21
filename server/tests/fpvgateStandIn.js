const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { once } = require("events");
const WebSocket = require("ws");
const { createRecording } = require("../services/laprf/capture");
const { captureFpvgate } = require("../services/fpvgate/capture");

// A stand-in FPVGate timer on this machine, serving the v1 timing API as a timer on v1.9.1-rc.1
// does, for the capture tool's tests (fpvgateCapture.test.js, fpvgateGuide.test.js); and `until`,
// which the driver's tests use too.

const PASS = { type: "pass", bootId: 1, seq: 7, slot: 2, frequencyMhz: 5732, us: 123456789, peak: 120, rawPeak: 480 };
// From this gain up the receiver is swamped, as the test timer's was at 89 (its highest): every
// timer slot reads high and sits inside a crossing until the gain comes down.
const SWAMPED_FROM_GAIN = 80;
const swamped = (setup) => setup.gain >= SWAMPED_FROM_GAIN;

// The timer's answer to a `POST /api/v1/slots` of `body`, changing `setup` and confirming each
// timer slot changed with a `slot` message through `send` before it answers; refused, as a real
// timer refuses it, for an enter at or below its exit, a frequency out of range but 0 (parked),
// or no timer slot at all. A gain that ends a swamped receiver's crossings sends them as passes.
function writeSlots(setup, body, send) {
  const changed = (body.slots ?? []).map((entry) => ({ ...setup.slots[entry.slot], ...entry }));
  const valid = changed.length && changed.every((slot) => slot.enter > slot.exit && (slot.frequencyMhz === 0 || (slot.frequencyMhz >= 5180 && slot.frequencyMhz <= 5917)));
  if (!valid) return [400, { error: "invalid slot configuration" }];
  const wasSwamped = swamped(setup);
  if (body.gain !== undefined) setup.gain = body.gain;
  if (wasSwamped && !swamped(setup)) {
    setup.slots.filter((slot) => slot.enabled).forEach((slot) => send({ type: "pass", slot: slot.slot, enterUs: 0, exitUs: 12000000, peak: 120 }));
  }
  for (const slot of changed) {
    setup.slots[slot.slot] = { ...slot, enabled: slot.frequencyMhz !== 0 };
    send({ type: "slot", ...setup.slots[slot.slot], gain: setup.gain });
  }
  return [200, { ok: true }];
}

// A stand-in timer with eight timer slots and a gain in `setup`. Unless `silent`, it says hello,
// and once subscribed sends a pass, then signal every 20 ms, and answers each ping; its hello and
// info carry names. `pass(message)` sends a pass, which a replay sends again. `seen.received` is
// every WebSocket message it got, and `seen.connections` how many it took.
async function standInTimer({ silent = false } = {}) {
  const setup = { gain: 30, slots: Array.from({ length: 8 }, (_, slot) => ({ slot, frequencyMhz: 5658 + slot * 37, enabled: true, enter: 72, exit: 68, name: "A pilot" })) };
  const seen = { received: [], connections: 0 };
  const passes = [];
  const subscribed = new Set();
  const send = (message) => subscribed.forEach((socket) => socket.send(JSON.stringify(message)));
  const server = http.createServer(async (req, res) => {
    const answer = (status, body) => res.writeHead(status).end(JSON.stringify(body));
    if (req.url === "/api/v1/info") return answer(200, { gateName: "Someone's timer", radio: { nodesMax: 8, minMhz: 5180, maxMhz: 5917, rssiMax: 255, gain: { value: setup.gain, min: 0, max: 89 } }, slots: setup.slots });
    if (req.method !== "POST" || req.url !== "/api/v1/slots") return answer(404, {});
    let text = "";
    for await (const chunk of req) text += chunk;
    return answer(...writeSlots(setup, JSON.parse(text), send));
  });
  const wss = new WebSocket.Server({ server, path: "/api/v1/ws" });
  const signal = setInterval(() => {
    const levels = setup.slots.map((slot) => (slot.enabled ? (swamped(setup) ? 120 : 33) : 0));
    const inMask = swamped(setup) ? setup.slots.reduce((mask, slot) => (slot.enabled ? mask | (1 << slot.slot) : mask), 0) : 0;
    send({ type: "rssi", us: 0, rssi: levels, inMask });
  }, 20);
  wss.on("connection", (socket) => {
    seen.connections += 1;
    if (!silent) socket.send(JSON.stringify({ type: "hello", schemaVersion: 1, bootId: 1, us: 0, gateName: "Someone's timer" }));
    socket.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      seen.received.push(message);
      if (silent) return;
      if (message.op === "subscribe" && !subscribed.has(socket)) socket.send(JSON.stringify(PASS), () => subscribed.add(socket));
      if (message.op === "ping") socket.send(JSON.stringify({ type: "pong", t: message.t, us: 5000000, bootId: 1 }));
      if (message.op === "replay") {
        passes.filter((pass) => pass.seq > message.since).forEach((pass) => socket.send(JSON.stringify(pass)));
        socket.send(JSON.stringify({ type: "replayEnd" }));
      }
    });
    socket.on("close", () => subscribed.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    clearInterval(signal);
    wss.clients.forEach((socket) => socket.terminate());
    server.close();
  };
  const pass = (message) => {
    passes.push(message);
    send(message);
  };
  return { address: `127.0.0.1:${server.address().port}`, setup, seen, pass, close };
}

// The capture on `timer`, recording to a scratch file, with `options` for captureFpvgate; every
// line it records also goes to `onLine`. Closed after test `t` with the timer, failed or not, as
// a capture left open keeps the test run from ending.
function capturing(t, timer, { onLine = () => {}, ...options } = {}) {
  const recording = createRecording(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fpvgate-")), "capture.ndjson"));
  const capture = captureFpvgate({ address: timer.address, recording, rssiHz: 20, onLine, ...options });
  t.after(() => {
    capture.close();
    timer.close();
    recording.close();
  });
  return capture;
}

// Waits for `check()` to hold, failing after about 5 seconds.
const until = async (check) => {
  for (let i = 0; i < 250 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(check(), "timed out");
};

module.exports = { PASS, standInTimer, capturing, until };
