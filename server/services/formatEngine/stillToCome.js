"use strict";

// Whether more pilots could still arrive somewhere in a format than it shows now, which tells a
// line-up that is empty for good from one that is only waiting.

// The wires a node takes pilots from. A Group input's are what is wired into its bracket, and a
// bracket's what is wired into its Group output.
function wiresInto(nodes, n) {
  let from = n;
  if (n.type === "groupInput") from = nodes[n.parent];
  if (n.type === "nodeGroup") from = Object.values(nodes).find((m) => m.type === "groupOutput" && m.parent === n.id);
  return Object.values((from && from.ins) || {}).flatMap((refs) => refs || []);
}

// The reason a node itself holds pilots back, or null.
function heldAt(n, info) {
  if (n.type === "entrants" && !(n.pilots || []).length) return "entrants";
  if (info.held) return "class";
  if (n.seeding === "hand" && info.outs.rest.items.some((it) => !it.withdrawn)) return "placing";
  return null;
}

// A ranking group's reasons: its line-ups', until its ranking is settled. One with a race run
// ranks the pilots it knows, so while a line-up is unknown the ranking is short, unless its
// line-ups are ranked one after another: that keeps their places (groupRanking.js).
function reasonsOfGroup(n, { status, lus, runs }) {
  if (status === "final" || status === "skip") return [];
  const short = !n.rankByLineup && runs.length > 0 && lus.some((l) => l.seats.some((s) => !s.p));
  return [...lus.flatMap((l) => l.toCome), ...(short ? ["race"] : [])];
}

// A reader of one evaluation, whose `node(n)` evaluates a node: `stillToCome(id)` is the set of
// reasons more pilots could come out of a node. "class", some wait at a class filter to be split;
// "placing", some are still to be placed in a draw by hand; "entrants", nobody is entered yet;
// "race", a ranking has only some of its pilots so far. Empty when the number is settled, though
// who they are may not be.
function stillToComeReader(nodes, node) {
  const found = {};
  return function stillToCome(id) {
    if (found[id]) return found[id];
    found[id] = new Set(); // A loop back to here adds nothing.
    const n = nodes[id];
    const info = n && node(n);
    if (!info || info.loop) return found[id];
    if (n.type === "rankingGroup") found[id] = new Set(reasonsOfGroup(n, info));
    else {
      const held = heldAt(n, info);
      found[id] = new Set([...(held ? [held] : []), ...wiresInto(nodes, n).flatMap((ref) => [...stillToCome(ref.node)])]);
    }
    return found[id];
  };
}

// Whether some pilots aren't known to be coming or not (`toCome`, the reasons above), so a count of the
// seats would read too low. Pilots still to be placed by hand don't make it unknown: a count of
// those placed so far is what someone placing them wants.
const countUnknown = (toCome) => toCome.includes("class") || toCome.includes("race");

module.exports = { stillToComeReader, countUnknown, wiresInto };
