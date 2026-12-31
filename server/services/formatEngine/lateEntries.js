"use strict";

const { consumerLineups, evaluate } = require("./evaluate");
const { dealOrder } = require("./deal");
const { lineupsStay } = require("./fitLineups");
const { upstreamFirst } = require("./stillToCome");

// Changes to who is in a draw's line-ups once it is under way, one of them being locked or having flown. Dealing again
// would move everybody else, so each pilot who has changed since is kept in the draw's `sinceDealt`, by id: the `seat` they
// had, which stays theirs and is empty while they are elsewhere, and when they were put in a line-up (`placedAt`), or
// null while they are in none. A seat is a place in the order dealt, or the key of the line-up they were put in by hand
// before; a late pilot had none, so they wait in "Not in a line-up" to be put in one by hand.

// Whether a draw's pilots can be placed by hand. A bracket's can't.
const placedByHand = (draw) => draw.seeding !== "bracket" && draw.seeding !== "seeds";

const inputOf = (ev, draw) => ev.out(draw.ins?.in?.[0]).items;
const arriving = (ev, draw) => inputOf(ev, draw).map((it) => it.p).filter(Boolean);

// The seat a pilot has in an evaluated format's draw, or null for none.
function seatOf({ graph, ev }, drawId, p) {
  const draw = graph.nodes[drawId];
  if (draw.sinceDealt?.[p]) return draw.sinceDealt[p].seat;
  const byHand = draw.pins?.[p] ?? Object.keys(draw.hand || {}).find((key) => draw.hand[key].map(String).includes(p));
  if (byHand || draw.seeding === "hand") return byHand ?? null;
  const input = inputOf(ev, draw);
  const at = dealOrder(draw, input).findIndex((idx) => idx !== null && input[idx].p === p);
  return at < 0 ? null : at;
}

// Keeps the seats some pilots had `before` theirs, for a change by hand to where they are.
function keepSeats(draw, before, pilotIds) {
  draw.sinceDealt = draw.sinceDealt || {};
  pilotIds.map(String).forEach((p) => {
    draw.sinceDealt[p] = draw.sinceDealt[p] || { seat: seatOf(before, draw.id, p), placedAt: null };
  });
}

// Records that some pilots were put where they are now.
function markPlaced(draw, pilotIds) {
  pilotIds.map(String).forEach((p) => {
    const kept = draw.sinceDealt?.[p];
    if (!kept) return;
    const isIn = !draw.withdrawn.map(String).includes(p) && (p in draw.pins || kept.seat !== null);
    kept.placedAt = isIn ? new Date().toISOString() : null;
  });
}

// Forgets what was done to keep a draw from being dealt again.
function dealAfresh(draw) {
  delete draw.sinceDealt;
  draw.lineups.forEach((lu) => delete lu.filledByHand);
}

// Whether a draw is under way, so that a change must not deal it again.
const isUnderWay = ({ graph, ev }, drawId) => Boolean(graph.nodes[drawId]) && placedByHand(graph.nodes[drawId]) && lineupsStay(graph, ev, drawId);

// The format with each draw under way keeping to its deal as pilots come and go, `before` being the evaluated format and
// `state` what they come and go in. One who comes back has the seat they had. A draw not under way is dealt afresh.
function keepingDeals(graph, before, state) {
  const kept = JSON.parse(JSON.stringify(graph));
  upstreamFirst(kept.nodes)
    .filter((n) => n.type === "draw" && placedByHand(n) && before.graph.nodes[n.id])
    .forEach((draw) => {
      if (!isUnderWay(before, draw.id)) {
        dealAfresh(draw);
        return;
      }
      const were = arriving(before.ev, before.graph.nodes[draw.id]);
      const are = arriving(evaluate(kept, state), draw);
      const come = are.filter((p) => !were.includes(p));
      const gone = were.filter((p) => !are.includes(p));
      if (!come.length && !gone.length) return;
      keepSeats(draw, before, gone);
      gone.forEach((p) => {
        delete draw.pins?.[p];
        draw.withdrawn = (draw.withdrawn || []).filter((id) => String(id) !== p);
        if (draw.sinceDealt[p].seat === null) delete draw.sinceDealt[p];
        else draw.sinceDealt[p].placedAt = null;
      });
      come.forEach((p) => {
        const { seat = null } = draw.sinceDealt[p] || {};
        draw.sinceDealt[p] = { seat, placedAt: seat === null ? null : new Date().toISOString() };
      });
    });
  return kept;
}

// Whether adding a line-up to a draw moved anyone who had a seat.
function movesAnyone(before, after, drawId) {
  const { outs } = before.ev.info[drawId];
  const now = after.ev.info[drawId].outs;
  return before.graph.nodes[drawId].lineups.some(({ key }) => outs[key].items.some(({ p }) => p && !now[key].items.some((it) => it.p === p)));
}

// The pilots changed since they were dealt, of the draws that fill a group's line-up, by id, each with when they were put
// in a line-up.
function changedInto(graph, groupId, li) {
  const draws = Object.values(graph.nodes).filter((n) => n.sinceDealt && consumerLineups(graph, n.id).some((to) => to.groupId === groupId && to.li === li));
  return new Map(draws.flatMap((draw) => Object.entries(draw.sinceDealt).map(([p, { placedAt }]) => [p, placedAt])));
}

// The late pilots still to be put in a line-up somewhere, by id.
function stillToPlace(graph, ev) {
  const draws = Object.values(graph.nodes).filter((n) => n.sinceDealt);
  return new Set(draws.flatMap((draw) => ev.info[draw.id].outs.rest.items.filter((it) => it.late).map((it) => it.p)));
}

// Whether a race was flown before a pilot was put in its line-up, so they weren't missing from it. A typed-in race
// has no start, and lists whoever it was typed in for.
const flownBefore = (run, placedAt) => Boolean(placedAt) && (!run.startedAt || Date.parse(run.startedAt) < Date.parse(placedAt));

module.exports = { changedInto, dealAfresh, flownBefore, isUnderWay, keepSeats, keepingDeals, markPlaced, movesAnyone, stillToPlace };
