"use strict";

const fs = require("fs");
const net = require("net");
const { createRecordReader, decodeRecord } = require("./protocol");

// Recording a LapRF timer for study (docs/ideas/laprf.md, "At the club: a capture session"), either
// talking to it directly or relaying another timing program's connection to it. Capture only:
// nothing here races, and the relay sends nothing of its own.
//
// A recording is NDJSON, one line per event, each with `at` (wall clock) and `ms` (a monotonic
// clock from the start of the recording, for timing the timer's replies against ours):
//   bytes   every chunk as it arrived, `from` timer or client, in hex: the record of truth,
//           so a recording can be decoded again once the protocol is better known
//   record  a record decoded from those bytes; `junk` for bytes outside any record
//   sent    a request this tool sent the timer
//   note    a line typed while recording ("pass on slot 1 now")
//   connected / closed / failed   the connections

const PORT = 5403;

// Appends lines to `file`, each written at once so a crash loses nothing.
function createRecording(file) {
  const fd = fs.openSync(file, "a");
  const start = process.hrtime.bigint();
  return {
    file,
    write(entry) {
      const line = { at: new Date().toISOString(), ms: Number(process.hrtime.bigint() - start) / 1e6, ...entry };
      fs.writeSync(fd, `${JSON.stringify(line)}\n`);
      return line;
    },
    close: () => fs.closeSync(fd),
  };
}

// Records everything `socket` receives as coming `from` one side, and hands each decoded
// record and stray run of bytes to `onLine` as it is written.
function watch(socket, from, recording, onLine) {
  const reader = createRecordReader();
  socket.on("data", (chunk) => {
    recording.write({ kind: "bytes", from, hex: chunk.toString("hex") });
    reader.push(chunk).forEach((item) => {
      const line = item.raw
        ? recording.write({ kind: "record", from, ...decodeRecord(item.raw) })
        : recording.write({ kind: "junk", from, hex: item.junk.toString("hex") });
      onLine(line);
    });
  });
}

// Talks to the timer at `host`: records what it sends, and sends what `send` is given. A lost
// connection is tried again every 2 seconds until `close`.
function captureDirect({ host, port = PORT, recording, onLine = () => {} }) {
  let socket = null;
  let closing = false;
  const connect = () => {
    socket = net.connect({ host, port });
    socket.setNoDelay(true);
    socket.on("connect", () => onLine(recording.write({ kind: "connected", to: "timer", host, port })));
    socket.on("error", (error) => onLine(recording.write({ kind: "failed", to: "timer", message: error.message })));
    socket.on("close", () => {
      if (closing) return;
      onLine(recording.write({ kind: "closed", to: "timer" }));
      setTimeout(() => !closing && connect(), 2000);
    });
    watch(socket, "timer", recording, onLine);
  };
  connect();
  return {
    // Sends `bytes` as the request named `request`, unless the timer isn't connected.
    send(request, bytes) {
      if (!socket || socket.pending || socket.destroyed) throw new Error("The timer isn't connected");
      socket.write(bytes);
      onLine(recording.write({ kind: "sent", to: "timer", request, hex: bytes.toString("hex") }));
    },
    close() {
      closing = true;
      socket?.destroy();
    },
  };
}

// Sits between another timing program (the client) and the timer: the client connects here
// instead of to the timer, every byte passes through unchanged both ways, and both directions
// are recorded. One client at a time; a second is turned away. Either side closing closes the
// other, so the client sees the timer go when it does. Returns the listening server.
function captureRelay({ host, port = PORT, listenHost = "127.0.0.1", listenPort = PORT, recording, onLine = () => {} }) {
  let active = null;
  const server = net.createServer((client) => {
    if (active) {
      onLine(recording.write({ kind: "failed", from: "client", message: "a second connection was turned away" }));
      client.destroy();
      return;
    }
    const timer = net.connect({ host, port });
    active = client;
    [client, timer].forEach((socket) => socket.setNoDelay(true));
    onLine(recording.write({ kind: "connected", from: "client", peer: `${client.remoteAddress}:${client.remotePort}` }));
    timer.on("connect", () => onLine(recording.write({ kind: "connected", to: "timer", host, port })));
    watch(client, "client", recording, onLine);
    watch(timer, "timer", recording, onLine);
    client.pipe(timer);
    timer.pipe(client);
    const end = (side) => (error) => {
      if (error) onLine(recording.write({ kind: "failed", from: side, message: error.message }));
    };
    client.on("error", end("client"));
    timer.on("error", end("timer"));
    client.on("close", () => timer.destroy());
    timer.on("close", () => {
      client.destroy();
      if (active === client) {
        active = null;
        onLine(recording.write({ kind: "closed", between: "client and timer" }));
      }
    });
  });
  server.listen(listenPort, listenHost);
  return server;
}

module.exports = { createRecording, captureDirect, captureRelay };
