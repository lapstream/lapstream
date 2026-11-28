"use strict";

// Where each ranking of an event's format seeds its pilots: for every ranking outside a bracket
// that fills later races' line-ups, whether it is complete, the races it seeds and the pilots it
// seeds nowhere. Commentary reads it for the run-down when qualifying completes; see
// docs/normalized-schema.md, `derived.seeding`.
//
// The engine already records where each seat comes from: a seat's pilot carries the stats of the
// ranking that put them there (`m.group`), and a seat still waiting names that ranking (`src`).
// So nothing here walks the graph. A bracket's own races are left to `derived.brackets`, whose
// seats say where each pilot goes; a race in a bracket is named here only when a ranking from
// outside seeds it, by its id there.
//
// Pure: called by boards.js with an evaluation of the races as recorded, never with the race in
// progress joined, or the last qualifying heat would complete qualifying when it went green.

const isRanking = (graph, id) => graph.nodes[id]?.type === "rankingGroup";
const inBracket = (graph, node) => Boolean(node.parent && graph.nodes[node.parent]?.bracket);

// The ranking a seat is seeded from, or null.
function rankingOf(graph, seat) {
  const id = seat.m?.group || seat.src;
  return id && isRanking(graph, id) ? id : null;
}

// A ranked row's figure when it is ranked on a time: its best run or laps, else null.
const timeOf = (row) => (row.kind === "best" && row.achieved && Number.isFinite(row.best) ? row.best : null);

// How far the pilots below each race's seats are from the last of them, as the ranking stands: best
// race first, so the first is the A final. Before the ranking is complete these are a projection.
// A ranking not on time, or a last seat with no time yet, has an empty `behind`.
function cutsOf(ranking, cuts) {
  return cuts
    .map(({ race, title, pilots }) => ({ race, title, last: ranking.reduce((found, row, i) => (pilots.has(Number(row.p)) ? i : found), -1) }))
    .filter((cut) => cut.last >= 0)
    .sort((a, b) => a.last - b.last)
    .map(({ race, title, last }) => {
      const seatTime = timeOf(ranking[last]);
      const behind = ranking
        .map((row, i) => ({ row, place: row.place ?? i + 1 }))
        .slice(last + 1)
        .filter(({ row }) => seatTime !== null && timeOf(row) !== null)
        .map(({ row, place }) => ({ pilotId: Number(row.p), place, gapMs: timeOf(row) - seatTime }));
      return { race, title, place: ranking[last].place ?? last + 1, pilotId: Number(ranking[last].p), behind };
    });
}

// Every ranking that seeds later races, as `derived.seeding` publishes it.
function seedingOf(graph, ev) {
  const byRanking = new Map();
  Object.values(graph.nodes)
    .filter((n) => n.type === "rankingGroup")
    .forEach((race) => {
      ((ev.info[race.id] || {}).lus || []).forEach((lineup, li) => {
        // From the pilots arriving (`up`): once its race has run, a line-up's seats name only
        // the race itself.
        const sources = new Set(lineup.up.map((seat) => rankingOf(graph, seat)).filter(Boolean));
        sources.forEach((rankingId) => {
          // A group's own heats, and one bracket race seeding the next, are not seeding.
          if (rankingId === race.id || inBracket(graph, graph.nodes[rankingId])) return;
          if (!byRanking.has(rankingId)) byRanking.set(rankingId, { races: [], seated: new Set(), cuts: new Map() });
          const entry = byRanking.get(rankingId);
          const pilotIds = lineup.seats.map((seat) => (seat.p ? Number(seat.p) : null));
          pilotIds.forEach((p) => p && entry.seated.add(p));
          // A bracket takes its pilots as one field, whichever of its races each is seeded into.
          const bracket = inBracket(graph, race) ? graph.nodes[race.parent] : null;
          const cutKey = bracket ? bracket.id : `${race.id}:${li}`;
          if (!entry.cuts.has(cutKey)) {
            entry.cuts.set(cutKey, { race: bracket ? bracket.id : race.id, title: bracket ? "bracket" : (race.lineups[li] || {}).label || race.title, pilots: new Set() });
          }
          pilotIds.forEach((p) => p && entry.cuts.get(cutKey).pilots.add(p));
          entry.races.push({
            race: race.id,
            lineup: li,
            title: (race.lineups[li] || {}).label || race.title,
            // A bracket's seats are in `derived.brackets`, so its races are named, not repeated.
            pilotIds: inBracket(graph, race) ? null : pilotIds,
          });
        });
      });
    });

  return [...byRanking].map(([rankingId, { races, seated, cuts }]) => {
    const info = ev.info[rankingId] || {};
    // Its last slot filled, or its session stopped: until then nobody's seat is settled.
    const complete = info.status === "final";
    return {
      ranking: rankingId,
      title: graph.nodes[rankingId].title,
      complete,
      races,
      cuts: cutsOf(info.ranking || [], [...cuts.values()]),
      // Where the ranking leaves the pilots whose event ends there, best first. Only once it is
      // complete: before, a pilot not yet seated may simply not have raced.
      out: complete
        ? (info.ranking || [])
            .map((row, i) => ({ pilotId: Number(row.p), place: row.place ?? i + 1 }))
            .filter((row) => row.pilotId && !seated.has(row.pilotId))
        : [],
    };
  });
}

module.exports = { seedingOf };
