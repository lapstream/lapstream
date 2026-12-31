"use strict";

const { BRACKET_NAMES } = require("./formatEngine/brackets");
const { finishIn } = require("./formatEngine/results");

// The brackets of an event's format, ready for the bracket overlay to draw
// (docs/design/format-graph.md). One per bracket node group: every race with its side, stage,
// column and state, its seats -- pilots, or "R7 · 2nd" until they are known -- and once it has
// run, each place and what it means: through, dropping to the losers' side or the small
// final, or out. The final is one box however many races decide it (Chase the Ace, a grand
// final reset); a single elimination's small final is a box of its own. Everything is worked
// out here; the overlay only lays it out.
//
// Pure: called by boards.js with the evaluation and running order it already has.

// Which way a place goes, from the role of the output that carries it.
const OUTCOMES = { through: "through", drop: "drop", out: "out" };

// The output a race's place `i` (0 for 1st) leaves by: a bracket race has one per place.
function placeOut(race, i) {
  return (race.outs || []).find((o) => (o.from || 0) <= i && (o.to == null || i < o.to)) || null;
}

// Where a pilot knocked out of `race` by `out` finishes in the event, as { from, to }: their tier
// of the bracket's places table (the rule book's classification, the group's standings node),
// below the places the final and small final decide. Everyone out at the same stage shares a
// tier, which the group's rule puts in order, so a tier of four is a range.
function finishesOf(graph, race, out) {
  const inGroup = Object.values(graph.nodes).filter((n) => n.parent === race.parent);
  const table = inGroup.find((n) => n.type === "standings");
  if (!table) return null;
  let place = inGroup
    .filter((n) => (n.side === "final" && !n.runsIf) || n.side === "small-final")
    .reduce((sum, n) => sum + n.lineups[0].seats, 0);
  for (let i = 0; i < table.tiers.length; i++) {
    // A tier's race places; the finals' own tiers name a whole result, already counted above.
    const seats = ((table.ins || {})[`t${i}`] || []).filter((ref) => ["winners", "losers"].includes(graph.nodes[ref.node]?.side));
    if (seats.some((ref) => ref.node === race.id && ref.out === out.key)) return { from: place + 1, to: place + seats.length };
    place += seats.length;
  }
  return null;
}

// How a final is decided: one race, first to `winsNeeded` wins, or a grand final with a reset
// (`reset`, the race that runs only if the losers'-side pilot wins it).
function decidedBy(final, reset) {
  return {
    kind: reset ? "reset" : final.combine === "wins" ? "wins" : "single",
    winsNeeded: final.combine === "wins" ? final.wins : null,
  };
}

// A race's state as a viewer reads it, from its slots in the running order.
function raceState(race, info, slots, order) {
  if (info.status === "skip") return "not-needed";
  if (info.status === "final") return "done";
  if (order.next && order.next.group === race.id) return "next";
  if (slots.some((s) => s.state === "done")) return "running";
  const pending = slots.find((s) => s.state !== "done");
  return pending ? pending.state : "wait";
}

// How deep each race sits in its bracket: 1 for the first round, else one more than the races
// that feed it. The overlay puts each depth in a column.
function columnsOf(graph, races) {
  const ids = new Set(races.map((n) => n.id));
  const depth = new Map();
  const of = (id) => {
    if (depth.has(id)) return depth.get(id);
    depth.set(id, 1);
    const feeders = ((graph.nodes[id].ins || {}).lu0 || []).map((r) => r.node).filter((n) => ids.has(n) && n !== id);
    const d = 1 + Math.max(0, ...feeders.map(of));
    depth.set(id, d);
    return d;
  };
  races.forEach((n) => of(n.id));
  return depth;
}

// The races whose top places come into a race on its own side, or into the final from
// either: the lines a bracket graphic draws. Drops to the losers' side aren't drawn as lines;
// their seats say where they came from.
function feedsOf(graph, race, ids) {
  const through = ((race.ins || {}).lu0 || []).filter((r) => {
    const source = graph.nodes[r.node];
    if (!ids.has(r.node) || !source) return false;
    const out = (source.outs || []).find((o) => o.key === r.out);
    return out && out.role === "through" && (race.side === "final" || source.side === race.side);
  });
  return [...new Set(through.map((r) => r.node))];
}

// A race's seats: in seat order until it has run, then in finishing order with what each
// place means. `unwired(src)` gives the code of a race that seats pilots here without a line
// drawn from it (a drop from the winners' side), else null; a pilot it seated carries it as
// `from`. Read from the pilots arriving (`up`), which a locked line-up's seats no longer name.
function seatsOf(graph, race, info, unwired = () => null) {
  if (info.status === "final") {
    return info.ranking.map((r, i) => {
      const out = placeOut(race, i);
      const outcome = (out && OUTCOMES[out.role]) || null;
      const finishes = outcome === "out" ? finishesOf(graph, race, out) : null;
      return { pilotId: Number(r.p), label: null, place: i + 1, outcome, finishes };
    });
  }
  const lineup = (info.lus && info.lus[0]) || { seats: [], up: [] };
  const from = new Map(lineup.up.filter((it) => it.p).map((it) => [it.p, unwired(it.src)]));
  return lineup.seats.map((s) => ({
    pilotId: s.p ? Number(s.p) : null,
    label: s.p ? null : s.label || null,
    place: null,
    outcome: null,
    provisional: s.st === "prov",
    from: (s.p && from.get(s.p)) || null,
  }));
}

// What the bracket is at, for a view that follows it, from its `boxes` in running order, the
// final last. `race` is the race up next, else the first still to run, else the final; `races`
// adds the races drawn as lines into it and the ones its top places go to; `last` is the race
// that ran most recently, or null. `boxOf` maps a grand-final reset to the final's box, which
// draws both.
function focusOf(boxes, nextId, latest, boxOf) {
  const final = boxes[boxes.length - 1];
  const pending = boxes.find((b) => b.state !== "done" && b.state !== "not-needed");
  const race = nextId ? boxOf(nextId) : (pending || final).id;
  const at = boxes.find((b) => b.id === race);
  const onward = boxes.filter((b) => b.feeds.includes(race)).map((b) => b.id);
  return { race, races: [race, ...at.feeds, ...onward], last: latest ? boxOf(latest) : null };
}

// The final as one box. `finals` are its races in running order: the final, or a grand final
// and the reset that runs only if the losers'-side pilot wins it. The latest that has run gives
// the order; until one has, the seats are as drawn.
function finalView(graph, finals, ev, order, feeds) {
  const [first] = finals;
  const reset = finals.find((n) => n.runsIf) || null;
  const states = finals.map((n) => raceState(n, ev.info[n.id] || {}, order.slots.filter((s) => s.group === n.id), order));
  const ran = finals.filter((n) => ((ev.info[n.id] || {}).runs || []).length);
  const deciding = ran[ran.length - 1] || null;
  const decided = states.every((s) => s === "done" || s === "not-needed");
  let state = states[0];
  if (decided) state = "done";
  else if (states.includes("next")) state = "next";
  else if (ran.length) state = "running";
  // Which side each finalist came from: the side of the race whose place put them in the final.
  const sides = new Map();
  ((first.ins || {}).lu0 || []).forEach((ref) => ev.out(ref).items.forEach((it) => it.p && sides.set(Number(it.p), graph.nodes[ref.node].side)));
  const sideOf = (pilotId) => sides.get(pilotId) || null;
  let seats;
  if (deciding) {
    seats = ev.info[deciding.id].ranking.map((r, i) => ({
      pilotId: Number(r.p),
      label: null,
      place: i + 1,
      ...(deciding.combine === "wins" ? { wins: r.wins, positionSum: r.positionSum } : {}),
    }));
  } else {
    seats = seatsOf(graph, first, ev.info[first.id] || {}).map(({ pilotId, label, provisional }) => ({ pilotId, label, place: null, provisional }));
  }
  seats.forEach((s) => {
    s.cameFrom = s.pilotId ? sideOf(s.pilotId) : null;
  });
  const { ironman } = ev.info[first.id] || {};
  return {
    id: first.id,
    code: first.code,
    title: first.title,
    ...decidedBy(first, reset),
    state,
    feeds,
    seats,
    // For a final run until someone has won: the round under way or up next, the last once decided.
    round: first.combine === "wins" ? ((ev.info[first.id] || {}).runs || []).length + (decided ? 0 : 1) : null,
    // A heads-up grand final the losers'-side pilot has won, so the reset runs.
    resetNeeded: Boolean(reset) && states[0] === "done" && !["not-needed", "done"].includes(states[finals.indexOf(reset)]),
    // MultiGP's Ironman clause, when the final has it: the top qualifier, and whether it is
    // still on, won them the final, or is off.
    ironman: ironman ? { pilotId: Number(ironman.p), state: ironman.state } : null,
    winner: decided && seats[0] && seats[0].place ? seats[0].pilotId : null,
  };
}

// One bracket's view, carrying the identities of the pilots it names (`identities`: the
// format's entrants, as raceStore.pilotIdentities gives them).
function bracketView(graph, group, ev, order, identities) {
  const inner = Object.values(graph.nodes).filter((n) => n.parent === group.id && n.type === "rankingGroup");
  const sequence = order.slots.filter((s) => inner.some((n) => n.id === s.group)).map((s) => s.group);
  inner.sort((a, b) => sequence.indexOf(a.id) - sequence.indexOf(b.id));
  const races = inner.filter((n) => n.side !== "final" && n.side !== "small-final");
  const finals = inner.filter((n) => n.side === "final");
  const smallFinals = inner.filter((n) => n.side === "small-final");
  const ids = new Set(inner.map((n) => n.id));
  const columns = columnsOf(graph, races);
  const raceViews = races.map((race) => {
    const info = ev.info[race.id] || {};
    const feeds = feedsOf(graph, race, ids);
    const unwired = (src) => (ids.has(src) && !feeds.includes(src) ? graph.nodes[src].code : null);
    return {
      id: race.id,
      code: race.code,
      title: race.title,
      side: race.side || null,
      stage: race.stage || null,
      column: columns.get(race.id),
      feeds,
      state: raceState(race, info, order.slots.filter((s) => s.group === race.id), order),
      seats: seatsOf(graph, race, info, unwired),
    };
  });
  const final = finalView(graph, finals, ev, order, feedsOf(graph, finals[0], ids));
  const smallFinal = smallFinals.length ? finalView(graph, smallFinals, ev, order, []) : null;
  const named = new Set(
    [...raceViews.flatMap((r) => r.seats), ...final.seats, ...(smallFinal ? smallFinal.seats : [])].map((s) => s.pilotId).filter(Boolean)
  );
  const next = order.next && ids.has(order.next.group) ? order.next : null;
  let latest = null;
  let latestSeq = -Infinity;
  inner.forEach((n) =>
    ((ev.info[n.id] || {}).runs || []).forEach((run) => {
      if (run.seq != null && run.seq > latestSeq) [latest, latestSeq] = [n.id, run.seq];
    })
  );
  const boxOf = (id) => (finals.some((n) => n.id === id) ? final.id : id);
  const elimination = group.doubleElimination ? "double" : "single";
  return {
    id: group.id,
    title: group.title,
    // What the result its pilots finish in is called, where the event has several; null for the event's only one.
    result: finishIn(graph, group.id).result,
    bracket: `${BRACKET_NAMES[group.bracket] || group.bracket}, ${elimination} elimination`,
    // Whether there is a losers' side to draw.
    elimination,
    seatsPerRace: Math.max(...races.map((n) => n.lineups[0].seats)),
    next: next ? { race: next.group, code: next.code, title: graph.nodes[next.group].title } : null,
    focus: focusOf([...raceViews, ...(smallFinal ? [smallFinal] : []), final], next && next.group, latest, boxOf),
    races: raceViews,
    smallFinal,
    final,
    pilots: identities.filter((p) => named.has(Number(p.pilotId))),
  };
}

// The race in a bracket that seats from `out` of `race`, as { code, title, side }. A grand-final
// reset seats the same places as the grand final, so it is passed over for the race that
// always runs.
function destinationOf(graph, race, out) {
  const target = Object.values(graph.nodes).find(
    (n) =>
      n.parent === race.parent &&
      !n.runsIf &&
      ((n.ins || {}).lu0 || []).some((r) => r.node === race.id && r.out === out.key)
  );
  return target ? { code: target.code, title: target.title, side: target.side || null } : null;
}

// How a final up next is won, and for a grand final with a reset, the race whose pilot forces
// the reset by winning it (`resetIfWonBy`).
function finalStakes(graph, race) {
  const reset = Object.values(graph.nodes).find((n) => n.parent === race.parent && n.runsIf && n.runsIf.winnerOf === race.id);
  return { ...decidedBy(race, reset), resetIfWonBy: reset ? graph.nodes[reset.runsIf.cameFrom.node].code : null };
}

// A race's places in order, those going the same way to the same race together, as
// { places: [1, 2], outcome, to, finishes }; `to` is null for "out", and `finishes` for anything
// else. Out places stay together even where the rule book ranks them in tiers of their own
// (MultiGP's 3rds above 4ths), so `finishes` spans their tiers: the next-heat board draws a
// chip per entry.
function placeStakes(graph, race) {
  const places = [];
  for (let i = 0; i < race.lineups[0].seats; i++) {
    const out = placeOut(race, i);
    const outcome = (out && OUTCOMES[out.role]) || null;
    const to = out && outcome !== "out" ? destinationOf(graph, race, out) : null;
    const finishes = outcome === "out" ? finishesOf(graph, race, out) : null;
    const last = places[places.length - 1];
    if (last && last.outcome === outcome && last.to?.code === to?.code) {
      last.places.push(i + 1);
      if (finishes) last.finishes = { from: Math.min(last.finishes.from, finishes.from), to: Math.max(last.finishes.to, finishes.to) };
    } else places.push({ places: [i + 1], outcome, to, finishes });
  }
  return places;
}

// The places in the event a small final decides, as { from, to }: the ones after the final's.
function smallFinalStakes(graph, race) {
  const final = Object.values(graph.nodes).find((n) => n.parent === race.parent && n.side === "final" && !n.runsIf);
  const from = final.lineups[0].seats + 1;
  return { from, to: from + race.lineups[0].seats - 1 };
}

// What running a bracket race decides, for the board that shows it before it runs: `places`
// for a race, `final` for a final, `smallFinal` for a small final, the others null; `result` is what the
// result its pilots finish in is called, as in bracketView. Null for a race outside a bracket.
function stakesOf(graph, raceId) {
  const race = graph.nodes[raceId];
  const group = race && graph.nodes[race.parent];
  if (!group || !group.bracket) return null;
  const { result } = finishIn(graph, group.id);
  if (race.side === "final") return { places: null, final: finalStakes(graph, race), smallFinal: null, result };
  if (race.side === "small-final") return { places: null, final: null, smallFinal: smallFinalStakes(graph, race), result };
  return { places: placeStakes(graph, race), final: null, smallFinal: null, result };
}

// Every bracket in the format, in graph order.
function buildBrackets(graph, ev, order, identities = []) {
  return Object.values(graph.nodes)
    .filter((n) => n.type === "nodeGroup")
    .map((group) => bracketView(graph, group, ev, order, identities));
}

module.exports = { buildBrackets, stakesOf };
