"use strict";

const { QUIET_MS } = require("./timerHealth");
const { crossingsAtSplits, splitsInLap } = require("./lapSectors");

// What a race's split timers missed of it (docs/design/split-timing.md, decision 6), worked out alike live
// and from its log: when one was silent, which is a check on the race, and the splits missed while it was
// working, which are only a note on the pilot, as a crash or a missed gate leaves the same gap.

// How much of a silence has to fall inside the race to be worth a word.
const WORTH_SAYING_MS = 1000;

// When a split timer gave nothing, from its `split` lines in the race's log as they come (`line(line)`):
// `at(atMs)` is each silence by then, as { fromMs, untilMs, stopped }, `stopped` for one stopped by itself
// and `untilMs` null while it goes on. `state()` is the timer's now: working, quiet or stopped. From those
// lines alone, as a finished race is read without its signal, which is most of what a timer says.
function createSilences() {
  const past = [];
  let state = "working";
  let sinceMs = null;
  const going = (untilMs) => (state === "working" ? [] : [{ fromMs: sinceMs, untilMs, stopped: state === "stopped" }]);
  return {
    line(line) {
      if (line.kind !== "split") return;
      past.push(...going(line.fromMs));
      state = line.state;
      sinceMs = line.fromMs;
    },
    // A timer just started is quiet until its first word, which is only a silence if that is long in coming.
    at: (atMs) => [...past, ...going(null)].filter(({ fromMs, untilMs, stopped }) => stopped || (untilMs ?? atMs) - fromMs >= QUIET_MS),
    state: () => state,
  };
}

// The parts of `silences` inside the race of `status`, from its tone to its end, if it has ended.
function duringRace(silences, { toneAtMs, ended }) {
  const endMs = ended?.atMs ?? Infinity;
  return silences
    .map((silence) => ({ ...silence, fromMs: Math.max(silence.fromMs, toneAtMs), untilMs: Math.min(silence.untilMs ?? Infinity, endMs) }))
    .filter(({ fromMs, untilMs }) => untilMs - fromMs >= WORTH_SAYING_MS)
    .map((silence) => ({ ...silence, untilMs: silence.untilMs === Infinity ? null : silence.untilMs }));
}

// When each split timer of a race (`status`, race control's) was quiet during it, those that were:
// [{ split, quiet: [{ fromMs, untilMs }] }]. One stopped by itself isn't quiet, as somebody chose it.
function quietSplits(status) {
  if (status.toneAtMs === null) return [];
  return (status.splits ?? [])
    .map(({ split, silences }) => ({
      split,
      quiet: duringRace(silences, status)
        .filter(({ stopped }) => !stopped)
        .map(({ fromMs, untilMs }) => ({ fromMs, untilMs })),
    }))
    .filter(({ quiet }) => quiet.length);
}

// Each pilot's gaps at each split, [{ pilotId, split, laps }]: the laps they flew with no time there
// though its timer was working, or `laps` null for a pilot with no timer slot on it, who gets none.
function splitGapsOf(status, race) {
  const splits = status.splits ?? [];
  const passesOf = new Map((status.score?.pilots ?? []).map(({ pilotId, passes }) => [pilotId, passes]));
  return race.lineup.flatMap(({ pilotId }) => {
    const passes = passesOf.get(pilotId) ?? [];
    const crossings = status.toneAtMs === null ? [] : crossingsAtSplits(splits, pilotId, status.toneAtMs);
    const laps = passes.slice(1).map((pass, idx) => ({ lap: idx + 1, fromMs: passes[idx].atMs, endMs: pass.atMs }));
    return splits.flatMap(({ split, seats, silences }, idx) => {
      if (!seats.some((seat) => seat.pilotId === pilotId)) return [{ pilotId, split, laps: null }];
      const working = ({ fromMs, endMs }) => !silences.some((silence) => silence.fromMs < endMs && (silence.untilMs ?? Infinity) > fromMs);
      const missed = laps.filter((lap) => working(lap) && splitsInLap({ ...lap, splitTimes: crossings })[idx] === null).map(({ lap }) => lap);
      return missed.length ? [{ pilotId, split, laps: missed }] : [];
    });
  });
}

module.exports = { createSilences, quietSplits, splitGapsOf };
