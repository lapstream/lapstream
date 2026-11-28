const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const net = require("net");
const os = require("os");
const path = require("path");
const { once } = require("events");
const { TYPE, encodeRecord, requests } = require("../services/laprf/protocol");
const { createRecording, captureDirect, captureRelay } = require("../services/laprf/capture");

// The capture tool against a stand-in timer on this machine: what it records, what it sends,
// and that the relay passes another timing program's conversation through untouched.

const PASSING = encodeRecord(TYPE.passing, [
  [0x01, "u8", 2],
  [0x21, "u32", 17],
  [0x02, "u64", "987654321"],
]);

// A stand-in timer that sends a passing to each connection and keeps what it is sent.
async function standInTimer() {
  const received = [];
  const sockets = [];
  const server = net.createServer((socket) => {
    sockets.push(socket);
    socket.on("data", (chunk) => received.push(chunk));
    socket.write(PASSING);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    sockets.forEach((s) => s.destroy());
    server.close();
  };
  return { port: server.address().port, received, close };
}

const scratchFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "laprf-")), "capture.ndjson");
const linesOf = (file) => fs.readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const until = async (check) => {
  for (let i = 0; i < 100 && !check(); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(check(), "timed out");
};

test("direct: the timer's records are kept as bytes and decoded, and a request goes out as built", async () => {
  const timer = await standInTimer();
  const recording = createRecording(scratchFile());
  const seen = [];
  const capture = captureDirect({ host: "127.0.0.1", port: timer.port, recording, onLine: (line) => seen.push(line) });
  await until(() => seen.some((line) => line.kind === "record"));
  capture.send("time", requests.time());
  await until(() => timer.received.length);
  capture.close();
  timer.close();
  recording.close();

  const lines = linesOf(recording.file);
  assert.strictEqual(lines.find((line) => line.kind === "bytes").hex, PASSING.toString("hex"));
  const passing = lines.find((line) => line.kind === "record");
  assert.deepStrictEqual(
    [passing.from, passing.name, passing.crcOk, passing.fields.map((f) => f.value)],
    ["timer", "passing", true, [2, 17, "987654321"]]
  );
  assert.ok(lines.find((line) => line.kind === "sent" && line.request === "time"));
  assert.deepStrictEqual(Buffer.concat(timer.received), requests.time());
});

test("relay: both directions pass through unchanged and are recorded, and a second client is turned away", async () => {
  const timer = await standInTimer();
  const recording = createRecording(scratchFile());
  const relay = captureRelay({ host: "127.0.0.1", port: timer.port, listenPort: 0, recording });
  await once(relay, "listening");

  const client = net.connect({ host: "127.0.0.1", port: relay.address().port });
  const heard = [];
  client.on("data", (chunk) => heard.push(chunk));
  await once(client, "connect");
  client.write(requests.rfSetup());
  await until(() => heard.length && timer.received.length);
  const second = net.connect({ host: "127.0.0.1", port: relay.address().port });
  await once(second, "close");

  client.destroy();
  relay.close();
  timer.close();
  await until(() => linesOf(recording.file).some((line) => line.kind === "closed"));
  recording.close();

  assert.deepStrictEqual(Buffer.concat(heard), PASSING, "the client got the timer's bytes as sent");
  assert.deepStrictEqual(Buffer.concat(timer.received), requests.rfSetup(), "and the timer the client's");
  const records = linesOf(recording.file).filter((line) => line.kind === "record");
  assert.deepStrictEqual(records.map((line) => [line.from, line.name]).sort(), [
    ["client", "rfSetup"],
    ["timer", "passing"],
  ]);
  assert.ok(linesOf(recording.file).some((line) => line.kind === "failed" && /second connection/.test(line.message)));
});
