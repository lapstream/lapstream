"use strict";

const { finesOf } = require("./raceChanges");
const { seatsOfRace } = require("./seating");

// What in a race needs the race director's look (docs/design/race-control.md, "The checks"), from
// From the race timeline's design: before the start, a pilot not seen on their channel;
// once racing, a lap far shorter or longer than the race's usual lap, which a false or a missed
// crossing makes; once over, a pilot who didn't finish a race that has a finish. A lap runs from
// the crossing before it, the holeshot apart, as the race director's screens show it. The race director can mark a check as fine (a `fine` change), which keeps it listed but
// no longer waiting.

// A lap under half the usual lap has probably been split by a false crossing, such as another
// channel's bleed; one over 1.6 times it has probably lost a crossing (the mock-up's figures).
const SHORT_SHARE = 0.5;
const LONG_SHARE = 1.6;
// The usual lap is the median of every lap in the race, once there are this many to go on.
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

// The laps far from the race's usual lap, once it has enough laps to say what usual is.
function lapChecks(pilots) {
  const laps = lapsOf(pilots);
  if (laps.length < USUAL_FROM) return [];
  const usualMs = median(laps.map((lap) => lap.lapMs));
  return laps.flatMap(({ pilotId, lap, lapMs, atMs, key }) => {
    if (lapMs < SHORT_SHARE * usualMs) return [{ key: `short-lap:${pilotId}:${key}`, level: "bad", kind: "short-lap", pilotId, lap, lapMs, usualMs, atMs }];
    if (lapMs > LONG_SHARE * usualMs) return [{ key: `long-lap:${pilotId}:${key}`, level: "warn", kind: "long-lap", pilotId, lap, lapMs, usualMs, atMs }];
    return [];
  });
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

// The checks on a race (`status`, race control's, live or read back from its log, and `race`, as
// staged): each { key, level (bad or warn), kind, pilotId, ... } with `fine` ({ by, atMs }) once
// the race director has marked it so; worst first, then in time order. `seen`, before the tone,
// says by timer slot whether each pilot is seen on their channel (true, false, or null when that
// can't be told).
function checksOf({ status, race, seen = null }) {
  const found = [];
  if (status.state === "staged" || status.state === "armed") {
    for (const { pilotId, timerSlot } of seatsOfRace(race, status.changes ?? [], Infinity)) {
      if (seen?.get(timerSlot) === false) found.push({ key: `not-seen:${pilotId}`, level: "warn", kind: "not-seen", pilotId, timerSlot, atMs: null });
    }
  }
  if (status.score) found.push(...lapChecks(status.score.pilots));
  if (status.score && status.state === "ended") found.push(...finishChecks(status.score.pilots, race.rules));
  const fines = finesOf(status.changes ?? []);
  return found
    .map((check) => (fines.has(check.key) ? { ...check, fine: fines.get(check.key) } : check))
    .sort((a, b) => LEVELS[a.level] - LEVELS[b.level] || (a.atMs ?? Infinity) - (b.atMs ?? Infinity));
}

module.exports = { checksOf };
