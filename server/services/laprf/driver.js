"use strict";

const net = require("net");
const { waitingOn } = require("../clock");
const { createRecordReader, decodeRecord, requests } = require("./protocol");

// The LapRF driver (docs/design/race-log.md): its reading half, the
// timer's bytes in and the driver's lines out, which playback also feeds from a capture; and the
// driver itself, which connects to a timer, sets it up and sends it race control's commands.

// Longer than the timer's default status interval (2 s), so a working timer never trips it.
const QUIET_MS = 5000;
// The flags of a passing the timer sent again because it was asked to.
const RESENT_FLAGS = 255;
// How far apart two time records must be before the drift between them is used. The clocks
// drift about 23 parts per million (laprf.md, block 2b): over a minute, 1.4 ms.
const DRIFT_SPAN_MS = 60000;

// Our time for a time on the timer's clock, from its time records: the latest one's offset,
// and the rate between the first and the latest once they are DRIFT_SPAN_MS apart. Null until
// the first time record. The timer's clock is read, never set: setting a V1's hung it.
function createTimerClock() {
  let first = null;
  let latest = null;
  return {
    measure(timerUs, atMs) {
      latest = { timerMs: timerUs / 1000, atMs };
      first ??= latest;
    },
    // Whether `timerUs` is earlier than the latest time record: the timer has restarted.
    goesBack: (timerUs) => latest !== null && timerUs / 1000 < latest.timerMs,
    toOurMs(timerUs) {
      if (!latest) return null;
      const span = latest.timerMs - first.timerMs;
      const rate = span >= DRIFT_SPAN_MS ? (latest.atMs - first.atMs) / span : 1;
      return Math.round((latest.atMs + (timerUs / 1000 - latest.timerMs) * rate) * 1000) / 1000;
    },
    forget() {
      first = null;
      latest = null;
    },
  };
}

// The timer's passing numbers since it was switched on: which have arrived, and the highest it
// is known to have counted, from its passings and from the count in each status record. What
// each new number says: a passing already received, passings missed, or a timer that has
// restarted. Live passings arrive in number order, so a live number at or below the highest
// means the numbers have started again from 1. None of the captures' 1,900 status records
// counted a passing before it had arrived, so a count ahead of the passings is a miss.
function createPassingBook() {
  let seen = new Set();
  let highest = null;
  // The numbers after the highest known, up to `until`, haven't arrived.
  const missedUpTo = (until) => {
    const missed = highest !== null && until > highest ? { from: highest + 1, until } : null;
    highest = Math.max(highest ?? until, until);
    return missed;
  };
  // A restarted timer counts from 0 again, so whatever it counted before we heard from it was
  // made while we weren't listening: missed, like any other.
  const restart = () => {
    seen = new Set();
    highest = 0;
  };
  return {
    // A passing the timer sent; one sent again only fills a gap, or repeats one already here.
    passing(number, resent) {
      if (resent) {
        const repeat = seen.has(number);
        seen.add(number);
        return { repeat, restarted: false, missed: null };
      }
      const restarted = highest !== null && number <= highest;
      if (restarted) restart();
      const missed = missedUpTo(number - 1);
      highest = number;
      seen.add(number);
      return { repeat: false, restarted, missed };
    },
    // The timer's count of passings so far. The first one heard is where this connection came
    // in, so the passings before it aren't missed.
    count(count) {
      if (highest === null) {
        highest = count;
        return { restarted: false, missed: null };
      }
      const restarted = count < highest;
      if (restarted) restart();
      return { restarted, missed: missedUpTo(count) };
    },
    // The timer's clock went back: it restarted, though no number has said so yet.
    forget() {
      restart();
      return { restarted: true, missed: null };
    },
  };
}

// A record's named fields as an object; fields that repeat (a slot per receiver) keep the last.
const valuesOf = (fields) => Object.fromEntries(fields.filter((f) => f.name && f.size > 0).map((f) => [f.name, f.value]));

// The signal level of each receiver in a status record, receiver 1 first: the record lists them
// as slot and level pairs.
function levelsOf(fields) {
  const levels = [];
  let slot = null;
  for (const field of fields) {
    if (field.name === "slot") slot = field.value;
    else if (field.name === "rssi" && slot !== null) levels[slot - 1] = field.value;
  }
  return Array.from(levels, (level) => level ?? null);
}

// Watches for the timer going quiet: `health("quiet")` once nothing has been heard for
// `quietMs` while listening, and `health("heard")` when it speaks again. A timer serving another
// client, or one that has hung, says nothing at all, so silence is the only sign of either.
function createQuietWatch({ clock, quietMs, health }) {
  let cancel = null;
  let lastHeardAtMs = null;
  let quiet = false;
  const listen = () => {
    cancel?.();
    cancel = clock.schedule(() => {
      quiet = true;
      cancel = null;
      health("quiet", { lastHeardAtMs });
    }, quietMs);
  };
  return {
    listen,
    heard() {
      lastHeardAtMs = clock.now();
      if (quiet) health("heard");
      quiet = false;
      listen();
    },
    stop() {
      cancel?.();
      cancel = null;
      quiet = false;
    },
  };
}

// A LapRF reader on `clock`, handing each driver line to `onLine`. `bytes(chunk)` takes what
// the timer sent; `connected()`, `disconnected()` and `failed(message)` say what the connection
// did. Silence for `quietMs` while connected is reported.
function createLaprfReader({ clock, onLine, quietMs = QUIET_MS }) {
  const records = createRecordReader();
  const timerClock = createTimerClock();
  const book = createPassingBook();
  const emit = (kind, fields) => onLine({ kind, atMs: clock.now(), ...fields });
  const health = (event, fields = {}) => emit("health", { event, ...fields });
  const watch = createQuietWatch({ clock, quietMs, health });

  // What a passing number or a status count says about the timer, as health lines.
  function report({ restarted, missed }) {
    if (restarted) {
      timerClock.forget();
      health("restarted");
    }
    if (missed) health("missed", missed);
  }

  function passing(values, raw) {
    const resent = values.flags === RESENT_FLAGS;
    const { repeat, ...said } = book.passing(values.passingNumber, resent);
    report(said);
    const timerUs = Number(values.time);
    emit("crossing", {
      receiver: values.slot,
      timerUs,
      crossedAtMs: timerClock.toOurMs(timerUs),
      peak: values.peakHeight,
      number: values.passingNumber,
      resent,
      repeat,
      raw,
    });
  }

  function time(values, raw) {
    const timerUs = Number(values.time);
    if (timerClock.goesBack(timerUs)) report({ ...book.forget(), restarted: true });
    timerClock.measure(timerUs, clock.now());
    emit("clock", { timerUs, raw });
  }

  // One whole record from the timer, as its driver line.
  function record(raw) {
    const hex = raw.toString("hex");
    const decoded = decodeRecord(raw);
    if (!decoded.fields || !decoded.crcOk || !decoded.lengthOk) return health("garbled", { raw: hex });
    watch.heard();
    const values = valuesOf(decoded.fields);
    if (decoded.name === "passing") return passing(values, hex);
    if (decoded.name === "time") return time(values, hex);
    if (decoded.name === "status") {
      report(book.count(values.detectionCount));
      return emit("signal", { levels: levelsOf(decoded.fields), raw: hex });
    }
    const fields = decoded.fields.map((f) => [f.name || `0x${f.signature.toString(16)}`, f.value ?? f.hex]);
    return emit("device", { record: decoded.name || decoded.type, fields, raw: hex });
  }

  // A connection attempt that fails closes without ever having connected, so only one that did
  // reports going.
  let connected = false;
  return {
    bytes(chunk) {
      records.push(chunk).forEach((item) => (item.raw ? record(item.raw) : health("garbled", { raw: item.junk.toString("hex") })));
    },
    connected() {
      connected = true;
      health("connected");
      watch.listen();
    },
    disconnected() {
      watch.stop();
      if (connected) health("disconnected");
      connected = false;
    },
    failed(message) {
      watch.stop();
      health("failed", { message });
    },
  };
}

// The LapRF's own port.
const LAPRF_PORT = 5403;
const RECEIVERS = 8;
// Status every 50 ms: 20 signal readings a second, which the race timeline draws, as the made-up
// timer sends them. A V1 kept up at 50 ms (block 2b).
const STATUS_EVERY_MS = 50;
// The timer's own minimum lap, set as low as it goes, so it drops no crossings and race control's
// rules decide. A V1 takes 1 ms (block 2d).
const LOWEST_MIN_LAP_MS = 1;
// Where a receiver out of use is parked: a frequency off Raceband that a V1 takes. Not switched
// off, as a V1 hands a switched-off receiver's circuit to the next one on, so every receiver above
// it moves circuit: a faulty receiver's circuit would pass to another pilot, and an empty seat's
// would shift the seats above it (docs/design/race-control.md, "Staging").
const PARKED_MHZ = 5945;
// How often the timer's clock is read, for putting its times on ours.
const CLOCK_EVERY_MS = 10000;
// After this long with nothing heard the connection is made again: a timer serving a newer
// connection, or one that has hung, never closes the old one (laprf.md, blocks 2 and 2b).
const RECONNECT_QUIET_MS = 10000;
// How long between tries at connecting, and how long a try may take.
const RETRY_MS = 3000;
const CONNECT_TIMEOUT_MS = 5000;
// A record the timer answers is sent again if no answer comes in this long, and given up on after
// SENDS. A V1 answered each within a few milliseconds (15 Nov).
const ANSWER_WITHIN_MS = 2000;
const SENDS = 2;
// The wait after each record, or after its answer, before the next goes. Changes sent as fast as
// a V1 answered them hung it after 6 to 11 (laprf.md, "What block E showed"); 250 ms held, and
// nothing shorter was tried.
const SEND_GAP_MS = 250;
// How often the driver looks for silence.
const WATCH_MS = 1000;

// Why a connection to the timer at `host` failed, in words that say what to check. A timer on a
// cable straight to the laptop gives out no addresses, so the laptop needs a fixed one on the
// timer's network.
function failureMessage(error, host) {
  if (error.code === "ECONNREFUSED") return `${host} refused the connection: check it is the timer's address, and that the timer is on.`;
  if (!["EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT", "EADDRNOTAVAIL"].includes(error.code)) return `The timer at ${host}: ${error.message}`;
  const network = /^\d+\.\d+\.\d+\.\d+$/.test(host) ? ` (${host.split(".").slice(0, 3).join(".")}.x)` : "";
  return `Can't reach the timer at ${host}: check the cable, and that this computer has a fixed address on the timer's network${network}.`;
}

// Sends the timer one record at a time through `write(bytes)` on `clock`, as a V1 takes only the
// first of several that arrive together, and spaced, as fast ones hung it (docs/ideas/laprf.md,
// "What block E showed"). A record with an `answer` (a test of a driver line) waits for it, is
// sent again if it doesn't come within ANSWER_WITHIN_MS, and after SENDS goes to
// `unanswered(record)`. Then, or straight after a record with no answer, SEND_GAP_MS passes
// before the next. `heard(line)` says whether a line answered the record waiting.
function createOutbox({ clock, write, unanswered }) {
  let queue = [];
  // The record sent and waited on: { record, sends, cancel, done }, done once it has been
  // answered or given up on and only the gap is left.
  let current = null;

  function next() {
    current = null;
    const record = queue.shift();
    if (record) send(record, 1);
  }
  function send(record, sends) {
    write(record.bytes);
    const done = !record.answer;
    current = { record, sends, done, cancel: clock.schedule(done ? next : waited, done ? SEND_GAP_MS : ANSWER_WITHIN_MS) };
  }
  function rest() {
    current.done = true;
    current.cancel = clock.schedule(next, SEND_GAP_MS);
  }
  function waited() {
    const { record, sends } = current;
    if (sends < SENDS) return send(record, sends + 1);
    unanswered(record);
    rest();
  }

  return {
    push(record) {
      queue.push(record);
      if (!current) next();
    },
    heard(line) {
      if (!current || current.done || !current.record.answer(line)) return false;
      current.cancel();
      rest();
      return true;
    },
    // Whether a change to `receiver` is waiting to go, or for its answer.
    waitingFor: (receiver) => (current && !current.done && current.record.receiver === receiver) || queue.some((record) => record.receiver === receiver),
    clear() {
      current?.cancel();
      current = null;
      queue = [];
    },
  };
}

// The answer each request waits for: a receiver's new setup, the timer's descriptor, its clock.
const slotOf = (fields) => fields.find(([name]) => name === "slot")?.[1];
const setupOf = (receiver) => (line) => line.kind === "device" && line.record === "rfSetup" && slotOf(line.fields) === receiver;
const DESCRIPTOR = (line) => line.kind === "device" && line.record === "descriptor";
const CLOCK = (line) => line.kind === "clock";

// Whether a receiver's setup as the timer answered it (`got`, its named fields) is what was sent
// it (`wanted`: { frequencyMhz, threshold } as far as they were sent, and `gain`).
function setupMatches(wanted, got) {
  if (wanted.frequencyMhz !== undefined && (got.enabled !== 1 || got.frequencyMhz !== wanted.frequencyMhz)) return false;
  if (wanted.threshold !== undefined && Math.abs(got.threshold - wanted.threshold) > 0.5) return false;
  return wanted.gain === undefined || wanted.gain === null || got.gain === wanted.gain;
}

// A LapRF driver on `clock`, handing every driver line to `onLine`: the timer object race control
// takes (docs/design/race-log.md, "What race control sends the timer"), named `name`.
// `connect({ host, port })` starts it connecting, and it keeps connecting until `close()`. Each
// connection sets the timer up afresh: status every 50 ms, the lowest minimum lap, and the
// channels, thresholds and gains race control last sent, as a timer forgets them when switched
// off. Every record goes through the outbox, one at a time. It never saves the setup to the
// timer's memory, never sets its clock and never sends state control, so
// start() and stop() do nothing.
function createLaprfDriver({ clock, onLine, name = "LapRF" }) {
  // What race control last sent each receiver.
  const wanted = Array.from({ length: RECEIVERS }, () => ({}));
  const timers = waitingOn(clock);
  let address = null;
  let socket = null;
  let connected = false;
  let closed = false;
  let lastHeardAtMs = null;
  let cancelRetry = null;
  // Whether the driver gave the connection up for silence, which it makes again at once.
  let gaveUp = false;

  const health = (event, fields = {}) => onLine({ kind: "health", atMs: clock.now(), event, ...fields });
  const outbox = createOutbox({
    clock,
    write: (bytes) => connected && socket.write(bytes),
    unanswered: ({ receiver }) => receiver && health("unanswered", { receiver }),
  });
  const send = (bytes, answer) => connected && outbox.push({ bytes, answer });

  // A change to `receiver`, to be answered with its new setup.
  function change(receiver, bytes) {
    if (connected) outbox.push({ bytes, receiver, answer: setupOf(receiver) });
  }

  // Once a receiver has nothing more to go or be answered, its setup is checked against all that
  // was sent it.
  function checkSetup(fields) {
    const got = Object.fromEntries(fields);
    if (outbox.waitingFor(got.slot)) return;
    const { gain, ...sent } = wanted[got.slot - 1];
    if (!setupMatches({ ...sent, gain }, got)) health("refused", { receiver: got.slot, wanted: { ...sent, gain }, got });
  }

  // Everything race control has sent `receiver`, sent again.
  function tuneAgain(receiver) {
    const { frequencyMhz, threshold, gain } = wanted[receiver - 1];
    if (frequencyMhz !== undefined) change(receiver, requests.setSlot(receiver, frequencyMhz));
    if (threshold !== undefined) change(receiver, requests.setThreshold(receiver, threshold));
    if (gain !== null && gain !== undefined) change(receiver, requests.setGain(receiver, gain));
  }

  // The clock first, as a timer that restarted mid-race has its passings on no clock of ours until
  // it is read. The two records the timer doesn't answer are kept apart by one it does, so they
  // can't arrive together even where a manual clock runs both waits in one step (the tests').
  function setUp() {
    outbox.clear();
    send(requests.time(), CLOCK);
    send(requests.statusInterval(STATUS_EVERY_MS));
    send(requests.version(), DESCRIPTOR);
    send(requests.minLap(LOWEST_MIN_LAP_MS));
    for (let receiver = 1; receiver <= RECEIVERS; receiver += 1) tuneAgain(receiver);
  }

  const reader = createLaprfReader({
    clock,
    onLine(line) {
      if (line.kind !== "health") lastHeardAtMs = line.atMs;
      onLine(line);
      if (outbox.heard(line) && line.record === "rfSetup") checkSetup(line.fields);
      if (line.kind === "health" && line.event === "missed") send(requests.resend(line.from, line.until));
      if (line.kind === "health" && line.event === "restarted") setUp();
    },
  });

  // Silence past RECONNECT_QUIET_MS gives the connection up.
  function watch() {
    if (clock.now() - lastHeardAtMs < RECONNECT_QUIET_MS) return;
    gaveUp = true;
    socket.destroy();
  }

  function open() {
    cancelRetry = null;
    if (closed) return;
    const { host, port } = address;
    const attempt = net.connect({ host, port });
    socket = attempt;
    attempt.setTimeout(CONNECT_TIMEOUT_MS);
    attempt.on("connect", () => {
      attempt.setTimeout(0);
      // Each record out at once, on its own: Nagle's algorithm would hold one back for the
      // timer's acknowledgement, then send it with the next, together.
      attempt.setNoDelay(true);
      connected = true;
      lastHeardAtMs = clock.now();
      reader.connected();
      setUp();
      timers.at(clock.now() + CLOCK_EVERY_MS, () => timers.every(CLOCK_EVERY_MS, () => send(requests.time(), CLOCK)));
      timers.at(clock.now() + WATCH_MS, function tick() {
        watch();
        if (connected && socket === attempt) timers.at(clock.now() + WATCH_MS, tick);
      });
    });
    attempt.on("timeout", () => attempt.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })));
    attempt.on("data", (chunk) => socket === attempt && reader.bytes(chunk));
    attempt.on("error", (error) => connected || reader.failed(failureMessage(error, host)));
    attempt.on("close", () => {
      if (socket !== attempt) return;
      const wasConnected = connected;
      socket = null;
      connected = false;
      timers.cancelAll();
      outbox.clear();
      if (wasConnected) reader.disconnected();
      // A connection given up for silence is made again at once. Any other end waits, so a timer
      // that takes connections and drops them isn't asked again and again.
      if (!closed) cancelRetry = clock.schedule(open, gaveUp ? 0 : RETRY_MS);
      gaveUp = false;
    });
  }

  return {
    get name() {
      return name;
    },
    receivers: RECEIVERS,
    connect({ host, port = LAPRF_PORT }) {
      address = { host, port };
      open();
    },
    setFrequency(receiver, mhz) {
      const frequencyMhz = mhz ?? PARKED_MHZ;
      wanted[receiver - 1].frequencyMhz = frequencyMhz;
      change(receiver, requests.setSlot(receiver, frequencyMhz));
    },
    setThreshold(receiver, value) {
      wanted[receiver - 1].threshold = value;
      change(receiver, requests.setThreshold(receiver, value));
    },
    // Null sends nothing, leaving the timer's own gain; one sent before stays until it is
    // switched off, as the timer's own isn't known to go back to.
    setGain(receiver, gain) {
      wanted[receiver - 1].gain = gain;
      if (gain !== null) change(receiver, requests.setGain(receiver, gain));
    },
    start() {},
    stop() {},
    close() {
      closed = true;
      cancelRetry?.();
      timers.cancelAll();
      outbox.clear();
      const was = socket;
      socket = null;
      connected = false;
      was?.destroy();
      reader.disconnected();
    },
  };
}

module.exports = { createLaprfReader, createLaprfDriver, PARKED_MHZ };
