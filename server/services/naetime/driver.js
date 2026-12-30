"use strict";

const net = require("net");
const { waitingOn } = require("../clock");
const { connectionFailure, createReading } = require("../driverSync");
const { ANSWER_WITHIN_MS, createSlotWriter } = require("../slotWriter");
const { COMMANDS, createPacketReader, decodePacket, detectionOf, detectionSettingsOf, framed, frequenciesOf, passOf, rejectedOf, requests, statusOf, timeSyncOf } = require("./protocol");

// The driver for a NaeTime timer (docs/design/race-log.md), over TCP to the timer itself, with
// NaeTime's own app not involved. The timer finds the passes. Written from its firmware's source
// (docs/timers/naetime.md) and tried only against a stand-in, never a timer.

const DEFAULT_PORT = 5005;
const TIMER_SLOTS = 8;
// A timer slot out of use is parked, as the LapRF driver's is, so its background can still be
// measured: the timer sends nothing for one switched off.
const PARKED_MHZ = 5945;
// As many readings a second as the race timeline wants (docs/design/race-log.md); the timer sends 10
// unless asked.
const SIGNAL_HZ = 20;
// How often what its detection is working from is kept, of the times it is sent, and the least one of
// its own levels moves, of 65535, to be told of again.
const DETECTION_EVERY_MS = 1000;
const LEVEL_MOVED = 1000;

const QUIET_MS = 5000;
// After this long with nothing heard the connection is made again, as the other drivers' is.
const RECONNECT_QUIET_MS = 10000;
const WATCH_MS = 1000;
const CLOCK_EVERY_MS = 5000;
const CONNECT_TIMEOUT_MS = 5000;
const RETRY_MS = 3000;
// How often a change with no answer is sent.
const SENDS = 2;

const isTimerSlot = ({ slot }) => slot < TIMER_SLOTS;
const byTimerSlot = (entries, valueOf) => {
  const values = Array(TIMER_SLOTS).fill(null);
  entries.filter(isTimerSlot).forEach((entry) => (values[entry.slot] = valueOf(entry)));
  return values;
};

// The levels the timer sets itself, told of through `emit` once one has moved enough to see: `tell(slots)`
// takes its detection's levels, and `again()` has the next told of whatever they are.
function createOwnLevels(emit) {
  let told = Array(TIMER_SLOTS).fill(null);
  return {
    tell(slots) {
      const levels = byTimerSlot(slots.filter(({ manual }) => !manual), ({ enter }) => enter);
      const moved = levels.map((level, idx) => level !== null && (told[idx] === null || Math.abs(level - told[idx]) >= LEVEL_MOVED));
      if (!moved.includes(true)) return;
      told = told.map((value, idx) => (moved[idx] ? levels[idx] : value));
      emit("thresholds", { values: told });
    },
    again: () => (told = Array(TIMER_SLOTS).fill(null)),
  };
}

// The lines the log keeps of packets nothing here acts on, by command: a peak the timer didn't count as
// a pass, and its answers.
const commandOf = (payload) => [["command", payload[0]]];
const DEVICE_LINES = {
  [COMMANDS.rejected]: (payload) => ({ record: "rejected", fields: Object.entries(rejectedOf(payload)) }),
  [COMMANDS.response]: (payload) => ({ record: "response", fields: commandOf(payload) }),
  // The answer to a change names the timer slot it was to, for the timer's health.
  [COMMANDS.ack]: (payload) => ({ record: "ack", timerSlot: payload[1] + 1, fields: commandOf(payload) }),
  [COMMANDS.error]: (payload) => ({ record: "error", fields: commandOf(payload) }),
};

// A reader of the timer's packets on `clock`, handing each driver line to `onLine`: `packet(raw)` takes
// one as the timer sent it, unescaped, and `connected()`, `disconnected()` and `failed(message)` say
// what the connection did. The timer sends each pass once and never again, so a pass made while the
// connection was down is lost: that time is `lapsed`, on connecting again. `sayLevels()` has the
// levels the timer sets itself told of again, moved or not. `recall(lines)`, before it connects,
// carries on from a race log's lines (driverSync.createReading).
function createNaetimeReader({ clock, onLine, quietMs = QUIET_MS }) {
  // It counts each timer slot's passes apart, so their numbers aren't one run to find gaps in.
  const { timerClock, book, watch, now, emit, health, report, crossing, recall } = createReading({ clock, onLine, quietMs, numbered: false });
  let bootId = null;
  let lastHeardAtMs = null;
  let detectionAtMs = -Infinity;
  const ownLevels = createOwnLevels(emit);
  // How many slots the timer was last said to have; those past them have no receiver to answer.
  let fitted = TIMER_SLOTS;

  function checkBoot(newBootId) {
    if (bootId !== null && newBootId !== bootId) report({ ...book.forget(), restarted: true });
    bootId = newBootId;
  }

  function checkFitted(said) {
    const slots = Math.min(said, TIMER_SLOTS);
    for (let slot = slots; slot < fitted; slot += 1) health("slot-quiet", { timerSlot: slot + 1 });
    for (let slot = fitted; slot < slots; slot += 1) health("slot-heard", { timerSlot: slot + 1 });
    fitted = slots;
  }

  function status(payload, raw) {
    const said = statusOf(payload);
    checkBoot(said.bootId);
    checkFitted(said.slots);
    emit("signal", { levels: byTimerSlot(said.levels, ({ level }) => level), raw });
  }

  function pass(payload, raw) {
    const said = passOf(payload);
    checkBoot(said.bootId);
    crossing({ timerSlot: said.slot + 1, timerUs: said.us, peak: said.peak, number: said.count, resent: false, raw });
  }

  // The request's number is our clock's last 32 bits as it was sent, so the reading is put at its
  // round trip's midpoint, from a race log's lines as well.
  function timeSync(payload, raw) {
    const said = timeSyncOf(payload);
    checkBoot(said.bootId);
    const roundTripMs = (Math.floor(now()) - said.sequence) >>> 0;
    timerClock.measure(said.us, now() - roundTripMs / 2);
    emit("clock", { timerUs: said.us, raw });
  }

  function detection(payload, raw) {
    if (now() - detectionAtMs < DETECTION_EVERY_MS) return;
    detectionAtMs = now();
    const said = detectionOf(payload);
    checkBoot(said.bootId);
    emit("device", { record: "detection", fields: said.slots.map(({ slot, ...levels }) => [`timer slot ${slot + 1}`, levels]), raw });
    ownLevels.tell(said.slots);
  }

  const readers = { [COMMANDS.status]: status, [COMMANDS.pass]: pass, [COMMANDS.detection]: detection };
  function read({ command, payload }, raw) {
    lastHeardAtMs = now();
    try {
      if (command === COMMANDS.response && payload[0] === COMMANDS.timeSync) timeSync(payload, raw);
      else if (readers[command]) readers[command](payload, raw);
      else emit("device", { ...(DEVICE_LINES[command]?.(payload) ?? { record: `0x${command.toString(16)}`, fields: [] }), raw });
    } catch (error) {
      // A payload shorter than this firmware's: read past its end.
      if (!(error instanceof RangeError)) throw error;
      health("garbled", { raw });
    }
  }

  return {
    packet(raw) {
      const decoded = decodePacket(raw);
      const hex = raw.toString("hex");
      if (!decoded) return health("garbled", { raw: hex });
      watch.heard();
      return read(decoded, hex);
    },
    sayLevels: ownLevels.again,
    recall: (lines) => recall(lines, ({ raw }) => read(decodePacket(Buffer.from(raw, "hex")), raw)),
    connected() {
      health("connected");
      if (lastHeardAtMs !== null) health("lapsed", { fromMs: lastHeardAtMs });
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

// The TCP connection to the timer, kept open until `close()`: `open({ host, port })` starts it, tried
// again after a drop. `onOpen()` is called at each connection, `onPacket(raw)` with each packet,
// `onClosed()` when one that had opened closes, and `onFailed(message)` when a try fails.
// `send(packet)` frames and sends one. `giveUp()` drops a connection, which is then made again.
function createConnection({ clock, onOpen, onPacket, onClosed, onFailed }) {
  let socket = null;
  let cancelRetry = null;
  let closed = false;

  function open(address) {
    const attempt = net.connect(address);
    const packets = createPacketReader();
    let opened = false;
    socket = attempt;
    attempt.setNoDelay(true);
    attempt.setTimeout(CONNECT_TIMEOUT_MS, () => attempt.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })));
    attempt.on("connect", () => {
      attempt.setTimeout(0);
      opened = true;
      onOpen();
    });
    attempt.on("data", (chunk) => packets.push(chunk).forEach((raw) => socket === attempt && onPacket(raw)));
    attempt.on("error", (error) => opened || onFailed(connectionFailure(error, address.host)));
    attempt.on("close", () => {
      if (closed) return;
      socket = null;
      if (opened) onClosed();
      cancelRetry = clock.schedule(() => open(address), RETRY_MS);
    });
  }

  return {
    open,
    send: (packet) => socket?.writable && socket.write(framed(packet)),
    giveUp: () => socket?.destroy(),
    close() {
      closed = true;
      cancelRetry?.();
      socket?.destroy();
      socket = null;
    },
  };
}

// What has been asked of the timer through `send(packet)` and not answered. `change(packet)` resolves
// "taken", "refused" or "unanswered", as the timer answers a change by sending it back, and
// `request(packet)` its answer's payload, or null. `heard(raw)` takes each packet from the timer,
// and `lost()` gives up on them all.
function createAsked({ send, answerWithinMs }) {
  const waiting = new Map();
  const ask = (key, packet, noAnswer) =>
    new Promise((done) => {
      const entry = { done, noAnswer };
      waiting.set(key, entry);
      setTimeout(() => waiting.get(key) === entry && settle(key, noAnswer), answerWithinMs).unref();
      send(packet);
    });
  function settle(key, answer) {
    const entry = waiting.get(key);
    waiting.delete(key);
    entry?.done(answer);
  }
  const keyOf = (command, payload) => Buffer.concat([Buffer.from([command]), payload]).toString("hex");
  return {
    change: (packet) => ask(keyOf(packet[0], decodePacket(packet).payload), packet, "unanswered"),
    request: (packet) => ask(packet[0], packet, null),
    heard(raw) {
      const { command, payload } = decodePacket(raw) ?? {};
      if (command === COMMANDS.ack) settle(payload.toString("hex"), "taken");
      if (command === COMMANDS.error) settle(payload.toString("hex"), "refused");
      if (command === COMMANDS.response) settle(payload[0], payload);
    },
    lost: () => [...waiting].forEach(([key, { noAnswer }]) => settle(key, noAnswer)),
  };
}

// The timer's slots as race control wants them, set through `asked` (createAsked), with what goes wrong
// said through `health`. `take(settings)` has their detection settings as the timer gave them on
// connecting, `ready()` says whether it is still connected, and `readChannels()` asks what each is on.
// `send(body)` is the slot writer's.
function createSlots({ asked, health, ready }) {
  // Each slot's detection settings and frequency, as the timer has them, and who race control has
  // setting its levels ("timer" or "race-control", null until it says).
  let detection = [];
  let onMhz = [];
  let levelsSetBy = null;
  // The slots given a channel since they were last tuned. Tuning one has it forget the pilot before,
  // whose stronger signal could hide the next one's, so a race's staging always tunes; but a
  // connection made again mid-race mustn't have it forget the pilots flying.
  const toTune = new Set();

  // A change to `slot` that isn't the slot writer's, sent again if it isn't answered.
  async function insist(slot, packet, sends = 1) {
    const answer = await asked.change(packet);
    if (!ready() || answer === "taken") return undefined;
    if (answer === "unanswered" && sends < SENDS) return insist(slot, packet, sends + 1);
    return health(answer, { timerSlot: slot + 1, ...(answer === "refused" && { wanted: { command: packet[0] }, got: null }) });
  }

  // Has each slot's levels set by whoever is to, its other detection settings left as the club has them.
  function giveLevels() {
    if (!ready() || levelsSetBy === null) return;
    const automatic = levelsSetBy === "timer";
    detection = detection.map(({ slot, settings }) => {
      if ((settings[0] === 1) === automatic) return { slot, settings };
      insist(slot, requests.setAutomatic(slot, settings, automatic));
      return { slot, settings: Buffer.from([automatic ? 1 : 0, ...settings.subarray(1)]) };
    });
  }

  async function tune(slot, mhz) {
    if (!toTune.has(slot) && onMhz[slot] === mhz) return "taken";
    const answer = await asked.change(requests.tune(slot, mhz));
    if (answer === "taken") {
      onMhz[slot] = mhz;
      toTune.delete(slot);
    }
    return answer;
  }

  const changesOf = ({ slot, frequencyMhz, enter, exit }) => [
    ...(frequencyMhz === undefined ? [] : [tune(slot, frequencyMhz)]),
    ...(enter === undefined ? [] : [asked.change(requests.setEnter(slot, enter))]),
    ...(exit === undefined ? [] : [asked.change(requests.setExit(slot, exit))]),
  ];

  return {
    take(settings) {
      detection = settings.filter(isTimerSlot);
      detection.forEach(({ slot }) => insist(slot, requests.switchOn(slot)));
      giveLevels();
    },
    async readChannels() {
      const slots = await asked.request(requests.slots());
      onMhz = slots ? frequenciesOf(slots) : [];
    },
    tuneAfresh: (slot) => toTune.add(slot),
    setLevelsSetBy(by) {
      levelsSetBy = by;
      giveLevels();
    },
    // A slot the timer hasn't got needs no parking; a pilot on one can't be timed.
    async send({ slots }) {
      const isFitted = ({ slot }) => slot < detection.length;
      if (slots.some((wanted) => !isFitted(wanted) && wanted.frequencyMhz !== PARKED_MHZ)) return "refused";
      const answers = await Promise.all(slots.filter(isFitted).flatMap(changesOf));
      return ["refused", "unanswered"].find((answer) => answers.includes(answer)) ?? "taken";
    },
  };
}

// The talk with the timer at `host()`, over a connection of its own (`open({ host, port })`): `ready`
// once it has said what slots it has, which only firmware we can use does, as nothing it says names
// its version, and `settled` once we also know the channels they are on. `reader` takes its packets
// from then, `onReady(settings)` its slots' detection settings, a promise waited for before it is
// settled, and `onSettled()` is called as it is.
function createSession({ clock, host, reader, answerWithinMs, onReady, onSettled }) {
  const timers = waitingOn(clock);
  const connection = createConnection({ clock, onOpen: opened, onPacket: heard, onClosed: dropped, onFailed: reader.failed });
  const asked = createAsked({ send: connection.send, answerWithinMs });
  let lastHeardAtMs = null;
  // The connection's number, so an answer waited for on one that has gone isn't acted on.
  let current = 0;
  let spoke = false;
  let ready = false;
  let settled = false;

  async function opened() {
    const mine = current;
    lastHeardAtMs = clock.now();
    timers.every(WATCH_MS, () => clock.now() - lastHeardAtMs >= RECONNECT_QUIET_MS && connection.giveUp());
    const answer = await asked.request(requests.detectionSettings());
    if (current !== mine) return;
    if (!answer) {
      if (spoke) reader.failed(`The timer at ${host()} is on firmware Lapstream can't use: it needs NaeTime's of 9 December 2026 or later.`);
      connection.giveUp();
      return;
    }
    ready = true;
    reader.connected();
    timers.every(CLOCK_EVERY_MS, () => connection.send(requests.timeSync(Math.floor(clock.now()) >>> 0)));
    connection.send(requests.sendStatus(SIGNAL_HZ));
    await onReady(detectionSettingsOf(answer));
    if (current !== mine) return;
    settled = true;
    onSettled();
  }

  function heard(raw) {
    spoke = true;
    lastHeardAtMs = clock.now();
    if (ready) reader.packet(raw);
    asked.heard(raw);
  }

  function ended() {
    if (ready) reader.disconnected();
    current += 1;
    spoke = false;
    ready = false;
    settled = false;
    timers.cancelAll();
    asked.lost();
  }

  // The timer serves one client, and hangs up on any other as it connects.
  function dropped() {
    if (!spoke) reader.failed(`The timer at ${host()} took the connection but said nothing: check NaeTime's own app, or anything else that uses the timer, isn't connected to it.`);
    ended();
  }

  return {
    asked,
    get ready() {
      return ready;
    },
    get settled() {
      return settled;
    },
    open: connection.open,
    close() {
      connection.close();
      ended();
    },
  };
}

// A driver for a NaeTime timer on `clock`, handing every driver line to `onLine`: the timer object
// race control takes (docs/design/race-log.md, "What race control sends the timer"), named `name`.
// `connect({ host, port })` starts it connecting, and it keeps connecting until `close()`.
// `answerWithinMs` is how long the timer has to answer.
function createNaetimeDriver({ clock, onLine, name = "NaeTime timer", answerWithinMs = ANSWER_WITHIN_MS }) {
  let host = null;
  // Whether a race is being picked back up, whose pilots the timer is already following.
  let carryingOn = false;
  const health = (event, fields = {}) => onLine({ kind: "health", atMs: clock.now(), event, ...fields });
  const reader = createNaetimeReader({ clock, onLine });
  const session = createSession({
    clock,
    host: () => host,
    reader,
    answerWithinMs,
    onReady(settings) {
      slots.take(settings);
      return slots.readChannels();
    },
    onSettled() {
      carryingOn = false;
      writer.setUp();
    },
  });
  const slots = createSlots({ asked: session.asked, health, ready: () => session.ready });
  const writer = createSlotWriter({ send: slots.send, isConnected: () => session.settled, health, timerSlots: TIMER_SLOTS, outOfUseMhz: PARKED_MHZ });

  return {
    get name() {
      return name;
    },
    timerSlots: TIMER_SLOTS,
    recall(lines) {
      carryingOn = true;
      reader.recall(lines);
    },
    connect({ host: at, port = DEFAULT_PORT }) {
      host = at;
      session.open({ host, port });
    },
    setFrequency(timerSlot, mhz) {
      if (!carryingOn) slots.tuneAfresh(timerSlot - 1);
      reader.sayLevels();
      writer.setFrequency(timerSlot, mhz);
    },
    setThreshold: writer.setThreshold,
    setExitBelow: writer.setExitBelow,
    // Who sets the levels a pass starts and ends at: "timer", as it learns them, or "race-control".
    setLevelsSetBy(by) {
      reader.sayLevels();
      slots.setLevelsSetBy(by);
    },
    // An RX5808 has no gain to set.
    setGain() {},
    // Passes arrive with no race run on the timer, so these do nothing.
    start() {},
    stop() {},
    close: session.close,
  };
}

module.exports = { createNaetimeReader, createNaetimeDriver };
