"use strict";

// The timer's health as the race bar's pill shows it (docs/design/race-control.md, "The race
// bar"), from the driver's lines (docs/design/race-log.md): live while records arrive, slow after
// a second without one, quiet after five (the race bar's design). A LapRF sends its status every
// 50 ms, so a second without a record is already a sign; a timer that has hung, or is serving
// another client, says nothing at all.

const SLOW_MS = 1000;
const QUIET_MS = 5000;
// How often the level is looked at between lines: it changes with silence, which no line marks.
const TICK_MS = 250;
// How long the clock is read for before its drift is shown: over less, the network's few
// milliseconds of jitter are most of it, as the LapRF reader finds putting times on our clock.
const DRIFT_AFTER_MS = 60000;

// The level for silence since `lastHeardAtMs` at `nowMs`: never heard is quiet.
function levelOf(lastHeardAtMs, nowMs) {
  if (lastHeardAtMs === null || nowMs - lastHeardAtMs >= QUIET_MS) return "quiet";
  return nowMs - lastHeardAtMs >= SLOW_MS ? "slow" : "live";
}

// Watches the timer's lines (`line(driverLine)`) on `clock`, calling `onChange()` whenever the
// level changes. `status()` gives the level, when the timer was last heard, its firmware once it
// has said, when it was switched on (from its clock, in whole ms since power-on), when its clock
// was last read and how far it has drifted from ours since first read (`clockDrift`: { ms, overMs },
// ms ahead of ours; null until read for DRIFT_AFTER_MS), whether it is connected and why the last
// try at connecting failed, how many passings it has missed since `newRace()`, and each timer slot
// since then whose setup the timer didn't take or didn't answer (`setupProblems`:
// [{ timerSlot, event }], by timer slot). `stop()` ends the watching.
function createTimerHealth({ clock, onChange }) {
  let lastHeardAtMs = null;
  let level = "quiet";
  let connected = false;
  let firmware = null;
  let switchedOnAtMs = null;
  let lastClockAtMs = null;
  // The first and latest clock readings since the timer was switched on ({ atMs, timerUs }).
  let firstClock = null;
  let latestClock = null;
  let missed = 0;
  let failure = null;
  // Each timer slot's last problem, "refused" or "unanswered". The timer slot answering clears it:
  // a refusal comes after the answer it was found in.
  const setupProblems = new Map();

  // A clock reading: one behind the latest means the timer restarted, so its drift starts again.
  const clockRead = ({ atMs, timerUs }) => {
    if (!latestClock || timerUs < latestClock.timerUs) firstClock = { atMs, timerUs };
    latestClock = { atMs, timerUs };
    lastClockAtMs = atMs;
    switchedOnAtMs = Math.round(atMs - timerUs / 1000);
  };
  const clockDrift = () => {
    const overMs = latestClock ? latestClock.atMs - firstClock.atMs : 0;
    if (overMs < DRIFT_AFTER_MS) return null;
    return { ms: Math.round((latestClock.timerUs - firstClock.timerUs) / 1000 - overMs), overMs };
  };

  const relevel = () => {
    const next = levelOf(lastHeardAtMs, clock.now());
    if (next === level) return;
    level = next;
    onChange();
  };
  let cancel = null;
  const tick = () => {
    relevel();
    cancel = clock.schedule(tick, TICK_MS);
  };
  cancel = clock.schedule(tick, TICK_MS);

  // Each health event the watch keeps something of.
  const HEALTH = {
    connected: () => {
      connected = true;
      failure = null;
    },
    disconnected: () => (connected = false),
    failed: (line) => (failure = line.message),
    missed: (line) => (missed += line.until - line.from + 1),
    refused: (line) => setupProblems.set(line.timerSlot, "refused"),
    unanswered: (line) => setupProblems.set(line.timerSlot, "unanswered"),
  };

  return {
    line(driverLine) {
      if (driverLine.kind === "health") HEALTH[driverLine.event]?.(driverLine);
      if (driverLine.kind === "clock") clockRead(driverLine);
      if (driverLine.kind === "device" && driverLine.record === "descriptor") firmware = Object.fromEntries(driverLine.fields).firmware ?? null;
      if (driverLine.kind === "device" && driverLine.record === "rfSetup") setupProblems.delete(Object.fromEntries(driverLine.fields).slot);
      // Its own health lines aren't the timer speaking: "quiet" comes from the reader's watch.
      if (driverLine.kind !== "health") lastHeardAtMs = driverLine.atMs;
      relevel();
    },
    newRace() {
      missed = 0;
      setupProblems.clear();
    },
    status: () => ({
      level,
      lastHeardAtMs,
      connected,
      failure,
      firmware,
      switchedOnAtMs,
      lastClockAtMs,
      clockDrift: clockDrift(),
      missed,
      setupProblems: [...setupProblems].sort(([a], [b]) => a - b).map(([timerSlot, event]) => ({ timerSlot, event })),
    }),
    stop: () => cancel?.(),
  };
}

module.exports = { createTimerHealth };
