const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { once } = require("events");
const WebSocket = require("ws");
const { createRecording } = require("../services/laprf/capture");
const { captureFpvgate } = require("../services/fpvgate/capture");

// The FPVGate capture tool against a stand-in timer on this machine, serving 1.9.1's timing API:
// what it records from the WebSocket and the HTTP answers, and that it makes a silent connection
// again.

const PASS = { type: "pass", bootId: 1, seq: 7, slot: 2, frequencyMhz: 5732, us: 123456789, peak: 120, rawPeak: 480 };

// A stand-in timer. Unless `silent`, it says hello, sends a pass once subscribed and answers each
// ping; its hello and info carry names. `received` is every WebSocket message it got, and
// `connections` how many it took.
async function standInTimer({ silent = false } = {}) {
  const seen = { received: [], connections: 0 };
  const server = http.createServer((req, res) => {
    if (req.url === "/api/v1/info") return res.end(JSON.stringify({ gateName: "Someone's timer", slots: [{ slot: 0, frequencyMhz: 5658, enter: 72, exit: 68, name: "A pilot" }] }));
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocket.Server({ server, path: "/api/v1/ws" });
  wss.on("connection", (socket) => {
    seen.connections += 1;
    if (!silent) socket.send(JSON.stringify({ type: "hello", schemaVersion: 1, bootId: 1, us: 0, gateName: "Someone's timer" }));
    socket.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      seen.received.push(message);
      if (silent) return;
      if (message.op === "subscribe") socket.send(JSON.stringify(PASS));
      if (message.op === "ping") socket.send(JSON.stringify({ type: "pong", t: message.t, us: 5000000, bootId: 1 }));
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    wss.clients.forEach((socket) => socket.terminate());
    server.close();
  };
  return { address: `127.0.0.1:${server.address().port}`, seen, close };
}

const until = async (check) => {
  for (let i = 0; i < 150 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(check(), "timed out");
};

// The capture on a stand-in timer made with `timerOptions`, recording to a scratch file, with
// `options` for captureFpvgate; `lines` is every line recorded. All of it is closed after test
// `t`, failed or not, as a capture left open keeps the test run from ending.
async function started(t, timerOptions, options = {}) {
  const timer = await standInTimer(timerOptions);
  const recording = createRecording(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fpvgate-")), "capture.ndjson"));
  const lines = [];
  const capture = captureFpvgate({ address: timer.address, recording, rssiHz: 20, onLine: (line) => lines.push(line), ...options });
  t.after(() => {
    capture.close();
    timer.close();
    recording.close();
  });
  return { timer, capture, lines };
}

const messages = (lines, type) => lines.filter((line) => line.kind === "message" && line.data?.type === type);

test("every message is recorded as it arrived, pongs keep their round trip, and names stay out", async (t) => {
  const { capture, lines } = await started(t, {}, { pingEveryMs: 50 });
  const info = await capture.request("info", "GET", "/api/v1/info");
  await until(() => messages(lines, "pass").length && messages(lines, "pong").length);

  assert.deepStrictEqual(messages(lines, "pass")[0].data, PASS);
  assert.ok(messages(lines, "pong")[0].roundTripMs >= 0, "each pong kept with its round trip");
  assert.strictEqual(messages(lines, "hello")[0].data.gateName, "(left out)", "the timer's name isn't recorded");
  assert.strictEqual(messages(lines, "hello")[0].data.schemaVersion, 1, "the rest of the hello is");
  assert.deepStrictEqual(info.data.slots, [{ slot: 0, frequencyMhz: 5658, enter: 72, exit: 68, name: "(left out)" }], "the timer slot's pilot isn't recorded");
});

test("a connection that goes silent is made again, subscribed at the rate last asked for", async (t) => {
  const { timer, capture, lines } = await started(t, { silent: true }, { quietMs: 150, retryMs: 20 });
  await until(() => timer.seen.connections === 1 && timer.seen.received.length === 1);
  capture.resubscribe(5);
  await until(() => timer.seen.connections > 1 && timer.seen.received.length > 2);

  assert.ok(lines.some((line) => line.kind === "failed" && /Nothing from the timer/.test(line.message)));
  assert.strictEqual(timer.seen.received.at(-1).rssiHz, 5);
});
