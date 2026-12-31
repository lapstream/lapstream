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

// Every node, each after those whose pilots it takes.
function upstreamFirst(nodes) {
  const seen = new Set();
  const found = [];
  const visit = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    wiresInto(nodes, nodes[id]).forEach((ref) => visit(ref.node));
    found.push(nodes[id]);
  };
  Object.keys(nodes).forEach(visit);
  return found;
}

// The reason a node itself holds pilots back from its output `out`, or null.
function heldAt(n, info, out) {
  if (n.type === "entrants" && !info.outs[out]?.items.length) return "entrants";
  if (info.held) return "class";
  if (n.seeding === "hand" && info.outs.rest.items.some((it) => !it.withdrawn && !it.late)) return "placing";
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

// A reader of one evaluation, whose `node(n)` evaluates a node: `stillToCome(ref)` is the set of
// reasons more pilots could come out of an output. "class", some wait at a class filter to be split;
// "placing", some are still to be placed in a draw by hand; "entrants", nobody is entered in
// that discipline yet;
// "race", a ranking has only some of its pilots so far. Empty when the number is settled, though
// who they are may not be.
function stillToComeReader(nodes, node) {
  const found = {};
  return function stillToCome({ node: id, out }) {
    const n = nodes[id];
    // Only an Entrants node's outputs differ, each being a discipline.
    const key = n?.type === "entrants" ? `${id}|${out}` : id;
    if (found[key]) return found[key];
    found[key] = new Set(); // A loop back to here adds nothing.
    const info = n && node(n);
    if (!info || info.loop) return found[key];
    if (n.type === "rankingGroup") found[key] = new Set(reasonsOfGroup(n, info));
    else {
      const held = heldAt(n, info, out);
      found[key] = new Set([...(held ? [held] : []), ...wiresInto(nodes, n).flatMap((ref) => [...stillToCome(ref)])]);
    }
    return found[key];
  };
}

// Whether some pilots aren't known to be coming or not (`toCome`, the reasons above), so a count of the
// seats would read too low. Pilots still to be placed by hand don't make it unknown: a count of
// those placed so far is what someone placing them wants.
const countUnknown = (toCome) => toCome.includes("class") || toCome.includes("race");

module.exports = { stillToComeReader, countUnknown, wiresInto, upstreamFirst };
