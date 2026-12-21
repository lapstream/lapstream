"use strict";

const WebSocket = require("ws");
const { waitingOn } = require("../clock");
const { createTimerClock, createNumberedCrossings, createQuietWatch } = require("../driverSync");

// The FPVGate driver (docs/design/race-log.md), against the versioned timing API firmware 1.9.1
// added for clients such as ours (docs/ideas/timing-system.md, "FPVGate"): its reading half, the
// timer's messages in and the driver's lines out; and the driver itself, which connects to a
// timer, sets it up and sends it race control's commands.
//
// Written from the API's own doc (github.com/LouisHitchcock/FPVGate, docs/FPVGATE_API_V1.md at
// v1.9.1), not checked against a real timer: the maintainer is away from the test timer. Two
// things that doc leaves open, to settle once it can be tried:
//   - Whether a subscribed event (`pass`, `rssi`, `slot`) arrives as `{"type":"pass", ...}` or
//     `{"event":"pass","data":{...}}` on the WebSocket; `eventOf` below takes either.
//   - Whether `POST /api/v1/slots` takes a top-level `gain` with an empty `slots`, for a
//     gain change on its own; `setGain` sends `{ slot: 0 }` with nothing else in it, to have
//     something to batch it with.
//
// `setThreshold` sets `enter` only, on purpose, not as a stand-in until `exit` has somewhere to
// go: `enter` is the race director's "does this pilot register" line, drawn over the live signal
// on the race bar; `exit` only decides when a pass already seen commits, a debounce internal to
// the timer, the same kind of setting as `gain`. So `exit` belongs on the Timing page's FPVGate
// setup once that's built, not in this interface. What its default margin below `enter` should
// be needs a real timer to pick, as the LapRF's own defaults did (docs/design/timing-paths.md);
// a fixed number of levels is a weaker contender than a percentage of `enter`, since a
// weak-signal pilot's much higher `enter` would leave a fixed margin relatively little
// hysteresis to work with.

// The timer sends RSSI and, while a race is on, passes; nothing at all for this long is as
// telling as the LapRF's silence (driver.js), since a working connection always carries RSSI.
const QUIET_MS = 5000;
// Keeps the 15-second timing lease renewed with a comfortable margin, and is the driver's only
// clock reading: a round trip's halfway point, rather than the unused `/api/v1/clock`.
const PING_EVERY_MS = 5000;
// 20 readings a second, as the race timeline wants (docs/design/race-log.md); down from the
// default 30.
const RSSI_HZ = 20;
// `enter`, `exit` and `race` aren't read: a pass already carries its enter and exit times, and
// the timer's own race state is its own bookkeeping, not ours (`start` and `stop`, below).
const EVENTS = ["pass", "rssi", "slot"];
const CONNECT_TIMEOUT_MS = 5000;
const RETRY_MS = 3000;
const ANSWER_WITHIN_MS = 3000;
// The ESP32-C5 receiver's eight timer slots, the configuration worth racing on; the
// single-pilot RX5808 (one timer slot) isn't.
const DEFAULT_TIMER_SLOTS = 8;

// A message's event name and its fields, from either shape the API doc suggests for a
// subscribed event (see the file comment above).
function eventOf(data) {
  if (typeof data?.type === "string") return { name: data.type, fields: data };
  if (typeof data?.event === "string") return { name: data.event, fields: data.data ?? {} };
  return { name: null, fields: data };
}

// An FPVGate reader on `clock`, handing each driver line to `onLine`. `message(data, { sentAtMs
// })` takes one parsed message from the timer (`sentAtMs` is when a ping it answers was sent, for
// the clock); `connected()`, `disconnected()` and `failed(message)` say what the connection did;
// `replaying(active)` says whether passes arriving now are a reply to `{"op":"replay"}`, so they
// are told from live ones. Silence for `quietMs` while connected is reported.
function createFpvgateReader({ clock, onLine, quietMs = QUIET_MS }) {
  const timerClock = createTimerClock();
  const book = createNumberedCrossings();
  const emit = (kind, fields) => onLine({ kind, atMs: clock.now(), ...fields });
  const health = (event, fields = {}) => emit("health", { event, ...fields });
  const watch = createQuietWatch({ clock, quietMs, health });
  let bootId = null;
  let replaying = false;

  // What a pass's sequence number says about the timer, as health lines.
  function report({ restarted, missed }) {
    if (restarted) {
      timerClock.forget();
      health("restarted");
    }
    if (missed) health("missed", missed);
  }

  // Every message carries the timer's boot id once connected; a changed one is a restart. In
  // practice a reboot drops the connection first, so this is mostly belt and braces.
  function checkBoot(newBootId) {
    if (bootId !== null && newBootId !== undefined && newBootId !== bootId) report({ ...book.forget(), restarted: true });
    if (newBootId !== undefined) bootId = newBootId;
  }

  function hello(data) {
    checkBoot(data.bootId);
    emit("device", { record: "hello", fields: Object.entries(data), raw: data });
  }

  function pong(data, sentAtMs) {
    checkBoot(data.bootId);
    if (typeof data.us === "number" && typeof sentAtMs === "number") timerClock.measure(data.us, sentAtMs + (clock.now() - sentAtMs) / 2);
    emit("clock", { timerUs: data.us, raw: data });
  }

  function pass(data) {
    checkBoot(data.bootId);
    const { repeat, ...said } = book.number(data.seq, replaying);
    report(said);
    emit("crossing", {
      receiver: data.slot + 1,
      timerUs: data.us,
      crossedAtMs: timerClock.toOurMs(data.us),
      peak: data.peak,
      number: data.seq,
      resent: replaying,
      repeat,
      raw: data,
    });
  }

  const rssi = (data) => emit("signal", { levels: data.rssi, raw: data });
  const slot = (data) => emit("device", { record: "slot", fields: Object.entries(data), raw: data });

  return {
    message(data, { sentAtMs } = {}) {
      watch.heard();
      const { name, fields } = eventOf(data);
      if (name === "hello") return hello(fields);
      if (name === "pong") return pong(fields, sentAtMs);
      if (name === "replayEnd") return undefined; // handled by the driver's `replaying(false)`
      if (name === "pass") return pass(fields);
      if (name === "rssi") return rssi(fields);
      if (name === "slot") return slot(fields);
      if (name) return emit("device", { record: name, fields: Object.entries(fields), raw: data });
      return health("garbled", { raw: JSON.stringify(data) });
    },
    connected() {
      health("connected");
      watch.listen();
    },
    disconnected() {
      watch.stop();
      health("disconnected");
    },
    failed(message) {
      watch.stop();
      health("failed", { message });
    },
    replaying(active) {
      replaying = active;
    },
  };
}

// The API's `slot` (0-based) for the driver interface's `receiver` (1-based, as every driver's
// is), both naming one timer slot.
const slotOf = (receiver) => receiver - 1;

// Why a connection to the timer at `host` failed, in words that say what to check.
function failureMessage(error, host) {
  if (error.code === "ECONNREFUSED") return `${host} refused the connection: check it is the timer's address, and that the timer is on.`;
  if (["EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT"].includes(error.code)) return `Can't reach the timer at ${host}: check it is on the same network as this computer.`;
  return `The timer at ${host}: ${error.message}`;
}

// What race control wants every timer slot set to, and the receiver's one gain, written to
// `/api/v1/slots` and checked against what the timer confirms with a `slot` line. `address()` and
// `isConnected()` read the driver's connection as it is when a write is made.
function createSlotWriter({ clock, address, isConnected, health, receivers }) {
  const wanted = Array.from({ length: receivers }, () => ({}));
  let wantedGain = null;
  // Until a timer slot's next change is confirmed by a `slot` line, a mismatch isn't reported:
  // the timer hasn't answered yet.
  const pendingUntilMs = Array.from({ length: receivers }, () => 0);

  // A batch write to `/api/v1/slots`, reporting `unanswered` for `receiver` if the timer never
  // confirms it (no answer, or a status past 299): see the file comment on the gain question.
  async function writeSlots(slots, { gain, receiver } = {}) {
    if (receiver !== undefined) pendingUntilMs[receiver - 1] = clock.now() + ANSWER_WITHIN_MS;
    const { host, port } = address();
    let status;
    try {
      const body = JSON.stringify(gain === undefined ? { slots } : { slots, gain });
      const response = await fetch(`http://${host}:${port}/api/v1/slots`, { method: "POST", headers: { "Content-Type": "application/json" }, body, signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
      status = response.status;
    } catch {
      status = null;
    }
    if (receiver !== undefined && (!status || status > 299)) health("unanswered", { receiver });
  }

  return {
    setFrequency(receiver, mhz) {
      wanted[receiver - 1].frequencyMhz = mhz ?? 0;
      if (isConnected()) writeSlots([{ slot: slotOf(receiver), frequencyMhz: mhz ?? 0 }], { receiver });
    },
    // Sets `enter`, the race director's detection line; `exit` isn't this interface's to set
    // (the file comment above says why), so it's left as the timer has it.
    setThreshold(receiver, value) {
      wanted[receiver - 1].enter = value;
      if (isConnected()) writeSlots([{ slot: slotOf(receiver), enter: value }], { receiver });
    },
    // Null leaves the receiver's gain as the timer has it; one sent before stays until the timer
    // is rebooted with no saved profile taking it over.
    setGain(receiver, gain) {
      wantedGain = gain;
      if (isConnected() && gain !== null) writeSlots([{ slot: 0 }], { gain });
    },
    // Everything race control has sent every timer slot, sent again: a reboot keeps a saved
    // profile but drops the RAM overlay our changes live in until they are saved.
    setUp() {
      const slots = wanted.flatMap((sent, idx) => (sent.frequencyMhz === undefined && sent.enter === undefined ? [] : [{ slot: idx, ...sent }]));
      if (slots.length) writeSlots(slots, { gain: wantedGain ?? undefined });
    },
    // Once a timer slot has nothing pending, its setup is checked against what was sent it.
    confirm(receiver, got) {
      if (clock.now() < pendingUntilMs[receiver - 1]) return;
      const sent = wanted[receiver - 1];
      const frequencyOk = sent.frequencyMhz === undefined || got.frequencyMhz === sent.frequencyMhz;
      const enterOk = sent.enter === undefined || got.enter === sent.enter;
      if (!frequencyOk || !enterOk) health("refused", { receiver, wanted: sent, got });
    },
  };
}

// The timer's WebSocket, kept open until `close()`: `open()` starts connecting to `url()`, tried
// again after a drop; a connect attempt that never opens times out, reported through `onFailed`
// since a terminated attempt raises no `error`. `onOpen()` is called once open, `send(text)` then
// sends; `onText(raw)` is every message, and `onClosed()` says a connection that had opened
// closed. Unlike the LapRF, which serves only its newest connection and so needs a forced
// reconnect on silence, FPVGate's API supports more than one subscriber at once, so a dropped
// connection is left to the WebSocket's own `close` to say so.
function createConnection({ clock, url, onOpen, onText, onClosed, onFailed }) {
  let socket = null;
  let closed = false;
  let cancelRetry = null;

  function open() {
    cancelRetry = null;
    if (closed) return;
    const attempt = new WebSocket(url());
    socket = attempt;
    let wasOpen = false;
    const connectTimeout = setTimeout(() => {
      onFailed(failureMessage({ code: "ETIMEDOUT" }, url()));
      attempt.terminate();
    }, CONNECT_TIMEOUT_MS);
    attempt.on("open", () => {
      clearTimeout(connectTimeout);
      wasOpen = true;
      onOpen();
    });
    attempt.on("message", (raw) => socket === attempt && onText(raw.toString()));
    attempt.on("error", (error) => wasOpen || onFailed(failureMessage(error, url())));
    attempt.on("close", () => {
      if (socket !== attempt) return;
      clearTimeout(connectTimeout);
      socket = null;
      if (wasOpen) onClosed();
      if (!closed) cancelRetry = clock.schedule(open, RETRY_MS);
    });
  }

  return {
    open,
    get isOpen() {
      return socket?.readyState === WebSocket.OPEN;
    },
    send: (text) => socket?.readyState === WebSocket.OPEN && socket.send(text),
    close() {
      closed = true;
      cancelRetry?.();
      socket?.close();
      socket = null;
    },
  };
}

// An FPVGate driver on `clock`, handing every driver line to `onLine`: the timer object race
// control takes (docs/design/race-log.md, "What race control sends the timer"), named `name`,
// with `receivers` timer slots (the C5's 8 unless given). `connect({ host, port })` starts it
// connecting over the API's WebSocket (a timer's own port is 80 unless `port` says otherwise),
// and it keeps connecting until `close()`.
function createFpvgateDriver({ clock, onLine, name = "FPVGate", receivers = DEFAULT_TIMER_SLOTS }) {
  let address = null;
  let lastPingSentAtMs = null;
  const timers = waitingOn(clock);
  const health = (event, fields = {}) => onLine({ kind: "health", atMs: clock.now(), event, ...fields });

  const reader = createFpvgateReader({
    clock,
    onLine(line) {
      onLine(line);
      if (line.kind === "device" && line.record === "slot") {
        const got = Object.fromEntries(line.fields);
        if (Number.isInteger(got.slot)) writer.confirm(got.slot + 1, got);
      }
      if (line.kind === "health" && line.event === "missed") {
        reader.replaying(true);
        connection.send(JSON.stringify({ op: "replay", since: line.from - 1 }));
      }
      if (line.kind === "health" && line.event === "restarted") writer.setUp();
    },
  });

  const connection = createConnection({
    clock,
    url: () => `ws://${address.host}:${address.port}/api/v1/ws`,
    onOpen() {
      connection.send(JSON.stringify({ op: "subscribe", rssiHz: RSSI_HZ, events: EVENTS }));
      reader.connected();
      writer.setUp();
      timers.every(PING_EVERY_MS, () => {
        lastPingSentAtMs = clock.now();
        connection.send(JSON.stringify({ op: "ping", t: lastPingSentAtMs }));
      });
    },
    onText(raw) {
      let data;
      try {
        data = JSON.parse(raw);
      } catch {
        return health("garbled", { raw });
      }
      if (data?.type === "replayEnd") reader.replaying(false);
      return reader.message(data, { sentAtMs: lastPingSentAtMs });
    },
    onClosed() {
      timers.cancelAll();
      reader.disconnected();
    },
    onFailed: (message) => reader.failed(message),
  });

  const writer = createSlotWriter({ clock, address: () => address, isConnected: () => connection.isOpen, health, receivers });

  return {
    get name() {
      return name;
    },
    receivers,
    connect({ host, port = 80 }) {
      address = { host, port };
      connection.open();
    },
    setFrequency: writer.setFrequency,
    setThreshold: writer.setThreshold,
    setGain: writer.setGain,
    // Passes arrive whether or not the timer's own race is running, so, as the LapRF driver's,
    // these do nothing.
    start() {},
    stop() {},
    close() {
      timers.cancelAll();
      connection.close();
      reader.disconnected();
    },
  };
}

module.exports = { createFpvgateReader, createFpvgateDriver };
