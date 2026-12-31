"use strict";

const { evaluate } = require("./formatEngine");
const { rankingOfRace } = require("./formatEngine/groupRanking");
const { resultName } = require("./formatEngine/results");

// The finals of an event's format. A final is a group whose whole result becomes a block of the
// event's places (a tier of a Standings node) rather than seats in later races: the A to D
// Finals, a bracket's final. It decides one of the event's results when that tier is the first, and so is each tier
// it is carried on into on the way there. In a group whose line-ups are ranked one after
// another each line-up is a final, and the first with pilots decides the result. Pure, like boards.js.

const isResult = (graph, id) => (graph.results || []).includes(id);

// The ways a node's output lands in the event's places, each a list of `{ standings, tier }`: every Standings node on
// it, carried out of a node group by its Group output, as far as a result or the last there is. Empty when no Standings node takes it.
function tierPaths(graph, node, out) {
  const takes = (refs) => (refs || []).some((ref) => ref.node === node && ref.out === out);
  return Object.values(graph.nodes).flatMap((n) => {
    if (n.type === "standings") {
      const tier = (n.tiers || []).findIndex((t, i) => takes((n.ins || {})[`t${i}`]));
      if (tier < 0) return [];
      const onward = isResult(graph, n.id) ? [] : tierPaths(graph, n.id, "out");
      return (onward.length ? onward : [[]]).map((path) => [{ standings: n.id, tier }, ...path]);
    }
    const key = n.type === "groupOutput" && Object.keys(n.ins || {}).find((k) => takes(n.ins[k]));
    return key ? tierPaths(graph, n.parent, key) : [];
  });
}

const endsAtResult = (graph, path) => isResult(graph, path.at(-1).standings);

// The tiers a group's whole ranking lands in on the way to a result, or null when the
// group is no final. A bracket race sends single places there ("3rd in race 13"), not its ranking.
function finalTiers(graph, groupId) {
  const whole = (graph.nodes[groupId]?.outs || []).filter((o) => !o.from && o.to == null);
  const paths = whole.flatMap((o) => tierPaths(graph, groupId, o.key));
  return paths.find((path) => endsAtResult(graph, path)) || paths[0] || null;
}

// The final a finished race decided: `{ title, decidesResult, result, pilots: [{ pilotId }] }`. `pilots`
// are the places it settles, in order: a whole result's when it decides one, which can
// place pilots it didn't race (a bracket's third, out in the losers' final), else its own ranking. `result` is what that
// result is called where the event has several.
// Null when the race fills no slot, its group is no final, or the final was already decided or
// still isn't. `inputs` are the store's board inputs, with the race as the movement heat.
function finalDecided(inputs) {
  if (!inputs || !inputs.movementSlot) return null;
  const { graph, state, movementSlot } = inputs;
  const [groupId, , li] = movementSlot.split(":");
  const tiers = finalTiers(graph, groupId);
  if (!tiers) return null;
  const ev = evaluate(graph, state);
  const now = rankingOfRace(graph, ev, groupId, Number(li));
  if (now.status !== "final") return null;
  const settled = { ...state.runs };
  delete settled[movementSlot];
  if (rankingOfRace(graph, evaluate(graph, { ...state, runs: settled }), groupId, Number(li)).status === "final") return null;
  const below = graph.nodes[groupId].rankByLineup && ev.info[groupId].lus.some((l) => l.li < Number(li) && !l.empty);
  const decidesResult = !below && endsAtResult(graph, tiers) && tiers.every((at) => at.tier === 0);
  const { standings } = tiers.at(-1);
  const placed = decidesResult ? ev.info[standings].outs.out.items.filter((it) => it.p) : now.ranking;
  return { title: now.title, decidesResult, result: decidesResult ? resultName(graph, standings) : null, pilots: placed.map((it) => ({ pilotId: String(it.p) })) };
}

module.exports = { finalDecided, finalTiers };
