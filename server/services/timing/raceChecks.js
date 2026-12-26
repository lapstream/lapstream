"use strict";

const { lapTimesPutBack, leftOutLaps } = require("./leftOutLaps");
const { finesOf } = require("./raceChanges");
const { seatsOfRace } = require("./seating");
const { quietSplits } = require("./splitGaps");

// What in a race needs the race director's look (docs/design/race-control.md, "The checks"):
// until it is over, a pilot whose timer slot has no receiver answering, whose laps are being lost;
// before the start, a pilot not seen on their channel; once racing, a lap far shorter or longer than
// the race's usual lap, which a false or a missed crossing makes, and a pass the minimum lap
// left out that looks like a lap, and a split timer that went quiet, whose sectors may have gaps; once
// over, a pilot who didn't finish a race that has a finish. A
// lap runs from the crossing before it, the holeshot apart, as the race director's screens show it.
// The race director can mark a check as fine (a `fine` change), which keeps it listed but no longer
// waiting.

// A lap under half the usual lap has probably been split by a false crossing, such as another
// channel's bleed; one over 1.6 times it has probably lost a crossing (the mock-up's figures).
const SHORT_SHARE = 0.5;
const LONG_SHARE = 1.6;
// The usual lap is the median of every lap in the race, those the minimum lap left out among them,
// once there are this many to go on.
const USUAL_FROM = 4;
const LEVELS = { bad: 0, warn: 1 };

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// A pass's own name in a check's key: its crossing, or its lap timed by hand. A key names the
// lap's end, so moving that end makes a new check, which a mark of fine doesn't cover.
const passKey = (pass) => (pass.crossingId !== undefined ? `c${pass.crossingId}` : `h${pass.handLapId}`);

// Each pilot's laps, crossing to crossing: { pilotId, lap, lapMs, atMs, key }.
function lapsOf(pilots) {
  return pilots.flatMap(({ pilotId, passes }) =>
    passes.slice(1).map((pass, idx) => ({ pilotId, lap: idx + 1, lapMs: pass.atMs - passes[idx].atMs, atMs: pass.atMs, key: passKey(pass) }))
  );
}

// The laps far from the race's usual lap, once it has enough laps to say what usual is, and the
// passes left out that look like laps. A long lap one of those is in isn't listed as well: it is
// long for want of that pass.
function lapChecks(status, { minLapMs }) {
  const lapTimes = lapTimesPutBack(status, minLapMs);
  if (lapTimes.length < USUAL_FROM) return [];
  const usualMs = median(lapTimes);
  const leftOut = leftOutLaps(status, minLapMs, SHORT_SHARE * usualMs);
  const missesOne = ({ pilotId, lapMs, atMs }) => leftOut.some((pass) => pass.pilotId === pilotId && pass.atMs < atMs && pass.atMs > atMs - lapMs);
  const farOff = lapsOf(status.score.pilots).flatMap((found) => {
    const { pilotId, lap, lapMs, atMs, key } = found;
    if (lapMs < SHORT_SHARE * usualMs) return [{ key: `short-lap:${pilotId}:${key}`, level: "bad", kind: "short-lap", pilotId, lap, lapMs, usualMs, atMs }];
    if (lapMs > LONG_SHARE * usualMs && !missesOne(found)) return [{ key: `long-lap:${pilotId}:${key}`, level: "warn", kind: "long-lap", pilotId, lap, lapMs, usualMs, atMs }];
    return [];
  });
  return [...farOff, ...leftOut.map((pass) => ({ key: `left-out-lap:${pass.pilotId}:${passKey(pass)}`, level: "bad", kind: "left-out-lap", ...pass, minLapMs }))];
}

// The pilots who didn't fly a race's laps, with their last counted pass, if any. Only a race to a
// number of laps has them: with a time limit alone, a pilot still on a lap when the window closes
// keeps the laps they flew, and isn't short of anything (docs/design/race-situations.md, "The
// clock runs out mid-lap").
function finishChecks(pilots, { laps }) {
  if (laps === null) return [];
  return pilots
    .filter((pilot) => pilot.finishedAtMs === null)
    .map((pilot) => ({ key: `no-finish:${pilot.pilotId}`, level: "warn", kind: "no-finish", pilotId: pilot.pilotId, atMs: pilot.passes.at(-1)?.atMs ?? null }));
}

// The split timers quiet during the race, one check each however often. Its key has how many times, so
// going quiet again after being marked fine is a new check.
const splitChecks = (status) =>
  quietSplits(status).map(({ split, quiet }) => ({ key: `split-quiet:${split}:${quiet.length}`, level: "warn", kind: "split-quiet", split, quiet, atMs: quiet[0].fromMs }));

// The checks on the timer slots the race's pilots are on, from what `checksOf` is given of them.
function timerSlotChecks({ status, race, seen, quietTimerSlots }) {
  if (status.state === "ended" || !(seen || quietTimerSlots.length)) return [];
  const before = status.state === "staged" || status.state === "armed";
  return seatsOfRace(race, status.seats).flatMap(({ pilotId, timerSlot }) => {
    // One not answering has no signal to be seen by either.
    if (quietTimerSlots.includes(timerSlot)) return [{ key: `not-answering:${pilotId}`, level: "bad", kind: "not-answering", pilotId, timerSlot, atMs: null }];
    if (before && seen?.get(timerSlot) === false) return [{ key: `not-seen:${pilotId}`, level: "warn", kind: "not-seen", pilotId, timerSlot, atMs: null }];
    return [];
  });
}

// The checks on a race (`status`, race control's, live or read back from its log, and `race`, as
// staged): each { key, level (bad or warn), kind, pilotId (or `split`, for a split timer's), ... } with `fine` ({ by, atMs }) once
// the race director has marked it so; worst first, then in time order. `seen`, before the tone,
// says by timer slot whether each pilot is seen on their channel (true, false, or null when that
// can't be told), and `quietTimerSlots`, on a live race, is the timer's health's (timerHealth.js).
function checksOf({ status, race, seen = null, quietTimerSlots = [] }) {
  const found = [...timerSlotChecks({ status, race, seen, quietTimerSlots }), ...splitChecks(status)];
  if (status.score) found.push(...lapChecks(status, race.rules));
  if (status.score && status.state === "ended") found.push(...finishChecks(status.score.pilots, race.rules));
  const fines = finesOf(status.changes ?? []);
  return found
    .map((check) => (fines.has(check.key) ? { ...check, fine: fines.get(check.key) } : check))
    .sort((a, b) => LEVELS[a.level] - LEVELS[b.level] || (a.atMs ?? Infinity) - (b.atMs ?? Infinity));
}

module.exports = { checksOf };
