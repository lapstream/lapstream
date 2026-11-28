"use strict";

// Clocks for services that take their time and timers as `now()` and `schedule(fn, ms) ->
// cancel` rather than from the computer: the speech feed, the timing drivers and playback, and
// race control. A clock moved by hand repeats a replay exactly, and paced, plays a race back
// faster than real time inside the server (docs/design/race-log.md, "Playback").

// The computer's clock. Its timers are unref'd, so pacing a line or a race never holds the
// process open on shutdown.
const realClock = {
  now: () => Date.now(),
  schedule(fn, ms) {
    const timer = setTimeout(fn, ms).unref();
    return () => clearTimeout(timer);
  },
};

// Timers on a clock moved by hand. `clock` is any object whose `now` property is the time in
// ms, such as the replay tool's fake Date's. `runUntil(ms)` fires each timer due by then in
// turn, with the clock at its due time, and leaves the clock at `ms`; `runUntil(Infinity)` runs
// them all out, leaving the clock at the last.
function manualTimers(clock) {
  let timers = [];
  const schedule = (fn, ms) => {
    const timer = { due: clock.now + ms, fn };
    timers.push(timer);
    return () => {
      timers = timers.filter((t) => t !== timer);
    };
  };
  function runUntil(ms) {
    for (;;) {
      const due = timers.filter((t) => t.due <= ms).sort((a, b) => a.due - b.due)[0];
      if (!due) break;
      timers = timers.filter((t) => t !== due);
      clock.now = due.due;
      due.fn();
    }
    if (Number.isFinite(ms)) clock.now = Math.max(clock.now, ms);
  }
  return { schedule, runUntil };
}

// A clock moved by hand from `startMs`, with `runUntil` as manualTimers has it.
function manualClock(startMs) {
  const time = { now: startMs };
  const { schedule, runUntil } = manualTimers(time);
  return { now: () => time.now, schedule, runUntil };
}

// How often a paced clock is moved on, in real time.
const PACE_STEP_MS = 20;

// Moves a manual clock along with real time, `speed` times as fast, until `stop()`. Timers fire
// in order, each with the clock at its due time, within PACE_STEP_MS of real time of when they
// fall due; one scheduled from outside (a command from a page) is picked up at the next step.
function pace(clock, { speed = 1 } = {}) {
  const realStart = Date.now();
  const clockStart = clock.now();
  const interval = setInterval(() => clock.runUntil(clockStart + (Date.now() - realStart) * speed), PACE_STEP_MS).unref();
  return { stop: () => clearInterval(interval) };
}

// Timers on `clock` that can all be cancelled at once: `at(atMs, fn)`, `every(ms, fn)` from now
// (its first at once), and `cancelAll()`. Each is forgotten once it fires.
function waitingOn(clock) {
  const cancels = new Set();
  const at = (atMs, fn) => {
    const cancel = clock.schedule(() => {
      cancels.delete(cancel);
      fn();
    }, Math.max(0, atMs - clock.now()));
    cancels.add(cancel);
  };
  const every = (everyMs, fn) => {
    const tick = () => {
      fn();
      at(clock.now() + everyMs, tick);
    };
    tick();
  };
  const cancelAll = () => {
    cancels.forEach((cancel) => cancel());
    cancels.clear();
  };
  return { at, every, cancelAll };
}

module.exports = { realClock, manualTimers, manualClock, pace, waitingOn };
