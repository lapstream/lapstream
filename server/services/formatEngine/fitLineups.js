"use strict";

const { arrivalsReader } = require("./arrivals");
const { addDrawLineup, dropDrawLineup } = require("./drawLineups");
const { consumerLineups, evaluate, groupFilledBy } = require("./evaluate");
const { wiresInto } = require("./stillToCome");

// Draws set to make enough line-ups for everyone (`enoughForAll`). What they make are ordinary
// line-ups stored in the graph, as a bracket's races are, so nothing that reads a format knows
// the difference. Worked out when a format is saved (formatService.js).

// Whether a draw makes its own line-ups. A bracket's are a pattern, with as many as its chart has.
const makesOwn = (n) => n.type === "draw" && Boolean(n.enoughForAll) && n.seeding !== "bracket" && n.seeding !== "seeds";

// The draw that makes a node's line-ups: itself, or the one a group is filled by heat for heat. Null
// when its line-ups are a list somebody made.
function madeBy(graph, n) {
  if (n.type === "draw") return makesOwn(n) ? n : null;
  return Object.values(graph.nodes).find((draw) => makesOwn(draw) && groupFilledBy(graph, draw)?.id === n.id) || null;
}

// Whether a draw's number of line-ups stays as it is, one of them being locked or having flown.
function lineupsStay(graph, ev, drawId) {
  return consumerLineups(graph, drawId).some(({ groupId, li }) => {
    const { lus, runs } = ev.info[groupId];
    return Boolean(lus[li].lock) || runs.some((run) => Number(run.key.split(":")[2]) === li);
  });
}

// The draws that make their own line-ups, each after those whose pilots it takes, as the number
// arriving depends on theirs.
function fittedDraws(nodes) {
  const seen = new Set();
  const found = [];
  const visit = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    wiresInto(nodes, nodes[id]).forEach((ref) => visit(ref.node));
    if (makesOwn(nodes[id])) found.push(nodes[id]);
  };
  Object.keys(nodes).forEach(visit);
  return found;
}

// How many of a draw's line-ups somebody has used, counting from the first: placed a pilot in, or wired
// anywhere but the group it fills heat for heat. These are never removed.
function usedLineups(graph, draw) {
  const filled = groupFilledBy(graph, draw);
  const wired = Object.values(graph.nodes)
    .filter((n) => n !== filled)
    .flatMap((n) => Object.values(n.ins || {}).flat())
    .filter((ref) => ref.node === draw.id)
    .map((ref) => ref.out);
  const placed = Object.keys(draw.hand || {}).filter((key) => draw.hand[key].length);
  const used = new Set([...wired, ...placed, ...Object.values(draw.pins || {})]);
  return draw.lineups.findLastIndex((lu) => used.has(lu.key)) + 1;
}

// How many line-ups seat everyone arriving at a draw, or null while nobody is, when it keeps the ones
// it has. A new one has the last one's seats.
function lineupsNeeded(graph, ev, draw) {
  const ref = draw.ins?.in?.[0];
  if (!ref) return null;
  const { outs } = ev.info[draw.id];
  const flagged = (key, flag) => outs[key].items.filter((it) => it[flag]).length;
  // Pilots placed by hand can overfill a line-up, which seats nobody else.
  const held = draw.lineups.map((lu) => (draw.seeding === "hand" ? 0 : flagged(lu.key, "hand")));
  let left = arrivalsReader(graph, ev)(ref) - flagged("rest", "withdrawn");
  if (left <= 0) return null;
  held.forEach((count) => (left -= count));
  const last = draw.lineups[draw.lineups.length - 1];
  let count = 0;
  while (count === 0 || left > 0) {
    left -= Math.max(0, (draw.lineups[count] || last).seats - (held[count] || 0));
    count += 1;
  }
  return Math.max(count, usedLineups(graph, draw));
}

// The format with each such draw given the line-ups it takes to seat everyone who arrives, unless
// they stay (lineupsStay). Only ever added to and taken from the end: a race is filed by its
// line-up's number. `graph` is left alone; answers { graph, notes }, a note for each draw that changed.
// A format with a loop comes back as it is, for the caller to refuse.
function fitLineups(graph, state = {}) {
  const fitted = JSON.parse(JSON.stringify(graph));
  const notes = [];
  fittedDraws(fitted.nodes).forEach((draw) => {
    const ev = evaluate(fitted, state);
    if (ev.errors.length || lineupsStay(fitted, ev, draw.id)) return;
    const before = draw.lineups.length;
    const needed = lineupsNeeded(fitted, ev, draw) ?? before;
    while (draw.lineups.length < needed) addDrawLineup(fitted, draw);
    while (draw.lineups.length > needed) dropDrawLineup(fitted, draw, draw.lineups.length - 1);
    if (needed !== before) notes.push(`${draw.title || draw.id} now has ${needed} line-up${needed === 1 ? "" : "s"}`);
  });
  return { graph: fitted, notes };
}

module.exports = { fitLineups, madeBy, lineupsStay };
