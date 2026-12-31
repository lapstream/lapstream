"use strict";

const { consumerLineups, groupFilledBy } = require("./evaluate");
const { carriesRanking } = require("./channels");
const { lineupChangeSlot } = require("./checks");
const { madeBy, lineupsStay } = require("./fitLineups");
const { countUnknown } = require("./stillToCome");
const { turnLabels } = require("./turnViews");
const { entrantsWires } = require("../disciplines");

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
    late: Boolean(s.late),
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

// How many of some slots have raced or still can.
const plannedOf = (slots) => slots.filter((s) => s.state !== "unused" && s.state !== "not-needed").length;

// Where a group is in its life, worked out here so no page has to derive it.
function groupState(n, info, slots, order) {
  if (info.status === "skip") return "not-needed";
  const done = slots.filter((s) => s.state === "done").length;
  const planned = plannedOf(slots);
  if (n.repeats === "open") {
    if (info.status === "final") return "done";
    return done ? "running" : "not-started";
  }
  if (planned && done === planned) return "done";
  if (order.next && order.next.group === n.id) return "next";
  if (done) return "running";
  if (info.lus.some((l) => l.conflict)) return "conflict";
  const racing = info.lus.filter((l) => !l.empty);
  if (racing.every((l) => l.runnable)) return "ready";
  if (racing.every((l) => l.prov || l.runnable)) return "provisional";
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
    lineup: r.lineup ?? null,
  }));
}

// A Standings node's tiers as the admin page reads them. A tier fed by line-ups ranked one after
// another is a tier for each, as `it.tier` names them.
function tiersView(tiers) {
  return tiers.flatMap(({ tier, items, start, end }) => {
    const labels = [...new Set(items.map((it) => it.tier))];
    if (!labels.length) return [{ label: tier.label, start, end, seats: [] }];
    return labels.map((label) => {
      const own = items.filter((it) => it.tier === label);
      const from = start + items.indexOf(own[0]);
      return { label, start: from, end: from + own.length - 1, seats: own.map(seatView) };
    });
  });
}

// A JSON view of one evaluation: every node's state and seats, the running order and the checks.
function serializeEvaluation(graph, { ev, order, raceRules, channels, checks, state = {} }) {
  const nodes = {};
  Object.values(graph.nodes || {}).forEach((n) => {
    const info = ev.info[n.id] || {};
    const view = { type: n.type };
    if (raceRules[n.id]) view.eventRaceRules = raceRules[n.id].fromEvent;
    if (info.outs) view.outputs = Object.fromEntries(Object.entries(info.outs).map(([key, f]) => [key, flowView(f)]));
    if (n.type === "rankingGroup" && info.lus) {
      const slots = order.slots.filter((s) => s.group === n.id);
      view.status = info.status;
      view.state = groupState(n, info, slots, order);
      view.runsDone = slots.filter((s) => s.state === "done").length;
      view.runsPlanned = plannedOf(slots);
      view.condition = info.cond || null;
      view.madeBy = madeBy(graph, n)?.id ?? null;
      view.channelsMhz = raceRules[n.id].rules.channelsMhz;
      if (info.ironman) view.ironman = { pilotId: pilotIdOf(info.ironman.p), state: info.ironman.state };
      view.lineups = info.lus.map((l) => ({
        seats: l.seats.map((s, i) => ({ ...seatView(s), frequencyMhz: channels[n.id][l.li][i] })),
        pilotCount: countUnknown(l.toCome) ? null : l.seats.length,
        empty: l.empty,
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
      view.madeBy = madeBy(graph, n)?.id ?? null;
      view.lineupsStay = lineupsStay(graph, ev, n.id);
      // Whether a pilot moved by hand leaves everyone else where they are, as savePlacing (formatService.js) does.
      view.othersStay = view.lineupsStay && !carriesRanking(graph.nodes, n.ins?.in?.[0]);
      const unknown = countUnknown(info.toCome);
      view.pilotCounts = Object.fromEntries(Object.entries(info.outs).map(([key, f]) => [key, unknown ? null : f.items.length]));
    }
    if (n.type === "standings" && info.tiers) {
      view.tiers = tiersView(info.tiers);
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
      const given = Object.values(ev.entered.classOf);
      // The disciplines with no races yet, by key, each of which can start from a format of its own.
      const wired = new Set(entrantsWires(graph).map((ref) => ref.out));
      view.unstarted = ev.entered.disciplines.filter(({ key }) => !wired.has(key)).map(({ key }) => key);
      view.classCounts = Object.fromEntries(ev.entered.classes.map((name) => [name, given.filter((other) => other === name).length]));
    }
    if (n.type === "switch") view.condition = info.cond || null;
    // A node group's races, counted here so the canvas can say how far its bracket has got.
    if (n.type === "nodeGroup") {
      const slots = order.slots.filter((s) => graph.nodes[s.group] && graph.nodes[s.group].parent === n.id);
      view.racesDone = slots.filter((s) => s.state === "done").length;
      view.racesPlanned = plannedOf(slots);
      view.next = order.next && slots.includes(order.next) ? order.next.code : null;
    }
    nodes[n.id] = view;
  });
  // The codes of the checks about each slot, for the marks on its chip.
  const marks = new Map();
  checks.filter((c) => c.slot).forEach((c) => marks.set(c.slot, [...new Set([...(marks.get(c.slot) || []), c.code])]));
  const inTurns = turnLabels(graph, order.slots, state.sessionNames);
  const slotView = (s) => ({
    id: s.id,
    frame: s.frame,
    group: s.group,
    lineup: s.li,
    code: s.code,
    round: s.round,
    label: s.label,
    inTurns: inTurns.get(s.id) ?? null,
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
