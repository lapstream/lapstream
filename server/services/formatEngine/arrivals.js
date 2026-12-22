"use strict";

const { stillToComeReader, countUnknown, wiresInto } = require("./stillToCome");

const sum = (list) => list.reduce((total, n) => total + n, 0);

// How many pilots could come out of an output, from the format's evaluation `ev`: the number it
// shows once that is settled, and until then the most it could be. After a class filter that is
// the entrants in its classes. Too many is safe for a draw making its own line-ups, as one that
// stays empty isn't a race; too few would leave a pilot without a seat.
function arrivalsReader(graph, ev) {
  const { nodes } = graph;
  const stillToCome = stillToComeReader(nodes, (n) => ev.info[n.id]);
  const classOf = Object.assign({}, ...Object.values(nodes).filter((n) => n.type === "entrants").map((n) => n.classes || {}));
  // Kept per output: a bracket's races are reached by many paths.
  const keep = (read) => {
    const kept = new Map();
    return (ref) => {
      const key = `${ref.node}|${ref.out}`;
      if (!kept.has(key)) kept.set(key, read(ref));
      return kept.get(key);
    };
  };

  // Everyone who could come out of an output, whatever the results.
  const who = keep(({ node, out }) => {
    const n = nodes[node];
    if (n.type === "entrants") return new Set((n.pilots || []).map(String));
    const pilots = [...new Set(wiresInto(nodes, n).flatMap((ref) => [...who(ref)]))];
    if (n.type !== "classFilter") return new Set(pilots);
    return new Set(pilots.filter((p) => (n.classes || []).includes(classOf[p]) === (out === "match")));
  });

  const into = (refs) => sum((refs || []).map((ref) => most(ref)));

  // The most a node could send out of `out`, before `who` caps it.
  function sent(n, out) {
    if (n.type === "nodeGroup") return into(Object.values(nodes).find((m) => m.type === "groupOutput" && m.parent === n.id)?.ins?.[out]);
    const lineup = n.type === "draw" && n.lineups.find((lu) => lu.key === out);
    if (lineup) return Math.min(lineup.seats, into(wiresInto(nodes, n)));
    if (n.type !== "rankingGroup") return into(wiresInto(nodes, n));
    const total = sum(ev.info[n.id].lus.map((l) => (countUnknown(l.toCome) ? into((n.ins || {})[`lu${l.li}`]) : l.seats.length)));
    const { from, to } = n.outs.find((o) => o.key === out);
    return Math.max(0, Math.min(to ?? Infinity, total) - (from || 0));
  }

  const most = keep((ref) => {
    if (!countUnknown([...stillToCome(ref.node)])) return ev.out(ref).items.length;
    return Math.min(who(ref).size, sent(nodes[ref.node], ref.out));
  });
  return most;
}

module.exports = { arrivalsReader };
