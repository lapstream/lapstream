"use strict";

// What has been changed by hand in the line-ups of a format's draws. It belongs to the event and not to its format
// (docs/ideas/entrants.md), so the engine reads it from `state.handChanges`, by draw. Each has:
// - `pins`, the key of the line-up each pilot was put in, by pilot id, and `withdrawn`, the ids of those taken out;
// - `sinceDealt` and `undealt`, what keeps a draw under way from being dealt again (lateEntries.js).
// Pilot ids are strings here, as they are throughout the engine.
const NONE = { pins: {}, withdrawn: [], sinceDealt: {}, undealt: [] };

const handChangesOf = (handChanges, drawId) => (Object.prototype.hasOwnProperty.call(handChanges ?? {}, drawId) ? handChanges[drawId] : NONE);

// The changes to one draw, to be added to: `handChanges` is given an empty set for a draw that has none.
function changesToEdit(handChanges, drawId) {
  handChanges[drawId] = { ...NONE, ...JSON.parse(JSON.stringify(handChangesOf(handChanges, drawId))) };
  return handChanges[drawId];
}

const countOf = ({ pins, withdrawn }) => Object.keys(pins).length + withdrawn.length;

// `handChanges` without those to draws and line-ups the graph doesn't have, and how many pilots' changes that lost.
function withoutLostLineups(handChanges, graph) {
  const kept = {};
  let lost = 0;
  Object.entries(handChanges).forEach(([drawId, changes]) => {
    const draw = Object.prototype.hasOwnProperty.call(graph.nodes, drawId) && graph.nodes[drawId].type === "draw" ? graph.nodes[drawId] : null;
    if (draw) {
      const has = (key) => draw.lineups.some((lu) => lu.key === key);
      kept[drawId] = {
        pins: Object.fromEntries(Object.entries(changes.pins).filter(([, key]) => has(key))),
        withdrawn: changes.withdrawn,
        sinceDealt: Object.fromEntries(Object.entries(changes.sinceDealt).map(([p, since]) => [p, typeof since.seat === "string" && !has(since.seat) ? { ...since, seat: null } : since])),
        undealt: changes.undealt.filter(has),
      };
    }
    lost += countOf(changes) - (draw ? countOf(kept[drawId]) : 0);
  });
  return { kept, lost };
}

module.exports = { changesToEdit, handChangesOf, withoutLostLineups };
