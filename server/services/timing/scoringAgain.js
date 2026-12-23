"use strict";

const { resolveRaceRules } = require("../formatEngine/raceRules");
const { rulesOf, sameRules } = require("./scoringRules");

// Scoring flown races again with their groups' rules as they are now (docs/design/scoring-again.md):
// which groups a change to the format or the event changes the rules of, what scoring their races
// again would change, and doing it. Only for races race control ran, which have a race log.

const FIGURES = ["position", "laps", "totalTimeMs", "bestLapMs"];
const figuresOf = (entry) => (entry ? Object.fromEntries(FIGURES.map((name) => [name, entry[name] ?? null])) : null);
const sameFigures = (a, b) => FIGURES.every((name) => a?.[name] === b?.[name]);
const groupOf = (slotKey) => slotKey.split(":")[0];
// Lets anything waiting on the server run: a log takes a few milliseconds to read, an event has
// scores of them, and a race may be running.
const giveWay = () => new Promise((resolve) => setImmediate(resolve));

// Each pilot whose figures differ between two scorings of a race, in their new order: { pilotId,
// before, after }.
function pilotChanges(before, after) {
  const was = new Map(before.map((entry) => [entry.pilotId, entry]));
  return after
    .map((entry) => ({ pilotId: Number(entry.pilotId), before: figuresOf(was.get(entry.pilotId)), after: figuresOf(entry) }))
    .filter((pilot) => !sameFigures(pilot.before, pilot.after));
}

// Each pilot whose place in a group's ranking differs between two evaluations: { pilotId, from, to },
// in their new order.
function placeMoves(before, after) {
  const was = new Map(before.map((ranked, idx) => [ranked.p, idx + 1]));
  return after.map((ranked, idx) => ({ pilotId: Number(ranked.p), from: was.get(ranked.p) ?? null, to: idx + 1 })).filter(({ from, to }) => from !== to);
}

// The groups whose session's results are locked, whose races can't be scored again.
const lockedGroups = (raceStore, eventId) => new Set(raceStore.lockedFrames(eventId).flatMap((frame) => frame.nodes || []));

// `finished` reads the races back from their logs (finishedRaces.js).
function createScoringAgain({ raceStore, finished }) {
  // The rules each of the format's ranking groups' races are scored by, by group id. None for an
  // event with no format.
  function rulesByGroup(eventId) {
    const graph = raceStore.getFormat(eventId)?.graph;
    if (!graph) return {};
    const resolved = resolveRaceRules(graph, raceStore.getEvent(eventId));
    const groups = Object.values(graph.nodes).filter((n) => n.type === "rankingGroup");
    return Object.fromEntries(groups.map((n) => [n.id, rulesOf(resolved[n.id].rules, raceStore.resolveGroupFormat(eventId, n).raceDistance)]));
  }

  // The groups with flown races whose rules `write()` changed, and its answer: { answer, groups }.
  // None whose results are locked.
  function watching(eventId, write) {
    const before = rulesByGroup(eventId);
    const answer = write();
    const now = rulesByGroup(eventId);
    const flown = new Set(raceStore.listSlots(eventId).filter(({ heatId }) => raceStore.raceLogOf(heatId)).map(({ slotKey }) => groupOf(slotKey)));
    return { answer, groups: Object.keys(now).filter((id) => flown.has(id) && !lockedGroups(raceStore, eventId).has(id) && before[id] && !sameRules(before[id], now[id])) };
  }

  // The counting races `wanted({ heatId, group })` picks, but for those whose results are locked,
  // scored by other rules than their group's now: { heatId, slotKey, scoring } (scoringBy), in order.
  async function racesOnOtherRules(eventId, result, wanted) {
    const rules = rulesByGroup(eventId);
    const locked = lockedGroups(raceStore, eventId);
    const races = [];
    for (const { id: slotKey } of result.order.slots) {
      const heatId = result.state.runs[slotKey]?.heatId;
      if (heatId === undefined || locked.has(groupOf(slotKey)) || !wanted({ heatId, group: groupOf(slotKey) }) || !raceStore.raceLogOf(heatId)) continue;
      const scoring = finished.scoringBy(heatId, rules[groupOf(slotKey)]);
      if (!sameRules(scoring.scoredBy, rules[groupOf(slotKey)])) races.push({ heatId, slotKey, scoring });
      await giveWay();
    }
    return races;
  }

  // The event's format evaluated as if `races` (racesOnOtherRules) had been scored again.
  const tried = (eventId, races) => raceStore.tryOut(() => races.forEach((race) => race.scoring.tryOut()), () => raceStore.evaluateEventFormat(eventId));

  // Whether the race `heatId` would come out differently by its group's rules now: { group: { id,
  // title }, rules (it is scored by), now (its group's) }, or null where it wouldn't, or where it
  // doesn't count in a slot.
  async function raceDiffers(eventId, heatId) {
    const result = raceStore.evaluateEventFormat(eventId);
    if (!result) return null;
    const [race] = await racesOnOtherRules(eventId, result, (candidate) => candidate.heatId === heatId);
    if (!race) return null;
    const { slotKey, scoring } = race;
    const then = tried(eventId, [race]);
    if (!pilotChanges(result.state.runs[slotKey].entries, then.state.runs[slotKey].entries).length) return null;
    const id = groupOf(slotKey);
    return { group: { id, title: result.graph.nodes[id].title || id }, rules: scoring.scoredBy, now: rulesByGroup(eventId)[id] };
  }

  // What scoring `groups`' races again would change, for the race director to choose from:
  //   races:    those that would come out differently, { heatId, name, group, rules (it is scored
  //             by now), pilots (pilotChanges) }
  //   same:     how many more are on other rules but wouldn't change
  //   groups:   each with one of those races: { id, title, rules (now), moves (placeMoves) }, the
  //             moves with only `chosen` scored again (heat ids; all of them unless given). A group of
  //             one race has none: its places are the race's
  //   names:    every pilot in the above, by id
  async function preview(eventId, groups, chosen = null) {
    const result = raceStore.evaluateEventFormat(eventId);
    if (!result) return { races: [], same: 0, groups: [], names: {} };
    const others = await racesOnOtherRules(eventId, result, ({ group }) => groups.includes(group));
    const all = tried(eventId, others);
    const slotNames = new Map(result.order.slots.map((slot) => [slot.id, slot.name]));
    const races = others
      .map(({ heatId, slotKey, scoring }) => ({
        heatId,
        name: slotNames.get(slotKey),
        group: groupOf(slotKey),
        rules: scoring.scoredBy,
        pilots: pilotChanges(result.state.runs[slotKey].entries, all.state.runs[slotKey].entries),
      }))
      .filter((race) => race.pilots.length);
    const then = chosen ? tried(eventId, others.filter((race) => chosen.includes(race.heatId))) : all;
    const rules = rulesByGroup(eventId);
    const flown = (id) => Object.keys(result.state.runs).filter((slotKey) => groupOf(slotKey) === id).length;
    const changing = [...new Set(races.map((race) => race.group))].map((id) => ({
      id,
      title: result.graph.nodes[id].title || id,
      rules: rules[id],
      moves: flown(id) > 1 ? placeMoves(result.ev.info[id].ranking, then.ev.info[id].ranking) : [],
    }));
    const pilotIds = new Set([...races.flatMap((race) => race.pilots), ...changing.flatMap((group) => group.moves)].map((pilot) => pilot.pilotId));
    const nameOf = (id) => {
      const pilot = raceStore.getPilot(id);
      return pilot?.nickname || pilot?.name || `Pilot ${id}`;
    };
    return { races, same: others.length - races.length, groups: changing, names: Object.fromEntries([...pilotIds].map((id) => [id, nameOf(id)])) };
  }

  // Scores the races `heatIds` again with their groups' rules now, as a change by `by` to each. One
  // already on them, or no longer counting in a slot, is left alone. Answers how many were.
  async function score(eventId, heatIds, by) {
    const result = raceStore.evaluateEventFormat(eventId);
    if (!result) return { scored: 0 };
    const races = await racesOnOtherRules(eventId, result, ({ heatId }) => heatIds.includes(heatId));
    races.forEach((race) => race.scoring.keep(by));
    return { scored: races.length };
  }

  return { watching, preview, raceDiffers, score };
}

module.exports = { createScoringAgain };
