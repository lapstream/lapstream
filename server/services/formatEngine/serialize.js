"use strict";

const { consumerLineups, groupFilledBy } = require("./evaluate");
const { channelOfSeat } = require("./raceRules");
const { lineupChangeSlot } = require("./checks");

// The engine keys pilots by string; everything outside it uses the database's integer ids.
const pilotIdOf = (p) => (p ? Number(p) : null);

// A seat as the admin page and overlays read it. Pilot names come from the pilots list, not
// from here, so a rename shows everywhere at once.
function seatView(s) {
  return {
    pilotId: pilotIdOf(s.p),
    state: s.st,
    label: s.label || null,
    locked: Boolean(s.locked),
    hand: Boolean(s.hand),
    withdrawn: Boolean(s.withdrawn),
    rank: s.rank ?? null,
    position: s.pos ?? null,
    place: s.place ?? null,
    tied: Boolean(s.tied),
  };
}

const flowView = (f) => ({ status: f.status, seats: f.items.map(seatView) });

// Team standings as the Format page and the team board read them: each team's place, total
// and pilots, best first, with the pilots that count marked and how many there are.
function teamsView(info) {
  return {
    status: info.status,
    unteamed: info.unteamed,
    rows: info.teams.map((t) => ({
      teamId: t.team,
      place: t.place,
      tied: t.tied,
      total: t.total,
      complete: t.complete,
      counted: t.counted,
      pilots: t.pilots.map((c) => ({ pilotId: pilotIdOf(c.p), place: c.place, points: c.points, counts: Boolean(c.counts) })),
    })),
  };
}

// Whether some of a node's pilots are still waiting at a class filter, however far back. How many
// will arrive isn't known until they pass it, so a count of its seats would read too low.
function waitsAtFilter(graph, ev, id, seen = new Set()) {
  const n = graph.nodes[id];
  if (!n || seen.has(id)) return false;
  seen.add(id);
  if (n.type === "classFilter" && (ev.info[id] || {}).held > 0) return true;
  // A bracket's Group input takes what is wired into the bracket.
  const inputs = n.type === "groupInput" ? (graph.nodes[n.parent] || {}).ins : n.ins;
  return Object.values(inputs || {}).flat().some((r) => waitsAtFilter(graph, ev, r.node, seen));
}

// Where a group is in its life, worked out here so no page has to derive it.
function groupState(n, info, slots, order) {
  if (info.status === "skip") return "not-needed";
  const done = slots.filter((s) => s.state === "done").length;
  const planned = slots.filter((s) => s.state !== "unused").length;
  if (n.repeats === "open") {
    if (info.status === "final") return "done";
    return done ? "running" : "not-started";
  }
  if (planned && done === planned) return "done";
  if (order.next && order.next.group === n.id) return "next";
  if (done) return "running";
  if (info.lus.some((l) => l.conflict)) return "conflict";
  if (info.lus.every((l) => l.runnable)) return "ready";
  if (info.lus.every((l) => l.prov || l.runnable)) return "provisional";
  return "waiting";
}

// A ranking as the admin page reads it, a group's or a Pooled ranking's.
function rankingView(ranking) {
  return ranking.map((r) => ({
    pilotId: pilotIdOf(r.p),
    points: r.pts,
    laps: r.laps,
    timeMs: r.time,
    bestMs: r.best,
    bestLapMs: r.bestLap,
    runs: r.runs,
    achieved: r.achieved,
    position: r.pos,
    wins: r.wins,
    positionSum: r.positionSum,
  }));
}

// A JSON view of one evaluation: every node's state and seats, the running order and the checks.
function serializeEvaluation(graph, { ev, order, checks }) {
  const nodes = {};
  Object.values(graph.nodes || {}).forEach((n) => {
    const info = ev.info[n.id] || {};
    const view = { type: n.type };
    if (info.outs) view.outputs = Object.fromEntries(Object.entries(info.outs).map(([key, f]) => [key, flowView(f)]));
    if (n.type === "rankingGroup" && info.lus) {
      const slots = order.slots.filter((s) => s.group === n.id);
      const unknown = waitsAtFilter(graph, ev, n.id);
      view.status = info.status;
      view.state = groupState(n, info, slots, order);
      view.runsDone = slots.filter((s) => s.state === "done").length;
      view.runsPlanned = slots.filter((s) => s.state !== "unused" && s.state !== "not-needed").length;
      view.condition = info.cond || null;
      if (info.ironman) view.ironman = { pilotId: pilotIdOf(info.ironman.p), state: info.ironman.state };
      view.lineups = info.lus.map((l) => ({
        seats: l.seats.map((s, i) => ({ ...seatView(s), frequencyMhz: channelOfSeat(n, i) })),
        pilotCount: unknown && !l.lock ? null : l.seats.length,
        locked: l.lock,
        runnable: l.runnable,
        provisional: l.prov,
        overflow: l.overflow,
        waitingOn: l.waitingOn,
        // The change since it was locked, and the race on Race control where it is settled.
        conflict: l.conflict && { added: l.conflict.added.map(pilotIdOf), removed: l.conflict.removed.map(pilotIdOf), slot: lineupChangeSlot(order, n.id, l.li) },
        // Raced in any of its slots: then it stays as it is, and only keeping it settles a change.
        raced: slots.some((s) => s.li === l.li && s.state === "done"),
      }));
      view.ranking = rankingView(info.ranking);
    }
    if (n.type === "pooled" && info.ranking) {
      view.status = info.status;
      view.sources = info.sources;
      view.inputs = info.inputs.map((input) => ({ label: input.spec.label, status: input.status }));
      view.ranking = rankingView(info.ranking);
    }
    if (n.type === "draw") {
      view.inputStatus = info.inStatus;
      view.edits = info.edits || 0;
      view.feeds = consumerLineups(graph, n.id).map(({ groupId, li, out }) => ({ out, group: groupId, lineup: li }));
      view.fills = (groupFilledBy(graph, n) || {}).id || null;
      const unknown = waitsAtFilter(graph, ev, n.id);
      view.pilotCounts = Object.fromEntries(Object.entries(info.outs).map(([key, f]) => [key, unknown ? null : f.items.length]));
    }
    if (n.type === "standings" && info.tiers) {
      view.tiers = info.tiers.map((tier) => ({ label: tier.tier.label, start: tier.start, end: tier.end, seats: tier.items.map(seatView) }));
    }
    if (n.type === "points" && info.ranking) {
      view.inputs = info.inputs.map((input) => ({ label: input.spec.label, status: input.status }));
      view.ranking = info.outs.out.items
        .filter((it) => it.p)
        .map((it) => ({ pilotId: pilotIdOf(it.p), state: it.st, points: it.m.pts, place: it.place, tied: it.tied, places: info.inputs.map((input, ri) => it.m.places[ri] ?? null) }));
    }
    if (n.type === "board" && info.input) view.board = { name: n.name, ...flowView(info.input) };
    if (n.type === "teamStandings" && info.teams) view.teams = teamsView(info);
    if (n.type === "classFilter") view.held = info.held || 0;
    // How many entrants each class has, for the canvas and the filter's settings.
    if (n.type === "entrants") {
      view.classCounts = {};
      Object.values(n.classes || {}).forEach((name) => {
        view.classCounts[name] = (view.classCounts[name] || 0) + 1;
      });
    }
    if (n.type === "switch") view.condition = info.cond || null;
    // A node group's races, counted here so the canvas can say how far its bracket has got.
    if (n.type === "nodeGroup") {
      const slots = order.slots.filter((s) => graph.nodes[s.group] && graph.nodes[s.group].parent === n.id);
      view.racesDone = slots.filter((s) => s.state === "done").length;
      view.racesPlanned = slots.filter((s) => !["unused", "not-needed"].includes(s.state)).length;
      view.next = order.next && slots.includes(order.next) ? order.next.code : null;
    }
    nodes[n.id] = view;
  });
  // The codes of the checks about each slot, for the marks on its chip.
  const marks = new Map();
  checks.filter((c) => c.slot).forEach((c) => marks.set(c.slot, [...new Set([...(marks.get(c.slot) || []), c.code])]));
  const slotView = (s) => ({
    id: s.id,
    frame: s.frame,
    group: s.group,
    lineup: s.li,
    code: s.code,
    round: s.round,
    label: s.label,
    name: s.name,
    fullName: s.fullName,
    state: s.state,
    runnable: s.runnable,
    heatId: s.heatId ?? null,
    checks: marks.get(s.id) || [],
  });
  const blocked = order.blocked;
  const blockedLineup = blocked && ev.info[blocked.group] && ev.info[blocked.group].lus[blocked.li];
  return {
    nodes,
    runningOrder: {
      slots: order.slots.map(slotView),
      next: order.next ? order.next.id : null,
      blocked: blocked ? { slot: blocked.id, waitingOn: blockedLineup ? blockedLineup.waitingOn : [] } : null,
      repeats: order.repeats,
    },
    checks,
  };
}

module.exports = { serializeEvaluation, teamsView };
