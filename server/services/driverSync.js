"use strict";

// What every direct-timing driver needs to turn a timer's own clock and its numbered crossings
// into ours, and to notice when it has gone quiet (docs/design/race-log.md). Pulled out once a
// second driver (FPVGate, beside the LapRF's) needed the same three things, done the same way.

// How far apart two time records must be before the drift between them is used.
const DRIFT_SPAN_MS = 60000;

// Our time for a time on the timer's clock, from readings of it: the latest one's offset, and
// the rate between the first and the latest once they are `driftSpanMs` apart. Null until the
// first reading. `measure(timerUs, atMs)` takes the timer's time and when, on our clock, it was
// read (or estimated, for a driver that corrects for a round trip). The timer's clock is read,
// never set: setting a LapRF's hung it.
function createTimerClock({ driftSpanMs = DRIFT_SPAN_MS } = {}) {
  let first = null;
  let latest = null;
  return {
    measure(timerUs, atMs) {
      latest = { timerMs: timerUs / 1000, atMs };
      first ??= latest;
    },
    // Whether `timerUs` is earlier than the latest reading: the timer has restarted.
    goesBack: (timerUs) => latest !== null && timerUs / 1000 < latest.timerMs,
    toOurMs(timerUs) {
      if (!latest) return null;
      const span = latest.timerMs - first.timerMs;
      const rate = span >= driftSpanMs ? (latest.atMs - first.atMs) / span : 1;
      return Math.round((latest.atMs + (timerUs / 1000 - latest.timerMs) * rate) * 1000) / 1000;
    },
    forget() {
      first = null;
      latest = null;
    },
  };
}

// A timer's crossings, numbered from when it was switched on: which have arrived, and the
// highest known, from a crossing's own number or from a count the timer reports separately (the
// LapRF's status record; FPVGate has no equivalent). What each new number says: one already
// received, one or more missed, or a timer that has restarted. Live numbers arrive in order, so
// one at or below the highest means the numbers have started again from 1.
function createNumberedCrossings() {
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
    // A crossing the timer sent; one sent again (`resent`, asked for or replayed) only fills a
    // gap, or repeats one already here.
    number(number, resent) {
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
    // The timer's own count of crossings so far (the LapRF's status record). The first one heard
    // is where this connection came in, so the ones before it aren't missed.
    count(count) {
      if (highest === null) {
        highest = count;
        return { restarted: false, missed: null };
      }
      const restarted = count < highest;
      if (restarted) restart();
      return { restarted, missed: missedUpTo(count) };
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

module.exports = { createTimerClock, createNumberedCrossings, createQuietWatch };
