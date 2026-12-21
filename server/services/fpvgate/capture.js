"use strict";

const WebSocket = require("ws");

// Recording an FPVGate timer for study (docs/timing-hardware-testing.md), through the versioned
// timing API firmware 1.9.1 added, `/api/v1`, the one the driver speaks
// (services/fpvgate/driver.js; docs/ideas/timing-system.md, "FPVGate"). Capture only: nothing here
// races, and nothing is saved on the timer unless a request sent says `persist`.
//
// The timer streams only to a client holding its 15-second timing lease, so a ping goes every 5
// seconds, as the driver's does. Each pong is kept with its round trip, for the clock's offset
// from ours and its drift.
//
// A recording is NDJSON, as the LapRF's (services/laprf/capture.js), one line per event:
//   message    a message from the WebSocket as it arrived: `data`, parsed, or `text` when it isn't
//              JSON; a pong also has `roundTripMs`
//   sent       a request this tool made: over HTTP (`method`, `path`, `body`) or on the WebSocket
//              (`message`); the pings are left out
//   answer     the timer's answer to an HTTP request, its `status` and `data` or `text`
//   note       a line typed while recording
//   connected / closed / failed   the WebSocket, or a request that got no answer
//   step / finding   the guided run's steps and what each found (services/fpvgate/guide.js)
// A line from a second connection, made beside the first to see what the timer does with two
// clients, has `connection: "second"`.

const ALL_EVENTS = ["rssi", "enter", "exit", "pass", "race", "slot"];
const PING_EVERY_MS = 5000;
// With signal coming at least once a second and a pong every 5, a connection this long without a
// message has gone, even when nothing says so: it is made again.
const QUIET_MS = 8000;
const RETRY_MS = 2000;
const ANSWER_WITHIN_MS = 3000;
// A timer slot can carry a pilot's name and how to say it, and the timer its owner's name for it.
// They stay out of recordings, which may become test data (AGENTS.md, rule 4), but their keys are
// kept, so a recording still shows where they come.
const NAME_KEYS = new Set(["name", "phonetic", "callsign", "pilot", "gateName"]);

const parsed = (text) => {
  try {
    return { data: JSON.parse(text) };
  } catch {
    return { text };
  }
};

// `value` with every name in it left out, however deep.
function withoutNames(value) {
  if (Array.isArray(value)) return value.map(withoutNames);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, NAME_KEYS.has(key) && typeof inner === "string" ? "(left out)" : withoutNames(inner)]));
}

// The timer's WebSocket at `url`, held open until `close`: made again `retryMs` after a drop, or
// after `quietMs` with nothing from it; pinged every `pingEveryMs`. Every message, and what the
// connection does, goes to `write` as a recording's line; `onOpen()` runs on each connection.
function holdConnection({ url, write, onOpen, pingEveryMs, quietMs, retryMs }) {
  let closing = false;
  let socket = null;
  let retry = null;

  function connect() {
    retry = null;
    const attempt = new WebSocket(url);
    socket = attempt;
    let heardAt = Date.now();
    let opened = false;
    const watchdog = setInterval(() => {
      if (Date.now() - heardAt <= quietMs) return;
      write({ kind: "failed", to: "timer", message: `Nothing from the timer for ${Math.round((Date.now() - heardAt) / 1000)} s` });
      attempt.terminate();
    }, quietMs / 4);
    let pinging = null;

    attempt.on("open", () => {
      opened = true;
      heardAt = Date.now();
      write({ kind: "connected", url });
      onOpen();
      pinging = setInterval(() => attempt.send(JSON.stringify({ op: "ping", t: Math.round(performance.now()) })), pingEveryMs);
    });
    attempt.on("message", (raw) => {
      heardAt = Date.now();
      const message = parsed(raw.toString());
      if (message.data === undefined) return write({ kind: "message", ...message });
      const sentAt = message.data?.type === "pong" ? message.data.t : undefined;
      return write({ kind: "message", data: withoutNames(message.data), ...(typeof sentAt === "number" ? { roundTripMs: performance.now() - sentAt } : {}) });
    });
    attempt.on("error", (error) => opened || write({ kind: "failed", to: "timer", message: error.message }));
    attempt.on("close", () => {
      clearInterval(watchdog);
      clearInterval(pinging);
      if (opened && !closing) write({ kind: "closed" });
      if (!closing) retry = setTimeout(connect, retryMs);
    });
  }

  connect();

  return {
    // Sends `message` on the WebSocket as the request named `name`.
    send(name, message) {
      if (socket?.readyState !== WebSocket.OPEN) return write({ kind: "failed", to: name, message: "Not connected to the timer" });
      const line = write({ kind: "sent", request: name, message });
      socket.send(JSON.stringify(message));
      return line;
    },
    close() {
      closing = true;
      clearTimeout(retry);
      socket?.terminate();
    },
  };
}

// Talks to the timer at `address` ("192.168.7.1", with ":port" for another than 80): holds its
// WebSocket open (holdConnection), subscribed to every event with signal `rssiHz` times a second,
// and makes the requests it is given. Every line goes to `recording` and then to `onLine`, until
// `close`.
function captureFpvgate({ address, recording, rssiHz, onLine = () => {}, pingEveryMs = PING_EVERY_MS, quietMs = QUIET_MS, retryMs = RETRY_MS }) {
  const base = `http://${address}`;
  const write = (entry) => {
    const line = recording.write(entry);
    onLine(line);
    return line;
  };
  const url = `ws://${address}/api/v1/ws`;
  let subscription = { op: "subscribe", rssiHz, events: ALL_EVENTS };
  const connection = holdConnection({ url, write, onOpen: () => connection.send("subscribe", subscription), pingEveryMs, quietMs, retryMs });

  return {
    // Sends `method` to `path` on the timer, with `body` as JSON if given, as the request named
    // `name`, and resolves with the answer's line once it is recorded.
    async request(name, method, path, body) {
      write({ kind: "sent", request: name, method, path, ...(body === undefined ? {} : { body }) });
      try {
        const response = await fetch(base + path, {
          method,
          headers: body === undefined ? {} : { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
        });
        const answer = parsed(await response.text());
        return write({ kind: "answer", request: name, status: response.status, ...(answer.data === undefined ? answer : { data: withoutNames(answer.data) }) });
      } catch (error) {
        return write({ kind: "failed", to: name, message: error.message });
      }
    },
    send: connection.send,
    // Subscribes again with signal `hz` times a second (0 pauses it), now and on every connection
    // after.
    resubscribe(hz) {
      subscription = { ...subscription, rssiHz: hz };
      return connection.send("subscribe", subscription);
    },
    // A second connection beside the first, until its `close`. Subscribed as the first is, unless
    // `subscribe` is false, which leaves it on the timer's own default.
    connectAnother({ subscribe = true } = {}) {
      const tagged = (entry) => write({ ...entry, connection: "second" });
      const another = holdConnection({ url, write: tagged, onOpen: () => subscribe && another.send("subscribe", subscription), pingEveryMs, quietMs, retryMs });
      return { close: another.close };
    },
    close: connection.close,
  };
}

module.exports = { captureFpvgate, ALL_EVENTS };
