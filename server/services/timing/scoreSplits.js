"use strict";

const { pilotOn } = require("./seating");
const { decisionsOf } = require("./raceChanges");

// Which of the split timers' crossings count (docs/design/split-timing.md): at each split, one for each lap
// a pilot flew. The laps are the start/finish line's (scoreRace.js) and nothing here changes them. Like
// that, it has no side effects, so scoring a race again is the same call.

// A pilot's laps from their passes of the line: { lap, fromMs, endMs }, the last with no end while they fly it.
function lapsFlown({ passes, finishedAtMs }) {
  const laps = passes.map(({ atMs }, idx) => ({ lap: idx + 1, fromMs: atMs, endMs: passes[idx + 1]?.atMs ?? Infinity }));
  return finishedAtMs === null ? laps : laps.slice(0, -1);
}

// Why a crossing can't count whatever lap it is in, or null when it can.
function ruledOut(item, { toneAtMs, endsAtMs, stopped }) {
  if (item.atMs < toneAtMs) return "before-start";
  if (item.atMs >= (endsAtMs ?? Infinity)) return "after-end";
  return stopped.includes(item.crossingId) ? "stopped" : null;
}

// One pilot's crossings of one split, the timer's and those timed by hand, in time order. One the race
// director set (made count, or timed by hand) is `set`.
function itemsOf({ seats, crossings }, { counted, handLaps }, pilotId) {
  const timed = crossings
    .filter(({ timerSlot, crossedAtMs }) => Number.isFinite(crossedAtMs) && pilotOn(seats, timerSlot) === pilotId)
    .map(({ id, crossedAtMs }) => ({ atMs: crossedAtMs, crossingId: id, how: "timer", set: counted.includes(id) }));
  const byHand = handLaps.filter((lap) => lap.pilotId === pilotId).map(({ id, atMs, how }) => ({ atMs, handLapId: id, how, set: true }));
  return [...timed, ...byHand].sort((a, b) => a.atMs - b.atMs);
}

// One pilot's passes of one split and the status of each of its crossings. In each lap it is the first
// the race director set, or else the first of all, after the split before (`before`, by lap, when the lap passed that:
// null if it was missed). A pass has the moment its sector began (`sectorFromMs`), null if that was missed.
function passesOf(items, laps, before, context) {
  const could = items.filter((item) => ruledOut(item, context) === null);
  const inLap = ({ fromMs, endMs }) => could.filter(({ atMs }) => atMs > fromMs && atMs < endMs);
  const passes = laps.flatMap((lap) => {
    const { fromMs, sectorFromMs } = before.get(lap.lap);
    const inOrder = inLap({ fromMs, endMs: lap.endMs });
    const { set: _, ...pass } = inOrder.find((item) => item.set) ?? inOrder[0] ?? {};
    return pass.atMs === undefined ? [] : [{ lap: lap.lap, sectorFromMs, ...pass }];
  });
  const statusOf = (item) => {
    const why = ruledOut(item, context);
    if (why) return why;
    const lap = laps.find(({ fromMs, endMs }) => item.atMs > fromMs && item.atMs < endMs);
    if (!lap) return "no-lap";
    const pass = passes.find((candidate) => candidate.lap === lap.lap);
    if (!pass) return "out-of-order";
    return pass.crossingId === item.crossingId ? "counted" : "another-counts";
  };
  const statuses = items.filter((item) => item.crossingId !== undefined).map((item) => ({ id: item.crossingId, status: statusOf(item) }));
  return { passes, statuses };
}

// `splits`, as race control's status has them, each with its `score`: every pilot's passes of it, one a lap
// ({ lap, atMs, sectorFromMs, how, crossingId or handLapId }), and every crossing's status. `score` is the
// line's (scoreRace.js) and `changes` the race director's. A split's is null before the tone.
function scoreSplits(splits, { score, toneAtMs, changes }) {
  if (score === null) return splits.map((split) => ({ ...split, score: null }));
  const lapsOf = new Map(score.pilots.map((pilot) => [pilot.pilotId, lapsFlown(pilot)]));
  // When each pilot's laps passed the split before, or the line, by pilot and lap.
  const before = new Map([...lapsOf].map(([pilotId, laps]) => [pilotId, new Map(laps.map(({ lap, fromMs }) => [lap, { fromMs, sectorFromMs: fromMs }]))]));
  return splits.map((split) => {
    const decisions = decisionsOf(changes, split.split);
    const context = { toneAtMs, endsAtMs: score.endsAtMs, stopped: decisions.stopped };
    const statusById = new Map();
    const pilots = split.seats.map(({ pilotId }) => {
      const { passes, statuses } = passesOf(itemsOf(split, decisions, pilotId), lapsOf.get(pilotId) ?? [], before.get(pilotId) ?? new Map(), context);
      statuses.forEach(({ id, status }) => statusById.set(id, { id, pilotId, status }));
      return { pilotId, passes };
    });
    for (const [pilotId, laps] of before) {
      const passes = pilots.find((pilot) => pilot.pilotId === pilotId)?.passes ?? [];
      for (const [lap, { fromMs }] of laps) {
        const atMs = passes.find((pass) => pass.lap === lap)?.atMs;
        laps.set(lap, { fromMs: atMs ?? fromMs, sectorFromMs: atMs ?? null });
      }
    }
    const statusOf = ({ id, crossedAtMs }) => statusById.get(id) ?? { id, pilotId: null, status: Number.isFinite(crossedAtMs) ? "no-pilot" : "unplaced" };
    return { ...split, score: { pilots, crossings: split.crossings.map(statusOf) } };
  });
}

module.exports = { scoreSplits };
