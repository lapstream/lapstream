"use strict";

const { evaluate } = require("./formatEngine");
const { rankingOfRace } = require("./formatEngine/groupRanking");

// The finals of an event's format. A final is a group whose whole result becomes a block of the
// event's places (a tier of a Standings node) rather than seats in later races: the A to D
// Finals, a bracket's final. It decides the event when that tier is the first, and so is each tier
// it is carried on into on the way to the event result. In a group whose line-ups are ranked one after
// another each line-up is a final, and the first with pilots decides the event. Pure, like boards.js.

// Where a node's output lands in the event's places: `{ standings, tier }` at each Standings node
// on the way, carried out of a node group by its Group output, the event result last. Empty when
// no Standings node takes it.
function tiersOf(graph, node, out) {
  const takes = (refs) => (refs || []).some((ref) => ref.node === node && ref.out === out);
  for (const n of Object.values(graph.nodes)) {
    if (n.type === "standings") {
      const tier = (n.tiers || []).findIndex((t, i) => takes((n.ins || {})[`t${i}`]));
      if (tier >= 0) return [{ standings: n.id, tier }, ...tiersOf(graph, n.id, "out")];
    }
    if (n.type === "groupOutput") {
      const key = Object.keys(n.ins || {}).find((k) => takes(n.ins[k]));
      if (key) return tiersOf(graph, n.parent, key);
    }
  }
  return [];
}

// The tiers a group's whole ranking lands in on the way to the event result, or null when the
// group is no final. A bracket race sends single places there ("3rd in race 13"), not its ranking.
function finalTiers(graph, groupId) {
  const whole = (graph.nodes[groupId]?.outs || []).filter((o) => !o.from && o.to == null);
  const tiers = whole.map((o) => tiersOf(graph, groupId, o.key)).find((found) => found.length);
  return tiers || null;
}

// The final a finished race decided: `{ title, decidesEvent, pilots: [{ pilotId }] }`. `pilots`
// are the places it settles, in order: the event result's when it decides the event, which can
// place pilots it didn't race (a bracket's third, out in the losers' final), else its own result.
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
  const decidesEvent = !below && tiers.every((at) => at.tier === 0);
  const placed = decidesEvent ? ev.info[tiers[tiers.length - 1].standings].outs.out.items.filter((it) => it.p) : now.ranking;
  return { title: now.title, decidesEvent, pilots: placed.map((it) => ({ pilotId: String(it.p) })) };
}

module.exports = { finalDecided, finalTiers };
