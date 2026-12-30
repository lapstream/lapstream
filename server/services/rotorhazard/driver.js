"use strict";

const { io } = require("socket.io-client");
const { waitingOn } = require("../clock");
const { createReading, isSlot, isWhole } = require("../driverSync");
const { ANSWER_WITHIN_MS, createSlotWriter } = require("../slotWriter");

// The driver for RotorHazard's receivers (docs/design/race-log.md), through Lapstream's own plugin
// on the timer, whose repository (lapstream-rotorhazard) defines the messages in docs/messages.md.
// RotorHazard runs no race: the plugin hands over each crossing its receivers see
// (docs/timers/rotorhazard.md). Tried against RotorHazard's simulated receivers, never real ones.

// The Socket.IO event every message goes by, both ways, told apart by its `type`.
const EVENT = "lapstream";
// The version of the plugin's messages this driver reads.
const MESSAGES_VERSION = 1;
const DEFAULT_PORT = 5000;
const TIMER_SLOTS = 8;
// A timer slot out of use is parked, as the LapRF driver's is, so its background can still be
// measured. RotorHazard's own way, 0 MHz, stops the receiver being read at all.
const PARKED_MHZ = 5945;

// The plugin sends the signal 10 times a second.
const QUIET_MS = 5000;
// After this long with nothing heard the connection is made again, as the other drivers' is.
const RECONNECT_QUIET_MS = 10000;
const WATCH_MS = 1000;
const CONNECT_TIMEOUT_MS = 5000;
const RETRY_MS = 3000;
// How often the clock is read, which also tells the plugin someone is still listening, and how
// often a plugin that can't be used yet is asked again.
const ASK_EVERY_MS = 5000;

// What a message has to hold for race control to use it (driverSync.isWhole).
const isCrossing = (sent) => isSlot(sent?.slot) && Number.isFinite(sent.us) && Number.isInteger(sent.number);
const HOLDS = {
  hello: ({ latest, slots }) => Number.isInteger(latest) && Array.isArray(slots),
  clock: ({ t, us }) => Number.isFinite(t) && Number.isFinite(us),
  crossing: isCrossing,
  signal: ({ latest, levels, silent }) => Number.isInteger(latest) && Array.isArray(levels) && levels.every((level) => level === null || Number.isFinite(level)) && Array.isArray(silent) && silent.every(isSlot),
  slot: ({ slot }) => isSlot(slot),
  resent: ({ crossings }) => Array.isArray(crossings) && crossings.every(isCrossing),
};

// A reader of the plugin's messages on `clock`, handing each driver line to `onLine`: `message(data)`
// takes one, and `connected()`, `disconnected()` and `failed(message)` say what the connection did.
// Silence for `quietMs` while connected is reported. `recall(lines)`, before it connects, carries on
// from a race log's lines (driverSync.createReading).
function createRotorhazardReader({ clock, onLine, quietMs = QUIET_MS }) {
  const { timerClock, book, watch, now, emit, health, report, crossing, recall } = createReading({ clock, onLine, quietMs });
  let bootId = null;
  // The slots with no receiver answering at the last signal.
  let silent = new Set();

  // RotorHazard's server numbers its crossings from 1 each time it starts.
  function checkBoot(newBootId) {
    if (bootId !== null && newBootId !== bootId) report({ ...book.forget(), restarted: true });
    bootId = newBootId;
  }

  function hello(data) {
    checkBoot(data.bootId);
    report(book.count(data.latest));
    emit("device", { record: "hello", fields: Object.entries(data), raw: data });
  }

  // A clock reading carries back when it was asked for, so it is put at its round trip's midpoint.
  function clockRead(data) {
    checkBoot(data.bootId);
    timerClock.measure(data.us, data.t + (now() - data.t) / 2);
    emit("clock", { timerUs: data.us, raw: data });
  }

  function crossed(data, resent = false) {
    checkBoot(data.bootId);
    crossing({ timerSlot: data.slot + 1, timerUs: data.us, peak: data.peak, number: data.number, resent, raw: data });
  }

  // The timer slots with no receiver answering that had one at the last signal, and those that are
  // back. One the timer hasn't got is among them, so a pilot put on it is warned of as well.
  function checkSilent({ silent: slots, levels }) {
    const missing = Array.from({ length: TIMER_SLOTS }, (_, slot) => slot).slice(levels.length);
    const nowSilent = new Set([...slots, ...missing]);
    nowSilent.forEach((slot) => silent.has(slot) || health("slot-quiet", { timerSlot: slot + 1 }));
    silent.forEach((slot) => nowSilent.has(slot) || health("slot-heard", { timerSlot: slot + 1 }));
    silent = nowSilent;
  }

  // A level is null for a receiver that gave no reading, and for a timer slot the timer hasn't got.
  function signal(data) {
    checkBoot(data.bootId);
    report(book.count(data.latest));
    checkSilent(data);
    emit("signal", { levels: Array.from({ length: TIMER_SLOTS }, (_, slot) => data.levels[slot] ?? null), raw: data });
  }

  const slot = (data) => emit("device", { record: "slot", timerSlot: data.slot + 1, fields: Object.entries(data), raw: data });
  // One from before a restart would fill a gap in the new numbering.
  const resent = (data) => data.bootId === bootId && data.crossings.forEach((sent) => crossed({ type: "crossing", ...sent }, true));

  // The answer to a `set` is the driver's.
  const readers = new Map(Object.entries({ hello, clock: clockRead, crossing: (data) => crossed(data), signal, slot, resent, set() {} }));
  const device = (data) => emit("device", { record: data.type, fields: Object.entries(data), raw: data });
  function read(data) {
    if (!isWhole(data, HOLDS)) return health("garbled", { raw: JSON.stringify(data) });
    return (readers.get(data.type) ?? device)(data);
  }

  return {
    message(data) {
      watch.heard();
      return read(data);
    },
    recall(lines) {
      recall(lines, (line) => (line.resent ? crossed(line.raw, true) : read(line.raw)));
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
  };
}

// Why the plugin can't be used, from what it said (`data`: its `hello`, or its signal's `problem`), or null.
function unusable(data, host) {
  const { messages = MESSAGES_VERSION, problem } = data ?? {};
  if (messages > MESSAGES_VERSION) return `The Lapstream plugin on the timer at ${host} is newer than this Lapstream can use: update Lapstream.`;
  if (messages < MESSAGES_VERSION) return `The Lapstream plugin on the timer at ${host} is too old: install the latest one, as the user guide shows.`;
  if (problem === "starting") return `RotorHazard at ${host} is still starting.`;
  if (problem === "no-receivers") return `RotorHazard at ${host} has found no receivers: check its nodes are connected.`;
  if (problem) return `The Lapstream plugin at ${host} can't get crossings from this version of RotorHazard: check for an update to the plugin.`;
  if (data?.type === "hello" && !isWhole(data, HOLDS)) return `The Lapstream plugin on the timer at ${host} sent something Lapstream can't read: check for an update to the plugin.`;
  return null;
}

// The Socket.IO connection to the timer, kept open until `close()`: `open({ host, port })` starts
// it, tried again after a drop. `onOpen()` is called at each connection, `onMessage(data)` with each
// of the plugin's messages, `onClosed()` when one that had opened closes, and `onFailed()` when a
// try fails. `giveUp()` drops a connection that has gone silent and connects again at once.
function createConnection({ clock, onOpen, onMessage, onClosed, onFailed }) {
  let socket = null;
  return {
    // Socket.IO's own reconnecting is used, at the other drivers' pace, and WebSocket alone, as
    // starting on polling delays the first messages.
    open({ host, port }) {
      socket = io(`http://${host}:${port}`, {
        transports: ["websocket"],
        forceNew: true,
        timeout: CONNECT_TIMEOUT_MS,
        reconnectionDelay: RETRY_MS,
        reconnectionDelayMax: RETRY_MS,
        randomizationFactor: 0,
      });
      socket.on("connect", onOpen);
      socket.on(EVENT, onMessage);
      socket.on("disconnect", onClosed);
      socket.on("connect_error", onFailed);
    },
    say: (message) => socket?.connected && socket.emit(EVENT, message),
    // Not from inside the timer that noticed the silence, as closing cancels the timers.
    giveUp: () => clock.schedule(() => socket.disconnect().connect(), 0),
    close: () => socket?.disconnect(),
  };
}

// The changes asked of the plugin, one at a time, each through `say(message)`: `ask(slots)` resolves
// "taken", "refused" or, after `answerWithinMs`, "unanswered". `answer({ id, taken })` takes the
// plugin's answer, and `lost()` gives up on one on its way.
function createChanges({ say, answerWithinMs }) {
  let asked = null;
  let lastId = 0;
  const settle = (answer) => {
    const was = asked;
    asked = null;
    was?.done(answer);
  };
  return {
    ask: (slots) =>
      new Promise((done) => {
        lastId += 1;
        const id = lastId;
        asked = { id, done };
        setTimeout(() => asked?.id === id && settle("unanswered"), answerWithinMs).unref();
        say({ type: "set", id, slots });
      }),
    answer: ({ id, taken }) => id === asked?.id && settle(taken ? "taken" : "refused"),
    lost: () => settle("unanswered"),
  };
}

// The talk with the plugin over `connection`, which hands it what it hears: `opened()`, `heard(data)`
// and `closed()`. It is `ready` once the plugin has said hello and can give crossings, as
// RotorHazard without the plugin answers a connection too; until then nothing it says is handed on.
// `reader` takes its messages once it is, `onReady(hello)` is called as it becomes so, and
// `onLost()` as it stops being. `host()` is the timer's address, for saying what is wrong.
function createSession({ clock, connection, host, reader, onReady, onLost }) {
  const timers = waitingOn(clock);
  let ready = false;
  let lastHeardAtMs = null;
  const ask = () => connection.say(ready ? { type: "clock", t: clock.now() } : { type: "hello" });

  function watch() {
    if (clock.now() - lastHeardAtMs < RECONNECT_QUIET_MS) return;
    if (!ready) reader.failed(`RotorHazard at ${host()} answered, but its Lapstream plugin didn't: check that RotorHazard is version 4.4.0 or later, the plugin is installed, and RotorHazard has been restarted since.`);
    connection.giveUp();
  }

  function lost() {
    if (ready) reader.disconnected();
    ready = false;
    onLost();
  }

  return {
    get ready() {
      return ready;
    },
    opened() {
      lastHeardAtMs = clock.now();
      timers.every(ASK_EVERY_MS, ask);
      timers.every(WATCH_MS, watch);
    },
    closed() {
      timers.cancelAll();
      lost();
    },
    heard(data) {
      lastHeardAtMs = clock.now();
      if (!ready && data?.type !== "hello") return;
      const why = unusable(data, host());
      if (why) {
        lost();
        reader.failed(why);
        return;
      }
      const begins = !ready;
      ready = true;
      if (begins) reader.connected();
      reader.message(data);
      if (!begins) return;
      onReady(data);
      ask();
    },
  };
}

// A driver for RotorHazard's receivers on `clock`, handing every driver line to `onLine`: the timer
// object race control takes (docs/design/race-log.md, "What race control sends the timer"), named
// `name`. `connect({ host, port })` starts it connecting (RotorHazard's own port is 5000), and it
// keeps connecting until `close()`. `answerWithinMs` is how long the timer has to answer a change.
function createRotorhazardDriver({ clock, onLine, name = "RotorHazard timer", answerWithinMs = ANSWER_WITHIN_MS }) {
  let host = null;
  // How many timer slots this timer has: a receiver each, as many as the club has fitted.
  let fitted = TIMER_SLOTS;
  const health = (event, fields = {}) => onLine({ kind: "health", atMs: clock.now(), event, ...fields });

  const reader = createRotorhazardReader({
    clock,
    onLine(line) {
      onLine(line);
      if (line.kind === "device" && line.record === "slot") writer.confirm(line.timerSlot, line.raw);
      if (line.kind === "health" && line.event === "missed") connection.say({ type: "resend", since: line.from - 1 });
      if (line.kind === "health" && line.event === "restarted") writer.setUp();
    },
  });
  const connection = createConnection({
    clock,
    onOpen: () => session.opened(),
    onMessage(data) {
      session.heard(data);
      if (data?.type === "set") changes.answer(data);
    },
    onClosed: () => session.closed(),
    onFailed: () => reader.failed(`Can't reach RotorHazard at ${host}: check it is switched on, and on the same network as this computer.`),
  });
  const changes = createChanges({ say: connection.say, answerWithinMs });
  const session = createSession({
    clock,
    connection,
    host: () => host,
    reader,
    onReady(hello) {
      fitted = hello.slots.length;
      writer.setUp();
    },
    onLost: changes.lost,
  });

  // A timer slot the timer hasn't got needs no parking, and would have the rest refused with it.
  function send({ slots }) {
    const wanted = slots.filter(({ slot, frequencyMhz }) => slot < fitted || frequencyMhz !== PARKED_MHZ);
    return wanted.length ? changes.ask(wanted) : Promise.resolve("taken");
  }
  const writer = createSlotWriter({ send, isConnected: () => session.ready, health, timerSlots: TIMER_SLOTS, outOfUseMhz: PARKED_MHZ });

  return {
    get name() {
      return name;
    },
    timerSlots: TIMER_SLOTS,
    recall: reader.recall,
    connect({ host: at, port = DEFAULT_PORT }) {
      host = at;
      connection.open({ host, port });
    },
    setFrequency: writer.setFrequency,
    setThreshold: writer.setThreshold,
    setExitBelow: writer.setExitBelow,
    // An RX5808 has no gain to set.
    setGain() {},
    // Crossings arrive with no race run on the timer, so these do nothing.
    start() {},
    stop() {},
    close() {
      connection.close();
      session.closed();
    },
  };
}

module.exports = { createRotorhazardReader, createRotorhazardDriver };
