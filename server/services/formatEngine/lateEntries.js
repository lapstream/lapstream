"use strict";

const { consumerLineups, evaluate } = require("./evaluate");
const { lineupsStay } = require("./fitLineups");
const { upstreamFirst } = require("./stillToCome");

// Pilots who arrive at a draw once it is under way, one of its line-ups being locked or having flown. Dealing them in
// would move the others, so the rule passes over them and they wait in "Not in a line-up" to be put in one by hand, which
// may be one that has raced. The draw keeps them as `late`: by pilot id, when they were put in a line-up, or null.

// Whether a draw's pilots can be placed by hand. A bracket's can't, so nobody would ever get out of `late`.
const placedByHand = (draw) => draw.seeding !== "bracket" && draw.seeding !== "seeds";

const arriving = (ev, draw) => ev.out(draw.ins?.in?.[0]).items.map((it) => it.p).filter(Boolean);

// The format with the pilots new to each draw under way marked late there, `before` being the evaluated format they are new
// to and `state` what they have come into. A pilot no longer entered takes their place with them.
function withLateEntries(graph, before, state) {
  const marked = JSON.parse(JSON.stringify(graph));
  const isEntered = new Set(state.entered.pilotIds.map(String));
  upstreamFirst(marked.nodes)
    .filter((n) => n.type === "draw" && placedByHand(n) && before.graph.nodes[n.id])
    .forEach((draw) => {
      Object.keys(draw.late || {})
        .filter((p) => !isEntered.has(p))
        .forEach((p) => {
          delete draw.late[p];
          delete draw.pins?.[p];
        });
      if (!lineupsStay(before.graph, before.ev, draw.id)) {
        delete draw.late;
        return;
      }
      const were = new Set(arriving(before.ev, before.graph.nodes[draw.id]));
      const late = arriving(evaluate(marked, state), draw).filter((p) => !were.has(p));
      if (late.length) draw.late = { ...Object.fromEntries(late.map((p) => [p, null])), ...draw.late };
    });
  return marked;
}

// The late pilots of the draws that fill a group's line-up, by id, each with when they were put in one.
function lateInto(graph, groupId, li) {
  const draws = Object.values(graph.nodes).filter((n) => n.late && consumerLineups(graph, n.id).some((to) => to.groupId === groupId && to.li === li));
  return new Map(draws.flatMap((draw) => Object.entries(draw.late)));
}

// The late pilots still to be put in a line-up somewhere, by id.
function stillToPlace(graph, ev) {
  const draws = Object.values(graph.nodes).filter((n) => n.late);
  return new Set(draws.flatMap((draw) => ev.info[draw.id].outs.rest.items.filter((it) => it.late).map((it) => it.p)));
}

// Whether a race was flown before a pilot was put in its line-up, so they weren't missing from it. A typed-in race
// has no start, and lists whoever it was typed in for.
const flownBefore = (run, placedAt) => Boolean(placedAt) && (!run.startedAt || Date.parse(run.startedAt) < Date.parse(placedAt));

module.exports = { withLateEntries, lateInto, stillToPlace, flownBefore };
