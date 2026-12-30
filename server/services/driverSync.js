"use strict";

// What every direct-timing driver needs to turn a timer's own clock and its numbered crossings
// into ours, to notice when it has gone quiet, and to carry on from a race log
// (docs/design/race-log.md). Pulled out once a second driver (FPVGate, beside the LapRF's) needed
// the same things, done the same way.

// How far apart two time records must be before the drift between them is used. A LapRF's clock
// drifts about 23 parts per million (docs/timers/laprf.md, block 2b): over a minute, 1.4 ms.
const DRIFT_SPAN_MS = 60000;

// A reading can be far out on its own: a LapRF's first after connecting was 21 ms early and now and
// then one was 54 ms late, and an FPVGate's first was 50 ms early (docs/timing-hardware-testing.md).
// So one is held against the middle one of this many, and not used past this far from it.
const READINGS = 5;
const FAR_OUT_MS = 5;

// How far apart a reading ({ timerMs, atMs }) has the two clocks.
const offsetOf = (reading) => reading.atMs - reading.timerMs;

// The latest of `readings` that isn't far out.
function soundest(readings) {
  const offsets = readings.map(offsetOf).sort((a, b) => a - b);
  const middle = offsets[offsets.length >> 1];
  return readings.findLast((reading) => Math.abs(offsetOf(reading) - middle) <= FAR_OUT_MS);
}

// Our time for a time on the timer's clock, from readings of it: the latest one's offset, and the
// rate between one of the first few and that, once they are `driftSpanMs` apart, neither being far
// out. Null until the first reading. `measure(timerUs, atMs)` takes the timer's time and when, on
// our clock, it was read (or estimated, for a driver that corrects for a round trip). The timer's
// clock is read, never set: setting a LapRF's hung it.
function createTimerClock({ driftSpanMs = DRIFT_SPAN_MS } = {}) {
  let first = [];
  let latest = [];
  return {
    measure(timerUs, atMs) {
      const reading = { timerMs: timerUs / 1000, atMs };
      if (first.length < READINGS) first = [...first, reading];
      latest = [...latest, reading].slice(-READINGS);
    },
    // Whether `timerUs` is earlier than the latest reading: the timer has restarted.
    goesBack: (timerUs) => latest.length > 0 && timerUs / 1000 < latest.at(-1).timerMs,
    toOurMs(timerUs) {
      if (!latest.length) return null;
      const from = soundest(first);
      const to = soundest(latest);
      const span = to.timerMs - from.timerMs;
      const rate = span >= driftSpanMs ? (to.atMs - from.atMs) / span : 1;
      return Math.round((to.atMs + (timerUs / 1000 - to.timerMs) * rate) * 1000) / 1000;
    },
    forget() {
      first = [];
      latest = [];
    },
  };
}

// More crossings than could be missed between two messages, a connection lost for hours included. A
// number further past the highest known isn't a crossing's: each one missed is listed, so believing it
// would take all the server's memory.
const MOST_MISSED = 10000;

// Whether `slot`, a timer's own number for one of its slots, can be one.
const isSlot = (slot) => Number.isInteger(slot) && slot >= 0;

// Whether `data`, a timer's message told apart by its `type`, can be used: `holds` says, by type, whether
// one has all race control needs of it. One that hasn't, from firmware that has changed or something else at
// the timer's address, is garbled: passed on, it would stop the server.
const isWhole = (data, holds) => typeof data?.type === "string" && data.type !== "" && (!Object.hasOwn(holds, data.type) || holds[data.type](data));

// A timer's crossings, numbered from when it was switched on: which have arrived, and the
// highest known, from a crossing's own number or from a count the timer reports separately (the
// LapRF's status record, FPVGate's hello and pong). What each new number says: one already
// received, one or more missed, or a timer that has restarted. Live numbers arrive in order, so
// one at or below the highest means the numbers have started again from 1. One too far past it
// (MOST_MISSED) is `unlikely`, and changes nothing else.
function createNumberedCrossings() {
  let seen = new Set();
  // The numbers missed that haven't come since.
  let owed = new Set();
  let askForOwed = false;
  let highest = null;
  // The numbers after the highest known, up to `until`, haven't arrived.
  const missedUpTo = (until) => {
    const missed = highest !== null && until > highest ? { from: highest + 1, until } : null;
    if (missed) for (let number = missed.from; number <= until; number += 1) owed.add(number);
    highest = Math.max(highest ?? until, until);
    return missed;
  };
  const isTooFar = (number) => highest !== null && number - highest > MOST_MISSED;
  // A restarted timer counts from 0 again, so whatever it counted before we heard from it was
  // made while we weren't listening: missed, like any other.
  const restart = () => {
    seen = new Set();
    owed = new Set();
    highest = 0;
  };
  return {
    // A crossing the timer sent; one sent again (`resent`, asked for or replayed) only fills a
    // gap, or repeats one already here.
    number(number, resent) {
      if (resent) {
        const repeat = seen.has(number);
        seen.add(number);
        owed.delete(number);
        return { repeat, restarted: false, missed: null };
      }
      const restarted = highest !== null && number <= highest;
      if (restarted) restart();
      if (isTooFar(number)) return { repeat: false, restarted, missed: null, unlikely: true };
      const missed = missedUpTo(number - 1);
      highest = number;
      seen.add(number);
      return { repeat: false, restarted, missed };
    },
    // The timer's own count of crossings so far (the LapRF's status record). The first one heard
    // is where this connection came in, so the ones before it aren't missed.
    count(count) {
      if (highest === null) {
        highest = count;
        return { restarted: false, missed: null };
      }
      const restarted = count < highest;
      if (restarted) restart();
      if (isTooFar(count)) return { restarted, missed: null, unlikely: true };
      const missed = missedUpTo(count);
      const again = askForOwed && owed.size > 0;
      askForOwed = false;
      return { restarted, missed: again ? { from: Math.min(...owed), until: Math.max(...owed) } : missed };
    },
    // The next count says again what is still owed: the numbers so far were read back from a race
    // log, and whatever was asked for then may never have been sent.
    recalled() {
      askForOwed = true;
    },
    // The timer's clock went back, or its boot id changed: it restarted, though no number has
    // said so yet.
    forget() {
      restart();
      return { restarted: true, missed: null };
    },
  };
}

// Watches for the timer going quiet: `health("quiet")` once nothing has been heard for
// `quietMs` while listening, and `health("heard")` when it speaks again.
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

// What a driver's reader is built on, on `clock` with its lines to `onLine`: the timer's clock and
// numbered crossings, and the watch for `quietMs` of silence (above); `now()` for its time;
// `emit(kind, fields)` and `health(event, fields)` for its lines; `report(said)`, for what a
// crossing's number or the timer's count says about the timer, a restarted one having a new clock;
// and `crossing(sent)` for a crossing as the timer sent it, `resent` when it was asked for again.
// `recall(lines, read)` has the reader read the timer's own lines of a race log again
// (`read(line)`, from its `raw`), as heard at the time and with nothing handed on, so it knows the
// timer's clock and numbering as it did when the log was written. With `numbered` false the timer's
// numbers aren't one run through all its crossings, so they are handed on and tell of nothing.
function createReading({ clock, onLine, quietMs, numbered = true }) {
  let recalledAtMs = null;
  const now = () => recalledAtMs ?? clock.now();
  const emit = (kind, fields) => recalledAtMs === null && onLine({ kind, atMs: now(), ...fields });
  const health = (event, fields = {}) => emit("health", { event, ...fields });
  const timerClock = createTimerClock();
  const book = createNumberedCrossings();
  function report({ restarted, missed, unlikely }) {
    if (restarted) {
      timerClock.forget();
      health("restarted");
    }
    if (missed) health("missed", missed);
    if (unlikely) health("garbled", { raw: "a crossing number far past the last" });
  }
  return {
    timerClock,
    book,
    watch: createQuietWatch({ clock, quietMs, health }),
    now,
    emit,
    health,
    report,
    crossing({ timerSlot, timerUs, peak, number, resent, raw }) {
      const { repeat, ...said } = numbered ? book.number(number, resent) : { repeat: false };
      report(said);
      if (said.unlikely) return;
      emit("crossing", { timerSlot, timerUs, crossedAtMs: timerClock.toOurMs(timerUs), peak, number, resent, repeat, raw });
    },
    recall(lines, read) {
      for (const line of lines) {
        if (line.kind === "health" || line.raw === undefined) continue;
        recalledAtMs = line.atMs;
        read(line);
      }
      recalledAtMs = null;
      book.recalled();
    },
  };
}

// Why a connection to the timer at `host` failed, in words that say what to check.
function connectionFailure(error, host) {
  if (error.code === "ECONNREFUSED") return `${host} refused the connection: check it is the timer's address, and that the timer is on.`;
  if (["EHOSTUNREACH", "ENETUNREACH", "ETIMEDOUT"].includes(error.code)) return `Can't reach the timer at ${host}: check it is on the same network as this computer.`;
  return `The timer at ${host}: ${error.message}`;
}

module.exports = { connectionFailure, createReading, isSlot, isWhole };
