"use strict";

const { evaluate } = require("./evaluate");
const { runningOrder, frameGroups } = require("./schedule");
const { turnsOf } = require("./turns");
const { mulberry32, hashString } = require("./deal");
const { averageOfFastest } = require("../raceRanking");

// The most races one dry run plays, so a format whose running order never ends can't hang
// the server.
const MAX_RACES = 1000;

// A pilot's made-up pace: a lap of 30 to 38 seconds, the same in every race of one dry run so
// faster pilots tend to stay faster and the finals come out tiered.
const paceOf = (seed, pilotId) => 30000 + Math.floor(mulberry32(hashString(`${seed}:pace:${pilotId}`))() * 8000);
const last = (ms) => (ms == null ? Number.MAX_SAFE_INTEGER : ms);

// A made-up race's lap times around `lap`, fastest first, for a group that pools them.
function simulateLapTimes(rng, lap, laps) {
  return Array.from({ length: laps }, () => lap + Math.round((rng() - 0.5) * 1600)).sort((a, b) => a - b);
}

// Made-up results for one race, in the shape the race record's scored entries have: laps,
// times and a finishing position for each pilot, by the group's scoring. About one pilot in
// sixteen crashes out short of the distance or the scoring window.
function simulateRace(slotId, pilotIds, format, seed) {
  const raceResult = format.rankingMode === "race_result";
  const fastest = format.rankingMode === "fastest_laps";
  const entries = pilotIds.map((pilotId) => {
    const rng = mulberry32(hashString(`${seed}:${slotId}:${pilotId}`));
    const lap = paceOf(seed, pilotId) + Math.round((rng() - 0.5) * 1600);
    const crashed = rng() < 0.06;
    const target = raceResult ? format.raceDistance || 3 : format.scoringLaps || 3;
    const laps = crashed ? Math.floor(rng() * target) : raceResult ? target : target + Math.floor(rng() * 3);
    const entry = {
      pilotId,
      laps,
      totalTimeMs: laps ? laps * lap + Math.round(rng() * 2000) : null,
      bestConsecMs: raceResult || crashed ? null : target * lap - Math.round(rng() * 900),
      bestLapMs: laps ? lap - Math.round(rng() * 500) : null,
      didNotStart: false,
    };
    // Drawn after the rest, so the other modes' made-up results stay as they were.
    if (fastest) {
      entry.fastestLapsMs = simulateLapTimes(rng, lap, laps);
      entry.fastestAvgMs = averageOfFastest(entry.fastestLapsMs, target);
      entry.bestLapMs = entry.fastestLapsMs[0] ?? null;
    }
    return entry;
  });
  const metric = (e) => last(fastest ? e.fastestAvgMs : e.bestConsecMs);
  entries.sort((a, b) =>
    raceResult ? b.laps - a.laps || last(a.totalTimeMs) - last(b.totalTimeMs) : metric(a) - metric(b) || b.laps - a.laps
  );
  return entries.map((e, i) => ({ ...e, position: i + 1 }));
}

// Open rounds go on until someone stops them, so the dry run stops each open session that
// hasn't been stopped once it has run `rounds` rounds, or the round it has already reached.
function stopOpenSessions(graph, state, rounds) {
  const stops = { ...(state.stops || {}) };
  (graph.frames || [])
    .filter((f) => f.sessionId != null && !stops[f.id])
    .forEach((f) => {
      const groups = frameGroups(graph, f);
      if (!groups.length || !groups.every((g) => g.repeats === "open")) return;
      let reached = 0;
      Object.keys(state.runs || {}).forEach((key) => {
        const [groupId, round] = key.split(":");
        if (groups.some((g) => g.id === groupId)) reached = Math.max(reached, Number(round));
      });
      stops[f.id] = { round: Math.max(rounds, reached), mode: "round" };
    });
  return stops;
}

// Whether two slots are played as one round: they have a round name in one session, or are one round of sessions that swap
// race by race.
function inOneRound(graph, a, b) {
  if (turnsOf(graph, a.frame)?.by === "race") return a.set === b.set && a.turn === b.turn;
  return a.frame === b.frame && a.roundName === b.roundName;
}

// Plays a format forward from `state` with made-up results, without touching anything: the
// first `races` races of the running order, then on to the end of the round the next race
// is in (`then: "round"`) or until the order runs out (`then: "end"`). A round is the
// session's races with the next race's round name, so a bracket's stages are a round each,
// not its whole session; sessions that swap race by race fly theirs together. Each race locks its line-up, as a real one does. `formats` are the
// groups' scoring rules with the event's defaults filled in. Answers the state reached, each
// race's results by slot, how many races it played, the last of them, the round the next race
// is in, and whether the running order ran out.
function dryRun(graph, state, { formats = {}, races = 0, then = null, rounds = 3, seed = 1 } = {}) {
  const sim = {
    ...state,
    runs: { ...(state.runs || {}) },
    locks: JSON.parse(JSON.stringify(state.locks || {})),
    stops: stopOpenSessions(graph, state, rounds),
  };
  let seq = Math.max(0, ...Object.values(sim.runs).map((r) => r.seq || 0));
  const results = {};
  let played = 0;
  let lastRace = null;
  let round = null;
  let ev = evaluate(graph, sim);
  let order = runningOrder(graph, ev, sim);
  while (order.next && played < MAX_RACES) {
    const slot = order.next;
    if (played >= races) {
      if (then === "round") round = round || slot;
      if (then !== "end" && !(round && inOneRound(graph, round, slot))) break;
    }
    const seats = ev.info[slot.group].lus[slot.li].seats.map((s) => Number(s.p));
    results[slot.id] = simulateRace(slot.id, seats, formats[slot.group] || {}, seed);
    seq += 1;
    sim.runs[slot.id] = { heatId: null, seq, entries: results[slot.id] };
    // As a real finish does (markLineupRaced): a line-up's first race locks it, and a lock
    // already there keeps its pilots.
    const locks = sim.locks[slot.group] || {};
    if (!locks[slot.li]) sim.locks[slot.group] = { ...locks, [slot.li]: seats };
    if (sim.pinned === slot.id) sim.pinned = null;
    played += 1;
    lastRace = slot.id;
    ev = evaluate(graph, sim);
    order = runningOrder(graph, ev, sim);
  }
  const nextRound = order.next ? order.next.roundName : null;
  return { state: sim, results, races: played, lastRace, nextRound, done: !order.next };
}

module.exports = { dryRun, MAX_RACES };
