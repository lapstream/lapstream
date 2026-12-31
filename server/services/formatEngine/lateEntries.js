"use strict";

const { consumerLineups, evaluate } = require("./evaluate");
const { dealOrder } = require("./deal");
const { lineupsStay } = require("./fitLineups");
const { changesToEdit, handChangesOf } = require("./handChanges");
const { upstreamFirst } = require("./stillToCome");

// Changes to who is in a draw's line-ups once it is under way, one of them being locked or having flown. Dealing again
// would move everybody else, so each pilot who has changed since is kept in its hand changes' `sinceDealt`, by id: the `seat` they
// had, which stays theirs and is empty while they are elsewhere, and when they were put in a line-up (`placedAt`), or
// null while they are in none. A seat is a place in the order dealt, or the key of the line-up they were put in by hand
// before; a late pilot had none, so they wait in "Not in a line-up" to be put in one by hand. A line-up added since is in
// `undealt` where dealing to it would move anyone, and is filled by hand.

// Whether a draw's pilots can be placed by hand. A bracket's can't.
const placedByHand = (draw) => draw.seeding !== "bracket" && draw.seeding !== "seeds";

const inputOf = (ev, draw) => ev.out(draw.ins?.in?.[0]).items;
const arriving = (ev, draw) => inputOf(ev, draw).map((it) => it.p).filter(Boolean);

// The seat a pilot has in an evaluated format's draw, or null for none.
function seatOf({ graph, ev, state }, drawId, p) {
  const draw = graph.nodes[drawId];
  const changes = handChangesOf(state.handChanges, drawId);
  if (changes.sinceDealt[p]) return changes.sinceDealt[p].seat;
  if (changes.pins[p] || draw.seeding === "hand") return changes.pins[p] ?? null;
  const input = inputOf(ev, draw);
  const at = dealOrder(changes, input).findIndex((idx) => idx !== null && input[idx].p === p);
  return at < 0 ? null : at;
}

// Keeps the seats some pilots had in a draw `before` theirs, for a change by hand to where they are. `changes` is the
// draw's, to be added to.
function keepSeats(changes, before, drawId, pilotIds) {
  pilotIds.forEach((p) => {
    changes.sinceDealt[p] = changes.sinceDealt[p] || { seat: seatOf(before, drawId, p), placedAt: null };
  });
}

// Records that some pilots were put where they are now.
function markPlaced(changes, pilotIds) {
  pilotIds.forEach((p) => {
    const kept = changes.sinceDealt[p];
    if (!kept) return;
    const isIn = !changes.withdrawn.includes(p) && (p in changes.pins || kept.seat !== null);
    kept.placedAt = isIn ? new Date().toISOString() : null;
  });
}

// Forgets what was done to keep a draw from being dealt again.
function dealAfresh(changes) {
  changes.sinceDealt = {};
  changes.undealt = [];
}

// Whether a draw is under way, so that a change must not deal it again.
const isUnderWay = ({ graph, ev }, drawId) => Boolean(graph.nodes[drawId]) && placedByHand(graph.nodes[drawId]) && lineupsStay(graph, ev, drawId);

// The hand changes with which each draw under way keeps to its deal as pilots come and go, `before` being the evaluated
// format, `graph` it as it is now, and `state` what they come and go in, its own `handChanges` among it. One who comes back
// has the seat they had. A draw not under way is dealt afresh.
function keepingDeals(graph, before, state) {
  const kept = JSON.parse(JSON.stringify(state.handChanges));
  upstreamFirst(graph.nodes)
    .filter((n) => n.type === "draw" && placedByHand(n))
    .forEach((draw) => {
      if (!isUnderWay(before, draw.id)) {
        if (kept[draw.id]) dealAfresh(kept[draw.id]);
        return;
      }
      const were = arriving(before.ev, before.graph.nodes[draw.id]);
      const are = arriving(evaluate(graph, { ...state, handChanges: kept }), draw);
      const come = are.filter((p) => !were.includes(p));
      const gone = were.filter((p) => !are.includes(p));
      if (!come.length && !gone.length) return;
      const changes = changesToEdit(kept, draw.id);
      keepSeats(changes, before, draw.id, gone);
      gone.forEach((p) => {
        delete changes.pins[p];
        changes.withdrawn = changes.withdrawn.filter((id) => id !== p);
        if (changes.sinceDealt[p].seat === null) delete changes.sinceDealt[p];
        else changes.sinceDealt[p].placedAt = null;
      });
      come.forEach((p) => {
        const { seat = null } = changes.sinceDealt[p] || {};
        changes.sinceDealt[p] = { seat, placedAt: seat === null ? null : new Date().toISOString() };
      });
    });
  return kept;
}

// Whether adding a line-up to a draw moved anyone who had a seat.
function movesAnyone(before, after, drawId) {
  const { outs } = before.ev.info[drawId];
  const now = after.ev.info[drawId].outs;
  return before.graph.nodes[drawId].lineups.some(({ key }) => outs[key].items.some(({ p }) => p && !now[key]?.items.some((it) => it.p === p)));
}

// The pilots changed since they were dealt, of the draws that fill a group's line-up, by id, each with when they were put
// in a line-up.
function changedInto(graph, handChanges, groupId, li) {
  const draws = Object.entries(handChanges ?? {}).filter(([id]) => consumerLineups(graph, id).some((to) => to.groupId === groupId && to.li === li));
  return new Map(draws.flatMap(([, { sinceDealt }]) => Object.entries(sinceDealt).map(([p, { placedAt }]) => [p, placedAt])));
}

// The late pilots still to be put in a line-up somewhere, by id.
function stillToPlace(graph, ev) {
  const draws = Object.values(graph.nodes).filter((n) => n.type === "draw");
  return new Set(draws.flatMap((draw) => ev.info[draw.id].outs.rest.items.filter((it) => it.late).map((it) => it.p)));
}

// Whether a race was flown before a pilot was put in its line-up, so they weren't missing from it. A typed-in race
// has no start, and lists whoever it was typed in for.
const flownBefore = (run, placedAt) => Boolean(placedAt) && (!run.startedAt || Date.parse(run.startedAt) < Date.parse(placedAt));

module.exports = { changedInto, dealAfresh, flownBefore, isUnderWay, keepSeats, keepingDeals, markPlaced, movesAnyone, stillToPlace };
