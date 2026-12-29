"use strict";

const WebSocket = require("ws");
const { waitingOn } = require("../clock");
const { connectionFailure, createReading } = require("../driverSync");
const { ANSWER_WITHIN_MS, createSlotWriter } = require("../slotWriter");

// The FPVGate driver (docs/design/race-log.md), against the versioned timing API firmware 1.9.1
// added for clients such as ours (docs/timers/fpvgate.md): its reading half, the
// timer's messages in and the driver's lines out; and the driver itself, which connects to a
// timer, sets it up and sends it race control's commands.
//
// Written from the API's own doc (github.com/LouisHitchcock/FPVGate, docs/FPVGATE_API_V1.md at
// v1.9.1-rc.1), and checked on a timer running it (its C5 on C5MK 1.3.1) for its messages and
// setup writes, and through the capture tool for a drone's passes, walked and flown
// (docs/timing-hardware-testing.md). What that showed:
//   - Every message arrives flat, its event in `type` (`{"type":"pass", ...}`).
//   - Every change the timer takes is confirmed by a `slot` line, before the HTTP answer.
//   - A gain needs a timer slot beside it: alone, or with an empty `slots`, it is refused with a
//     400 (../slotWriter.js).
//
// `setThreshold` sets `enter`, the race director's line, drawn over the live signal on the Race
// control page, and `exit` goes with every `enter`, a percentage below it set for the whole timer
// (`setExitBelow`, docs/design/timing-paths.md), so the timer never refuses an `enter` for being
// at or below an `exit` of its own.

// The timer sends RSSI and, while a race is on, passes; nothing at all for this long is as
// telling as the LapRF's silence (driver.js), since a working connection always carries RSSI.
const QUIET_MS = 5000;
// The timer times only for a client it has heard from within this long: a new connection starts its
// timing lease, and each ping renews it. Once it runs out no pass is made at all, so there is none
// to ask for later (seen on a timer, docs/timing-hardware-testing.md).
const LEASE_MS = 15000;
// Keeps the lease renewed with a comfortable margin, and is the driver's only clock reading: a
// round trip's halfway point, rather than the unused `/api/v1/clock`.
const PING_EVERY_MS = 5000;
// 20 readings a second, as the race timeline wants (docs/design/race-log.md); down from the
// default 30.
const RSSI_HZ = 20;
// `enter`, `exit` and `race` aren't read: a pass already carries its enter and exit times, and
// the timer's own race state is its own bookkeeping, not ours (`start` and `stop`, below).
const EVENTS = ["pass", "rssi", "slot"];
const CONNECT_TIMEOUT_MS = 5000;
const RETRY_MS = 3000;
// After this long with nothing heard the connection is given up and made again, at once, as the
// LapRF driver's is: a cable pulled at a switch or a Wi-Fi link out of range closes nothing, and
// the computer can take minutes to notice. Checked every WATCH_MS.
const RECONNECT_QUIET_MS = 10000;
const WATCH_MS = 1000;
// The ESP32-C5 receiver's eight timer slots, the configuration worth racing on; the
// single-pilot RX5808 (one timer slot) isn't.
const DEFAULT_TIMER_SLOTS = 8;

// What a message has to hold for race control to use it. One that doesn't, from firmware that has changed or
// something else at the timer's address, is garbled: passed on, it would stop the server.
const isSlot = (slot) => Number.isInteger(slot) && slot >= 0;
const HOLDS = {
  pass: ({ slot, us, seq }) => isSlot(slot) && Number.isFinite(us) && Number.isInteger(seq),
  rssi: ({ rssi }) => Array.isArray(rssi) && rssi.every(Number.isFinite),
  slot: ({ slot }) => isSlot(slot),
};
const isWhole = (data) => typeof data?.type === "string" && data.type !== "" && (!Object.hasOwn(HOLDS, data.type) || HOLDS[data.type](data));

// An FPVGate reader on `clock`, handing each driver line to `onLine`. `message(data, { sentAtMs
// })` takes one parsed message from the timer (`sentAtMs` is when a ping it answers was sent, for
// the clock); `connected()`, `disconnected()` and `failed(message)` say what the connection did;
// `replaying(active)` says whether passes arriving now are a reply to `{"op":"replay"}`, so they
// are told from live ones. Silence for `quietMs` while connected is reported, and so, on connecting
// again, is a timing lease that ran out meanwhile (`lapsed`). `recall(lines)`, before it connects,
// carries on from a race log's lines (driverSync.createReading).
function createFpvgateReader({ clock, onLine, quietMs = QUIET_MS }) {
  const { timerClock, book, watch, now, emit, health, report, crossing, recall } = createReading({ clock, onLine, quietMs });
  let bootId = null;
  let replaying = false;
  // When the timing lease the timer was last known to have runs out.
  let leasedUntilMs = null;

  // Every message carries the timer's boot id once connected; a changed one is a restart. In
  // practice a reboot drops the connection first, so this is mostly belt and braces.
  function checkBoot(newBootId) {
    if (bootId !== null && newBootId !== undefined && newBootId !== bootId) report({ ...book.forget(), restarted: true });
    if (newBootId !== undefined) bootId = newBootId;
  }

  // The timer's count of passes so far, in its hello and every pong: one running ahead of the
  // passes heard means some were made while the connection was down, or never sent, with no
  // later pass to show the gap. In the test timer's recordings it never ran ahead of a pass
  // still on its way.
  function checkCount(latestPassSeq) {
    if (Number.isInteger(latestPassSeq)) report(book.count(latestPassSeq));
  }

  // A race log's lines have no `connected` for `recall` to read, so a hello says it for them.
  function hello(data) {
    leasedUntilMs = now() + LEASE_MS;
    checkBoot(data.bootId);
    checkCount(data.latestPassSeq);
    emit("device", { record: "hello", fields: Object.entries(data), raw: data });
  }

  function pong(data, sentAtMs) {
    checkBoot(data.bootId);
    checkCount(data.latestPassSeq);
    if (typeof sentAtMs === "number") leasedUntilMs = sentAtMs + LEASE_MS;
    if (typeof data.us === "number" && typeof sentAtMs === "number") timerClock.measure(data.us, sentAtMs + (now() - sentAtMs) / 2);
    emit("clock", { timerUs: data.us, raw: data });
  }

  function pass(data) {
    checkBoot(data.bootId);
    crossing({ timerSlot: data.slot + 1, timerUs: data.us, peak: data.peak, number: data.seq, resent: replaying, raw: data });
  }

  const rssi = (data) => emit("signal", { levels: data.rssi, raw: data });
  const slot = (data) => emit("device", { record: "slot", timerSlot: data.slot + 1, fields: Object.entries(data), raw: data });

  // `replayEnd` is the driver's, which calls `replaying(false)`.
  const readers = new Map(Object.entries({ hello, pong, pass, rssi, slot, replayEnd() {} }));
  const device = (data) => emit("device", { record: data.type, fields: Object.entries(data), raw: data });
  function read(data, sentAtMs) {
    if (!isWhole(data)) return health("garbled", { raw: JSON.stringify(data) });
    return (readers.get(data.type) ?? device)(data, sentAtMs);
  }

  return {
    message(data, { sentAtMs } = {}) {
      watch.heard();
      return read(data, sentAtMs);
    },
    // A pong carries back when its ping was sent.
    recall(lines) {
      recall(lines, (line) => {
        replaying = line.resent === true;
        read(line.raw, line.raw.t);
      });
      replaying = false;
    },
    connected() {
      health("connected");
      if (leasedUntilMs !== null && now() > leasedUntilMs) health("lapsed", { fromMs: leasedUntilMs });
      leasedUntilMs = now() + LEASE_MS;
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

// Sends `body` to the timer at `address` (`POST /api/v1/slots`): "taken", "refused" (it changes
// nothing), or "unanswered".
async function postSlots({ host, port }, body, answerWithinMs) {
  try {
    const { status } = await fetch(`http://${host}:${port}/api/v1/slots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(answerWithinMs),
    });
    if (status < 300) return "taken";
    return status < 500 ? "refused" : "unanswered";
  } catch {
    return "unanswered";
  }
}

// The timer's WebSocket, kept open until `close()`: `open()` starts connecting to `url()`, tried
// again after a drop; a connect attempt that never opens times out, reported through `onFailed`
// since a terminated attempt raises no `error`. `onOpen()` is called once open, `send(text)` then
// sends; `onText(raw)` is every message, and `onClosed()` says a connection that had opened
// closed. `giveUp()` drops a connection that has gone silent and connects again at once. The
// API serves more than one client, so connecting again takes nothing from another.
function createConnection({ clock, url, onOpen, onText, onClosed, onFailed }) {
  let socket = null;
  let closed = false;
  let cancelRetry = null;
  let gaveUp = false;

  function open() {
    cancelRetry = null;
    if (closed) return;
    const attempt = new WebSocket(url());
    socket = attempt;
    let wasOpen = false;
    const connectTimeout = setTimeout(() => {
      onFailed(connectionFailure({ code: "ETIMEDOUT" }, url()));
      attempt.terminate();
    }, CONNECT_TIMEOUT_MS);
    attempt.on("open", () => {
      clearTimeout(connectTimeout);
      wasOpen = true;
      onOpen();
    });
    attempt.on("message", (raw) => socket === attempt && onText(raw.toString()));
    attempt.on("error", (error) => wasOpen || onFailed(connectionFailure(error, url())));
    attempt.on("close", () => {
      if (socket !== attempt) return;
      clearTimeout(connectTimeout);
      socket = null;
      if (wasOpen) onClosed();
      if (!closed) cancelRetry = clock.schedule(open, gaveUp ? 0 : RETRY_MS);
      gaveUp = false;
    });
  }

  return {
    open,
    get isOpen() {
      return socket?.readyState === WebSocket.OPEN;
    },
    send: (text) => socket?.readyState === WebSocket.OPEN && socket.send(text),
    giveUp() {
      gaveUp = true;
      socket?.terminate();
    },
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
// with `timerSlots` timer slots (the C5's 8 unless given). `connect({ host, port })` starts it
// connecting over the API's WebSocket (a timer's own port is 80 unless `port` says otherwise),
// and it keeps connecting until `close()`. `answerWithinMs` is how long the timer has to answer a
// change.
function createFpvgateDriver({ clock, onLine, name = "FPVGate", timerSlots = DEFAULT_TIMER_SLOTS, answerWithinMs = ANSWER_WITHIN_MS }) {
  let address = null;
  let lastPingSentAtMs = null;
  let lastHeardAtMs = null;
  const timers = waitingOn(clock);
  const health = (event, fields = {}) => onLine({ kind: "health", atMs: clock.now(), event, ...fields });

  const reader = createFpvgateReader({
    clock,
    onLine(line) {
      if (line.kind !== "health") lastHeardAtMs = line.atMs;
      onLine(line);
      if (line.kind === "device" && line.record === "slot") writer.confirm(line.timerSlot, line.raw);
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
      lastHeardAtMs = clock.now();
      timers.every(PING_EVERY_MS, () => {
        lastPingSentAtMs = clock.now();
        connection.send(JSON.stringify({ op: "ping", t: lastPingSentAtMs }));
      });
      timers.every(WATCH_MS, () => clock.now() - lastHeardAtMs >= RECONNECT_QUIET_MS && connection.giveUp());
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

  const writer = createSlotWriter({
    send: (body) => postSlots(address, body, answerWithinMs),
    isConnected: () => connection.isOpen,
    health,
    timerSlots,
    outOfUseMhz: 0,
  });

  return {
    get name() {
      return name;
    },
    timerSlots,
    recall: reader.recall,
    connect({ host, port = 80 }) {
      address = { host, port };
      connection.open();
    },
    setFrequency: writer.setFrequency,
    setThreshold: writer.setThreshold,
    setExitBelow: writer.setExitBelow,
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

module.exports = { createFpvgateReader, createFpvgateDriver, EVENTS };
