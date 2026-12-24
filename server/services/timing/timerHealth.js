"use strict";

const { DRIVER_KINDS } = require("./raceLog");

// The timer's health as the race bar's pill shows it (docs/design/race-control.md, "The race
// bar"), from the driver's lines (docs/design/race-log.md): live while records arrive, slow after
// a second without one, quiet after fifteen. A LapRF sends its status every 50 ms, so a second
// without a record is already a sign; a timer that has hung, or is serving another client, says
// nothing at all.

const SLOW_MS = 1000;
// Quiet tells the race director to end the race, so it waits until the drivers have tried
// connecting again (after 10 seconds' silence) and that try has had its 5 seconds. Not the drivers' own
// "quiet" line, which only notes a silence in the race log.
const QUIET_MS = 15000;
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

// What the timer's silences may have cost: the last of SLOW_MS or more (`silence`, { fromMs,
// untilMs }), the passings missed that haven't come since (`missing`, how many, and `missedAtMs`,
// when the latest were noticed), each null until there is one, and each stretch since `newRace()`
// that it wasn't timing, switched off or out of touch too long (`notTiming`, [{ fromMs, untilMs }]).
// `heard(atMs)` takes each time the timer speaks, `came(number)` a passing, true for one that was
// missing, and the rest the driver's health lines of the same names.
function createGaps() {
  const missing = new Set();
  let lastHeardAtMs = null;
  let silence = null;
  let missedAtMs = null;
  let notTiming = [];
  const silentUntil = (atMs) => lastHeardAtMs !== null && atMs - lastHeardAtMs >= SLOW_MS;
  return {
    heard(atMs) {
      if (silentUntil(atMs)) silence = { fromMs: lastHeardAtMs, untilMs: atMs };
      lastHeardAtMs = atMs;
    },
    came: (number) => missing.delete(number),
    missed({ from, until, atMs }) {
      for (let number = from; number <= until; number += 1) missing.add(number);
      missedAtMs = atMs;
    },
    // Its numbers start again from 1, and what it hadn't sent went with its power. A restart is
    // noticed in the first record heard or one soon after, so it was off from the silence before.
    restarted({ atMs }) {
      missing.clear();
      notTiming = [...notTiming, { fromMs: silentUntil(atMs) ? lastHeardAtMs : (silence?.fromMs ?? atMs), untilMs: atMs }];
    },
    lapsed({ fromMs, atMs }) {
      notTiming = [...notTiming, { fromMs, untilMs: atMs }];
    },
    newRace() {
      missing.clear();
      notTiming = [];
    },
    now: () => ({ silence, missing: missing.size, missedAtMs, notTiming }),
  };
}

// The timer's clock as it is read (`read({ atMs, timerUs })`): when it last was, when the timer was
// switched on, and how far it has drifted from ours since first read, as `status()` gives them.
function createClockReadings() {
  let first = null;
  let latest = null;
  const drift = () => {
    const overMs = latest ? latest.atMs - first.atMs : 0;
    if (overMs < DRIFT_AFTER_MS) return null;
    return { ms: Math.round((latest.timerUs - first.timerUs) / 1000 - overMs), overMs };
  };
  return {
    // A reading behind the latest means the timer restarted, so its drift starts again.
    read({ atMs, timerUs }) {
      if (!latest || timerUs < latest.timerUs) first = { atMs, timerUs };
      latest = { atMs, timerUs };
    },
    now: () => ({
      switchedOnAtMs: latest && Math.round(latest.atMs - latest.timerUs / 1000),
      lastClockAtMs: latest && latest.atMs,
      clockDrift: drift(),
    }),
  };
}

// What is wrong with single timer slots while the timer itself is there: each one's last setup
// problem, "refused" or "unanswered", until it answers (a refusal comes after the answer it was found
// in) or `newRace()`; and those whose own receiver has stopped answering, kept through `newRace()`,
// as the timer says only when one goes quiet and when it is back. Each says whether it changed anything.
function createTimerSlotProblems() {
  const setupProblems = new Map();
  const quietTimerSlots = new Set();
  return {
    notSet: ({ timerSlot, event }) => Boolean(setupProblems.set(timerSlot, event)),
    answered: (timerSlot) => setupProblems.delete(timerSlot),
    quiet: ({ timerSlot }) => Boolean(quietTimerSlots.add(timerSlot)),
    heard: ({ timerSlot }) => quietTimerSlots.delete(timerSlot),
    newRace: () => setupProblems.clear(),
    now: () => ({
      setupProblems: [...setupProblems].sort(([a], [b]) => a - b).map(([timerSlot, event]) => ({ timerSlot, event })),
      quietTimerSlots: [...quietTimerSlots].sort((a, b) => a - b),
    }),
  };
}

// Watches the timer's lines (`line(driverLine)`) on `clock`, calling `onChange()` whenever the
// level changes. `status()` gives the level, when the timer was last heard, its firmware once it
// has said, when it was switched on (from its clock, in whole ms since power-on), when its clock
// was last read and how far it has drifted from ours since first read (`clockDrift`: { ms, overMs },
// ms ahead of ours; null until read for DRIFT_AFTER_MS), whether it is connected and why the last
// try at connecting failed, how many passings it has missed since `newRace()` that haven't come
// since (`missing`), and each timer slot since then whose setup the timer didn't take or didn't
// answer (`setupProblems`: [{ timerSlot, event }], by timer slot), and the timer slots whose own
// receiver has stopped answering while the timer hasn't (`quietTimerSlots`). `hearing()` gives what
// a race's late laps are judged by (lateLaps.js): the level, when it was last heard, and its gaps
// (`createGaps`). `recall(lines)` carries on from a race log's, heard before the server stopped, so
// the time since is a silence like any other, waited out from now (`listeningFromMs`). `stop()`
// ends the watching.
function createTimerHealth({ clock, onChange }) {
  let lastHeardAtMs = null;
  let listeningFromMs = clock.now();
  let level = "quiet";
  let connected = false;
  let firmware = null;
  const clockReadings = createClockReadings();
  const gaps = createGaps();
  let failure = null;
  const timerSlots = createTimerSlotProblems();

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

  // Each health event the watch keeps something of, and whether to call `onChange()` for it.
  const HEALTH = {
    connected: () => {
      connected = true;
      failure = null;
    },
    disconnected: () => (connected = false),
    failed: (line) => (failure = line.message),
    missed(line) {
      gaps.missed(line);
      return true;
    },
    restarted: gaps.restarted,
    lapsed: gaps.lapsed,
    refused: timerSlots.notSet,
    unanswered: timerSlots.notSet,
    "slot-quiet": timerSlots.quiet,
    "slot-heard": timerSlots.heard,
  };

  // What a line tells the watch, and whether `onChange()` is due for more than the level.
  function take(driverLine) {
    if (driverLine.kind === "health") return HEALTH[driverLine.event]?.(driverLine) === true;
    if (driverLine.kind === "clock") clockReadings.read(driverLine);
    if (driverLine.kind === "device" && driverLine.record === "descriptor") firmware = Object.fromEntries(driverLine.fields).firmware ?? null;
    // Health lines aren't the timer speaking: "quiet" comes from the reader's watch.
    gaps.heard(driverLine.atMs);
    lastHeardAtMs = driverLine.atMs;
    if (driverLine.kind === "crossing") return gaps.came(driverLine.number);
    // Only a timer slot's setup, as the timer answers it, names its timer slot.
    return driverLine.kind === "device" && timerSlots.answered(driverLine.timerSlot);
  }

  return {
    line(driverLine) {
      if (take(driverLine)) onChange();
      relevel();
    },
    recall(lines) {
      lines.filter((line) => DRIVER_KINDS.has(line.kind)).forEach(take);
      connected = false;
      failure = null;
      listeningFromMs = clock.now();
      level = levelOf(lastHeardAtMs, listeningFromMs);
    },
    newRace() {
      gaps.newRace();
      timerSlots.newRace();
    },
    status: () => ({
      level,
      lastHeardAtMs,
      connected,
      failure,
      firmware,
      ...clockReadings.now(),
      missing: gaps.now().missing,
      ...timerSlots.now(),
    }),
    hearing: () => ({ level, lastHeardAtMs, listeningFromMs, ...gaps.now() }),
    stop: () => cancel?.(),
  };
}

module.exports = { createTimerHealth, QUIET_MS };
