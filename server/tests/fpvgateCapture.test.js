const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { once } = require("events");
const { createRecording } = require("../services/laprf/capture");
const { captureFpvgate } = require("../services/fpvgate/capture");

// The FPVGate capture tool against a stand-in timer on this machine, serving 1.9.0's RotorHazard
// interface: what it records from the stream, that it keeps the stream coming, and that it opens
// a silent stream again.

const PASS = { node: 1, us: 123456789, peak: 120, rawPeak: 480 };

// A stand-in timer. As 1.9.0 does, it streams only to a request that asks for an event stream;
// `onStream(res)` writes to each stream opened. It counts its clock reads, and its info names a
// pilot on each slot.
async function standInTimer(onStream) {
  const seen = { clockReads: 0, streams: 0 };
  const streams = [];
  const server = http.createServer((req, res) => {
    if (req.url === "/api/rh/clock") {
      seen.clockReads += 1;
      return res.end(JSON.stringify({ us: 5000000 }));
    }
    if (req.url === "/api/rh/info") return res.end(JSON.stringify({ version: "1.9.0", nodes: [{ frequency: 5658, enter: 72, exit: 68, name: "A pilot" }] }));
    if (req.url === "/api/rh/events" && req.headers.accept === "text/event-stream") {
      seen.streams += 1;
      streams.push(res);
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      return onStream(res);
    }
    res.writeHead(404);
    res.end("File Not Found");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    streams.forEach((res) => res.destroy());
    server.close();
  };
  return { address: `127.0.0.1:${server.address().port}`, seen, close };
}

const until = async (check) => {
  for (let i = 0; i < 150 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(check(), "timed out");
};

// The capture on a stand-in timer (`onStream` as for standInTimer), recording to a scratch file,
// with `options` for captureFpvgate; `seen` is every line recorded. All of it is closed after
// test `t`, failed or not, as a capture left open keeps the test run from ending.
async function started(t, onStream, options = {}) {
  const timer = await standInTimer(onStream);
  const recording = createRecording(path.join(fs.mkdtempSync(path.join(os.tmpdir(), "fpvgate-")), "capture.ndjson"));
  const seen = [];
  const capture = captureFpvgate({ address: timer.address, recording, onLine: (line) => seen.push(line), ...options });
  t.after(() => {
    capture.close();
    timer.close();
    recording.close();
  });
  return { timer, capture, seen };
}

test("a pass split across chunks is recorded whole, the clock is read to keep the stream coming, and pilots' names stay out", async (t) => {
  const text = `event: rhPass\ndata: ${JSON.stringify(PASS)}\n\n`;
  const { timer, capture, seen } = await started(
    t,
    (res) => {
      res.write(text.slice(0, 20));
      setTimeout(() => res.write(text.slice(20)), 50);
    },
    { clockEveryMs: 100 }
  );
  const info = await capture.request("info", "GET", "/api/rh/info");
  await until(() => seen.some((line) => line.kind === "event") && timer.seen.clockReads > 1);

  assert.deepStrictEqual(
    seen.filter((line) => line.kind === "event").map(({ name, data }) => ({ name, data })),
    [{ name: "rhPass", data: PASS }]
  );
  assert.ok(seen.some((line) => line.kind === "clock" && line.us === 5000000 && line.roundTripMs >= 0), "each clock read kept with its round trip");
  assert.deepStrictEqual(info.data.nodes, [{ frequency: 5658, enter: 72, exit: 68 }], "the slot's pilot isn't recorded");
});

test("a stream that goes silent is opened again", async (t) => {
  const { timer, seen } = await started(t, () => {}, { streamQuietMs: 150, retryMs: 20 });
  await until(() => timer.seen.streams > 1);

  assert.ok(seen.some((line) => line.kind === "failed" && line.to === "stream" && /Nothing on the stream/.test(line.message)));
});
