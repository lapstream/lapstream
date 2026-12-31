"use strict";

// Who flies on which channel in every line-up (docs/design/channels.md): each pilot keeps the
// channel they last flew on where they can, best qualifier first, and the rest are filled in.

// Whether what a wire carries is ranked, and not just the entrants in the order they were added.
function carriesRanking(nodes, ref) {
  const n = ref && nodes[ref.node];
  if (!n || n.type === "entrants") return false;
  if (["reroute", "classFilter", "draw", "groupInput"].includes(n.type)) {
    const from = n.type === "groupInput" ? nodes[n.parent] : n;
    return carriesRanking(nodes, (from?.ins?.in || [])[0]);
  }
  return true;
}

// The pilots of the nearest ranking a draw upstream of `refs` deals from, best first: a final's is
// what its draw seeds it from, and a bracket race's the bracket's seeding. Null when there is none.
function rankedUpstream(graph, ev, refs) {
  const seen = new Set();
  const queue = [...refs];
  while (queue.length) {
    const n = graph.nodes[queue.shift().node];
    if (!n || seen.has(n.id)) continue;
    seen.add(n.id);
    const input = (n.type === "draw" && n.ins?.in?.[0]) || null;
    if (carriesRanking(graph.nodes, input)) return ev.out(input).items.map((it) => it.p).filter(Boolean);
    const from = n.type === "groupInput" ? graph.nodes[n.parent] : n;
    queue.push(...Object.values(from?.ins || {}).flatMap((wired) => wired || []));
  }
  return null;
}

// A line-up's pilots, best qualifier first; in line-up order where no ranking put them there, and
// where one ranking feeds it directly, as that is its order. A pilot the ranking doesn't have, such
// as one a locked line-up keeps after they were withdrawn, comes last.
function inQualifyingOrder(graph, ev, group, li) {
  const pilots = ev.info[group.id].lus[li].seats.map((s) => s.p).filter(Boolean);
  const refs = group.ins?.[`lu${li}`] || [];
  const direct = refs.length === 1 && !group.parent && graph.nodes[refs[0].node]?.type === "rankingGroup";
  const ranked = direct ? null : rankedUpstream(graph, ev, refs);
  if (!ranked) return pilots;
  const placeOf = new Map(ranked.map((p, i) => [p, i]));
  return [...pilots].sort((a, b) => (placeOf.get(a) ?? ranked.length) - (placeOf.get(b) ?? ranked.length));
}

// The free channel furthest from those taken, the lowest of any level; null when none is free.
function furthestFree(channels, taken) {
  const gapOf = (mhz) => Math.min(...[...taken].map((other) => Math.abs(mhz - other)));
  const free = channels.filter((mhz) => !taken.has(mhz)).sort((a, b) => a - b);
  return free.reduce((best, mhz) => (best === null || gapOf(mhz) > gapOf(best) ? mhz : best), null);
}

// Gives `pilots`, best qualifier first, their channels out of `channels`, as a map by pilot. One
// already given out in this line-up (`given`) stays, then each pilot keeps the one they last flew on
// (`toKeep`), then the rest are filled in: in that order, so that nobody changes who needn't.
function giveOut(pilots, channels, given, toKeep) {
  const channelOf = new Map();
  const taken = new Set();
  const give = (p, mhz) => {
    if (channelOf.has(p) || !channels.includes(mhz) || taken.has(mhz)) return;
    channelOf.set(p, mhz);
    taken.add(mhz);
  };
  pilots.forEach((p) => give(p, given[p]));
  pilots.forEach((p) => give(p, toKeep.get(p)));
  pilots.forEach((p) => give(p, channelOf.has(p) ? null : furthestFree(channels, taken)));
  return channelOf;
}

// The slots in the order their channels are worked out: the races flown, as they were flown, then
// those to come, as they will be. One the order has skipped or won't run comes last, so that it
// has no say in the others'. A dry run's races have no `heatId`, as they come after every real one.
function inFlyingOrder(order, runs) {
  const after = (value) => value ?? Number.MAX_SAFE_INTEGER;
  const flown = order.slots
    .filter((sl) => sl.state === "done")
    .sort((a, b) => after(runs[a.id].heatId) - after(runs[b.id].heatId) || after(runs[a.id].seq) - after(runs[b.id].seq));
  const inState = (...states) => order.slots.filter((sl) => states.includes(sl.state));
  return [...flown, ...inState("next"), ...inState("ready", "wait", "if-needed"), ...inState("skipped", "unused", "not-needed")];
}

// Every line-up's channels in MHz, by group id, then line-up, then seat: null for a seat whose pilot
// isn't known yet, or that the group has no channel left for. `state.channels` has those already given
// out, by group id, line-up and pilot id. A line-up has one set for all its races, worked out at its
// first; those of races to come follow the results as they stand.
function channelsOf(graph, ev, order, raceRules, state = {}) {
  const last = new Map();
  const found = Object.fromEntries(Object.values(graph.nodes || {}).filter((n) => n.type === "rankingGroup").map((n) => [n.id, []]));
  const workOut = (groupId, li) => {
    const { seats } = ev.info[groupId].lus[li];
    const { channelsMhz } = raceRules[groupId].rules;
    const given = state.channels?.[groupId]?.[li] || {};
    // Where nobody has flown, each has their seat's channel to keep, so they go out in seat order.
    const toKeep = seats.some((s) => last.has(s.p)) ? last : new Map(seats.map((s, i) => [s.p, channelsMhz[i]]));
    const channelOf = giveOut(inQualifyingOrder(graph, ev, graph.nodes[groupId], li), channelsMhz, given, toKeep);
    return seats.map((s) => channelOf.get(s.p) ?? null);
  };
  const lineupChannels = (groupId, li) => (found[groupId][li] = found[groupId][li] || workOut(groupId, li));
  inFlyingOrder(order, state.runs || {}).forEach(({ group, li }) => {
    const channels = lineupChannels(group, li);
    ev.info[group].lus[li].seats.forEach((s, i) => s.p && channels[i] !== null && last.set(s.p, channels[i]));
  });
  // The line-ups of a group no session runs have no slot.
  Object.keys(found).forEach((groupId) => ev.info[groupId].lus?.forEach((l) => lineupChannels(groupId, l.li)));
  return found;
}

module.exports = { carriesRanking, channelsOf };
