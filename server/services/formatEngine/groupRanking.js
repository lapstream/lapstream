"use strict";

const { rankRuns } = require("./rank");

// How a ranking group ranks its pilots, for evaluate.js: all of them together, or, with
// `rankByLineup`, one line-up after another, as finals held in one group place everyone in the A
// Final above everyone in the B Final.

// 1 -> "1st", 22 -> "22nd".
function ordinal(n) {
  const suffix = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (suffix[(v - 20) % 10] || suffix[v] || suffix[0]);
}

const lineupOfRun = (run) => Number(run.key.split(":")[2]);

// The pilots seated in some line-ups, once each, in seat order.
const seatedIn = (lus) => [...new Set(lus.flatMap((l) => l.seats.map((s) => s.p)).filter(Boolean))];

// The line-up each pilot is ranked in: the first they have a seat in, else, for one who flew without
// a seat, the first they flew in. So nobody is ranked twice after a swap at the start line.
function lineupOfEach(lus, runs) {
  const found = new Map();
  const add = (p, li) => {
    if (!found.has(p)) found.set(p, li);
  };
  lus.forEach((l) => seatedIn([l]).forEach((p) => add(p, l.li)));
  runs.forEach((run) => run.entries.forEach((e) => add(String(e.pilotId), lineupOfRun(run))));
  return found;
}

// A group's ranking, best first. With `rankByLineup` each of the evaluated line-ups `lus` also gets
// its own `runs` and `ranking`, scored as if it were a group, and each pilot's `lineup` its name.
function rankGroup(rules, lus, allRuns, ironman) {
  // One taken out of their line-up without having flown is still down as not starting in the race they missed.
  // Where nobody has a seat, the group ranks whoever its races had, so nobody was taken out.
  const inOne = new Set(seatedIn(lus));
  const counts = (e) => !e.didNotStart || !inOne.size || inOne.has(String(e.pilotId));
  const runs = allRuns.map((run) => ({ ...run, entries: run.entries.filter(counts) }));
  if (!rules.rankByLineup) return rankRuns(rules, seatedIn(lus), runs, ironman);
  const lineupOf = lineupOfEach(lus, runs);
  lus.forEach((l) => {
    const isHere = (p) => lineupOf.get(String(p)) === l.li;
    l.runs = runs.filter((run) => lineupOfRun(run) === l.li).map((run) => ({ ...run, entries: run.entries.filter((e) => isHere(e.pilotId)) }));
    l.ranking = rankRuns(rules, seatedIn([l]).filter(isHere), l.runs, ironman).map((r) => ({ ...r, lineup: l.lu.label }));
  });
  return lus.flatMap((l) => l.ranking);
}

// The seats a group's ranking sends on, in order, each named by its place ("Q · 1st", or "A · 1st"
// within a line-up ranked on its own). Before the first race they all wait for a pilot. A line-up
// ranked on its own keeps as many places as it has pilots, known or not, so the line-ups below it
// don't move up into places it will fill.
function placesOf(n, lus, ranking, status) {
  const raced = status !== "none";
  const seats = lus.reduce((sum, l) => sum + l.seats.length, 0);
  const blocks = n.rankByLineup
    ? lus.map((l) => ({ tag: l.lu.code || l.lu.label, ranking: l.ranking, size: l.seats.length, lineup: l.lu.label }))
    : [{ tag: n.code || n.title, ranking, size: raced ? Math.min(seats, ranking.length) : seats }];
  return blocks
    .flatMap(({ tag, ranking: ranked, size, lineup }) =>
      Array.from({ length: size }, (_, i) => {
        const m = raced ? ranked[i] : null;
        return { ...(m ? { p: m.p, st: status, m } : { p: null, st: "none" }), label: `${tag} · ${ordinal(i + 1)}`, ...(lineup && { lineup }) };
      })
    )
    .map((place, i) => ({ ...place, src: n.id, pos: i + 1 }));
}

// The ranking a race counts towards within its group, `{ title, status, ranking }`: the whole
// group's, or its line-up's (`li`) when the group ranks them one after another.
function rankingOfRace(graph, ev, groupId, li) {
  const n = graph.nodes[groupId];
  const info = ev.info[groupId];
  const { title, status, ranking } = n.rankByLineup ? { title: n.lineups[li].label, ...info.lus[li] } : { title: n.title, ...info };
  return { title: title || n.title, status, ranking };
}

module.exports = { ordinal, rankGroup, placesOf, rankingOfRace };
