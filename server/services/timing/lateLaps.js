"use strict";

const { QUIET_MS } = require("./timerHealth");

// Laps a race that has ended may still be owed by its timer (docs/design/race-control.md,
// "Commands"): when Finalise can be pressed, and whether laps may be missing by then.

// A LapRF reports a passing up to 2.5 s after it happened (race-log.md), so a race can be
// finalised no sooner than this after it ended: the laps handed over include the late ones.
const LATE_MS = 3000;

// Whether the timer wasn't timing for any of the race: what crossed it then was never recorded, so
// it can't be asked for. `timer` is the health watch's `hearing()`, as below.
function stoppedTimingDuring({ toneAtMs, ended }, { notTiming }) {
  return toneAtMs !== null && notTiming.some(({ fromMs, untilMs }) => untilMs >= toneAtMs && (ended === null || fromMs < ended.atMs));
}

// For a race with its tone at `toneAtMs`, over as `ended` ({ atMs }): `finaliseFromMs`, when it can
// be finalised (null while it can't be at all), and `lapsMayBeMissing`, whether its result may lack
// laps that were flown. A timer gone silent, or that owes passings, is waited for only as long as
// it takes to turn red, so one that never comes back can't stop the event; from when race control
// came back, if it was race control that went. A timer that goes silent once the late passings are
// in owes nothing.
function lateLapsOf({ toneAtMs, ended }, timer) {
  if (ended === null || toneAtMs === null) return { finaliseFromMs: null, lapsMayBeMissing: false };
  const { level, lastHeardAtMs, listeningFromMs, silence, missing, missedAtMs } = timer;
  const lateUntilMs = ended.atMs + LATE_MS;
  const silent = level !== "live" && (lastHeardAtMs === null || lastHeardAtMs < lateUntilMs);
  // Passings missed before the tone are an earlier attempt's.
  const owed = missing > 0 && missedAtMs >= toneAtMs;
  const waits = [lateUntilMs];
  if (silence && silence.fromMs < lateUntilMs) waits.push(silence.untilMs + LATE_MS);
  if (silent) waits.push(Math.max(lastHeardAtMs, listeningFromMs) + QUIET_MS);
  if (owed) waits.push(missedAtMs + QUIET_MS);
  return { finaliseFromMs: Math.max(...waits), lapsMayBeMissing: silent || owed || stoppedTimingDuring({ toneAtMs, ended }, timer) };
}

module.exports = { lateLapsOf, stoppedTimingDuring, LATE_MS };
