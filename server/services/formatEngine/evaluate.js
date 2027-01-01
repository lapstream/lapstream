"use strict";

const { deal, dealOrder, mulberry32, hashString } = require("./deal");
const { handChangesOf } = require("./handChanges");
const { groupStatus, lineupOf } = require("./groupLineups");
const { ordinal, placesOf, rankGroup } = require("./groupRanking");
const { rankRuns } = require("./rank");
const { isDeciding } = require("./results");
const { stillToComeReader } = require("./stillToCome");

// A flow is the ordered list of seats travelling along one wire. Each seat is
// { p: pilotId or null, st: "final" | "prov" | "none", label, src, ... }; `src` is the node
// a seat is waiting on while it isn't final.
function flow(items) {
  let status = "prov";
  if (!items.length) status = "empty";
  else if (items.every((i) => i.st === "final")) status = "final";
  else if (items.every((i) => i.st === "none")) status = "none";
  return { items, status };
}

const EMPTY = flow([]);

// Each pilot's place in a ranking, as Combined points and Team standings read one: the order
// the pilots arrive in, top first, except that places a Standings node shared stay shared.
// Seats still waiting for a pilot have no place.
function placesIn(items) {
  const places = new Map();
  items.forEach((it, i) => {
    if (it.p && !places.has(it.p)) places.set(it.p, it.place ?? i + 1);
  });
  return places;
}

// Countback, for pilots level on points: more 1sts first, then more 2nds, and so on. Comparing
// each pilot's places sorted best first does exactly that; a ranking a pilot is missing from is
// the worst place there is.
function countback(a, b, rankingCount) {
  const sorted = (places) => [...Array(rankingCount).keys()].map((ri) => places[ri] ?? Infinity).sort((x, y) => x - y);
  const pa = sorted(a);
  const pb = sorted(b);
  for (let i = 0; i < rankingCount; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

// The session frame a node sits in, or null.
function frameOf(graph, nodeId) {
  return (graph.frames || []).find((f) => f.sessionId != null && (f.nodes || []).includes(nodeId)) || null;
}

// The ranking group behind a node, following reroutes, or null.
function groupBehind(nodes, nodeId) {
  const n = Object.prototype.hasOwnProperty.call(nodes, nodeId) ? nodes[nodeId] : null;
  if (!n) return null;
  if (n.type === "rankingGroup") return nodeId;
  if (n.type === "reroute") {
    const ref = ((n.ins || {}).in || [])[0];
    return ref ? groupBehind(nodes, ref.node) : null;
  }
  return null;
}

// The ranking groups a Pooled ranking pools, once each, in the order of its rankings.
function pooledSources(nodes, n) {
  const ids = (n.rankings || []).flatMap((ranking, ri) => ((n.ins || {})[`r${ri}`] || []).map((r) => groupBehind(nodes, r.node)));
  return [...new Set(ids.filter(Boolean))];
}

// Whether pooled ranking `n` is only for show: it goes to no more than a board, and each group it pools has its own ranking
// decide something. Pro and Sport qualifying pooled on a board is, while each fills its own finals.
const isForShow = (graph, n) => !isDeciding(graph, n.id) && pooledSources(graph.nodes, n).every((id) => isDeciding(graph, id));

// The Pooled ranking a group's races are pooled into, or null: the ranking a race in that
// group counts towards in the end.
function pooledInto(graph, groupId) {
  const nodes = graph.nodes || {};
  return Object.values(nodes).find((n) => n.type === "pooled" && pooledSources(nodes, n).includes(groupId) && !isForShow(graph, n)) || null;
}

// The group line-ups a draw fills, with the output that fills each.
function consumerLineups(graph, genId) {
  const found = [];
  Object.values(graph.nodes).forEach((n) => {
    if (n.type !== "rankingGroup") return;
    n.lineups.forEach((lu, li) => {
      const ref = ((n.ins || {})[`lu${li}`] || []).find((r) => r.node === genId);
      if (ref) found.push({ groupId: n.id, li, out: ref.out });
    });
  });
  return found;
}

// The group line-ups that one draw output fills on its own, as consumerLineups lists
// them: a line-up wired from two places takes its seats from neither.
function soleConsumers(graph, genId, out) {
  return consumerLineups(graph, genId).filter(({ groupId, li }) => {
    const refs = graph.nodes[groupId].ins[`lu${li}`];
    return refs.length === 1 && refs[0].out === out;
  });
}

// The ranking group a draw fills heat for heat -- a qualifying draw and its
// qualifying: line-up i of the one fed by output i of the other alone, with as many of each.
// Null when its line-ups go anywhere else, as finals seeding's go to a group per final.
function groupFilledBy(graph, draw) {
  return (
    Object.values(graph.nodes).find(
      (n) =>
        n.type === "rankingGroup" &&
        n.lineups.length === draw.lineups.length &&
        draw.lineups.every((lu, i) => {
          const refs = (n.ins || {})[`lu${i}`] || [];
          return refs.length === 1 && refs[0].node === draw.id && refs[0].out === lu.key;
        })
    ) || null
  );
}

// Whether a group's slot key is filled. Slot keys are "groupId:round:lineupIndex".
const slotKey = (groupId, round, lineupIndex) => `${groupId}:${round}:${lineupIndex}`;

// Runs as they ran: by round, then `seq`, the order their fills moved the marker. A slot none of
// whose fills moved it (a pinned race, a typed-in race with races after it) has no `seq`, and
// comes after the other runs of its round. Round first changes nothing for the rest: order only
// counts in a final (its opener, and the latest run), whose runs are its rounds, run in order.
function byRunOrder(a, b) {
  const roundOf = (run) => Number(run.key.split(":")[1]);
  const seqOf = (run) => (run.seq == null ? Number.MAX_SAFE_INTEGER : run.seq);
  return roundOf(a) - roundOf(b) || seqOf(a) - seqOf(b) || a.key.localeCompare(b.key);
}

// Whether every race of a group's round has run. `lus` are the group's evaluated line-ups: an
// empty one has no race.
const roundComplete = (group, round, runs, lus) => lus.every((l) => l.empty || Boolean((runs || {})[slotKey(group.id, round, l.li)]));

// An open (until stopped) session is closed once it has been stopped and its last round is
// complete, or stopped outright. Skipped heats in earlier rounds don't hold it open.
function openClosed(graph, group, state, lus) {
  const frame = frameOf(graph, group.id);
  const stop = frame ? (state.stops || {})[frame.id] : null;
  if (!stop) return false;
  if (stop.mode === "now" || stop.round < 1) return true;
  return roundComplete(group, stop.round, state.runs, lus);
}

// What a final's Ironman clause has come to, from its contender (ironmanOf in evaluate) and
// the final's ranking: { p, state: "on" | "won" | "off" }.
function ironmanState(contender, ranking) {
  let state = "off";
  if (ranking.some((r) => r.ironman)) state = "won";
  else if (contender.unbeaten && !contender.ran) state = "on";
  return { p: contender.p, state };
}

// An event with nobody entered.
const NOBODY = { pilotIds: [], disciplines: [{ key: "out", name: null, pilotIds: [] }], classes: [], classOf: {} };

// Evaluates every node of a format graph against the runtime state.
// state: { entered, runs, locks, acks, channels, stops, pinned, unslotted, slotRaces, dismissals, seed,
// teamOf, scoringLaps }, `entered` who is entered in the event (raceStore/entrants.js), `teamOf` mapping each pilot id to their team's and `scoringLaps` the
// event's scoring window, for a group that sets none; the checks alone read `unslotted`,
// `slotRaces` and `dismissals`, and channels.js alone `channels`. See docs/design/format-graph.md.
// Pilot ids arrive as the database's integers and are strings in here, because hand-edit pins
// key on them and JSON keys are strings; serialize.js turns them back.
// Returns per-node info, an `out(ref)` reader for any output, the ids of nodes caught in a loop, and who is `entered`.
function evaluate(graph, state = {}) {
  const nodes = graph.nodes || {};
  const info = {};
  const memo = {};
  const visiting = new Set();
  const errors = [];
  const runsByGroup = {};
  Object.entries(state.runs || {}).forEach(([key, run]) => {
    const groupId = key.slice(0, key.indexOf(":"));
    (runsByGroup[groupId] = runsByGroup[groupId] || []).push({ key, ...run });
  });
  const first = (refs) => (refs && refs[0]) || null;
  // A group's scoring window: its own, else the event's (`state.scoringLaps`).
  const windowOf = (group) => group.scoringLaps ?? state.scoringLaps;
  const entered = state.entered || NOBODY;

  function out(ref) {
    if (!ref) return EMPTY;
    const key = `${ref.node}|${ref.out}`;
    if (memo[key]) return memo[key];
    const n = nodes[ref.node];
    if (!n) return EMPTY;
    const nodeInfo = node(n);
    const f = (nodeInfo.outs && nodeInfo.outs[ref.out]) || EMPTY;
    if (!nodeInfo.loop) memo[key] = f;
    return f;
  }

  function node(n) {
    if (info[n.id]) return info[n.id];
    if (visiting.has(n.id)) {
      errors.push(n.id);
      return { loop: true, outs: {} };
    }
    visiting.add(n.id);
    let result;
    try {
      result = (EVAL[n.type] || (() => ({ outs: {} })))(n);
    } finally {
      visiting.delete(n.id);
    }
    info[n.id] = result;
    return result;
  }

  const stillToCome = stillToComeReader(nodes, node);

  // The rankings Combined points and a Pooled ranking read: what arrives on each, and whether it
  // is final yet.
  function rankingsIn(n) {
    return (n.rankings || []).map((spec, ri) => {
      const items = [];
      ((n.ins || {})[`r${ri}`] || []).forEach((r) => out(r).items.forEach((it) => items.push(it)));
      return { spec, ri, items, status: flow(items).status };
    });
  }

  // MultiGP's Ironman clause (7.9.2) for a final that has it: the top qualifier (seed 1 of
  // the bracket's seeding) wins the event by winning the final's first race, if they have won
  // every bracket race they flew to get there. Whether they still have, and whether the final
  // has started. Null until the seeding is known.
  function ironmanOf(spec, finalRuns) {
    const seeding = Object.prototype.hasOwnProperty.call(nodes, spec.seedFrom) ? nodes[spec.seedFrom] : null;
    const top = seeding ? out(first(seeding.ins && seeding.ins.in)).items[0] : null;
    if (!top || !top.p || top.st !== "final") return null;
    const unbeaten = spec.races.every((id) => {
      const race = Object.prototype.hasOwnProperty.call(nodes, id) ? node(nodes[id]) : null;
      if (!race || race.status !== "final" || !race.ranking.some((r) => r.p === top.p && r.runs)) return true;
      return race.ranking[0].p === top.p;
    });
    return { p: top.p, unbeaten, ran: finalRuns.length > 0 };
  }

  const EVAL = {
    entrants(n) {
      return { outs: Object.fromEntries(entered.disciplines.map(({ key, pilotIds }) => [key, flow(pilotIds.map((id) => ({ p: String(id), st: "final", src: n.id })))])) };
    },

    reroute(n) {
      return { outs: { out: out(first(n.ins && n.ins.in)) } };
    },

    board(n) {
      return { input: out(first(n.ins && n.ins.in)), outs: {} };
    },

    // Inside a node group: what is wired into the group comes out of its Group Input, and what
    // is wired into its Group Output comes out of the group (nodeGroups.js).
    groupInput(n) {
      const group = Object.prototype.hasOwnProperty.call(nodes, n.parent) ? nodes[n.parent] : null;
      return { outs: { seeds: out(first(group && group.ins && group.ins.in)) } };
    },
    groupOutput() {
      return { outs: {} };
    },
    nodeGroup(n) {
      const output = Object.values(nodes).find((m) => m.type === "groupOutput" && m.parent === n.id);
      const outs = {};
      ["places", "rest"].forEach((key) => {
        outs[key] = flow((((output && output.ins) || {})[key] || []).flatMap((r) => out(r).items));
      });
      return { outs };
    },

    // Passes on input `a` once the race `decidedBy` names is known to run (its `runsIf` came
    // true), and `b` otherwise: a grand final's result, or its reset's when there is one.
    switch(n) {
      const decider = Object.prototype.hasOwnProperty.call(nodes, n.decidedBy) ? node(nodes[n.decidedBy]) : null;
      const cond = decider ? decider.cond : null;
      return { cond, outs: { out: out(first(n.ins && (cond === "yes" ? n.ins.a : n.ins.b))) } };
    },

    // Deals by the seeding, around pilots placed or withdrawn by hand, and once under way without moving anyone (lateEntries.js). Hand edits are kept as
    // "this pilot goes in that line-up", so they survive a new ranking.
    draw(n) {
      const inRef = first(n.ins && n.ins.in);
      const inFlow = out(inRef);
      const input = inFlow.items;
      const changes = handChangesOf(state.handChanges, n.id);
      const { pins, withdrawn, sinceDealt: since, undealt } = changes;
      const isLate = (p) => since[p]?.seat === null;
      const keys = n.lineups.map((lu) => lu.key);
      const idxOf = {};
      input.forEach((it, i) => {
        if (it.p) idxOf[it.p] = i;
      });
      const mkItem = (idx, extra) => {
        const it = input[idx];
        const base = { label: !it.p && it.label ? it.label : `#${idx + 1}`, rank: idx + 1, m: it.m };
        const item = it.p
          ? { ...base, p: it.p, st: it.st, src: it.st === "final" ? n.id : it.src }
          : { ...base, p: null, st: "none", src: it.src || (inRef && inRef.node) };
        return extra ? { ...item, ...extra } : item;
      };
      const pinnedTo = (key) =>
        Object.keys(pins).filter((p) => pins[p] === key && keys.includes(key) && idxOf[p] !== undefined && !withdrawn.includes(p));
      const mkPinned = (p) => mkItem(idxOf[p], { hand: true, ...(isLate(p) && { late: true }) });
      const mkUnplaced = (idx) => {
        const { p } = input[idx];
        if (withdrawn.includes(p)) return mkItem(idx, { withdrawn: true });
        return mkItem(idx, isLate(p) ? { late: true } : null);
      };
      const seated = (dealt, order) => dealt.filter((j) => order[j] !== null).map((j) => mkItem(order[j]));
      const lists = {};
      let rest;
      if (n.seeding === "seeds") {
        // A rule-book bracket's first round: each line-up names its seeds, in seat order. A
        // seed past the end of the ranking is an empty seat, as the rule books allow.
        const used = new Set();
        n.lineups.forEach((lu) => {
          lists[lu.key] = (lu.seeds || [])
            .filter((seed) => seed <= input.length)
            .map((seed) => {
              used.add(seed - 1);
              return mkItem(seed - 1);
            });
        });
        rest = input.map((it, i) => i).filter((i) => !used.has(i)).map((i) => mkItem(i));
      } else if (n.seeding === "hand") {
        const placed = new Set();
        n.lineups.forEach((lu) => {
          const here = pinnedTo(lu.key);
          here.forEach((p) => placed.add(p));
          lists[lu.key] = here.map(mkPinned);
        });
        rest = input
          .map((it, i) => i)
          .filter((i) => input[i].p && !placed.has(input[i].p))
          .map(mkUnplaced);
      } else {
        const order = dealOrder(changes, input);
        const outOfDeal = input.map((it, i) => i).filter((i) => input[i].p && (withdrawn.includes(input[i].p) || (isLate(input[i].p) && !pins[input[i].p])));
        // Those in a line-up by hand when the deal was settled, who have its seats whether or not they are in them now. One
        // moved since is seated on top of the deal: taking a seat from it would move someone else on.
        const keptIn = (key) => Object.keys(since).filter((p) => since[p].seat === key);
        const byHand = n.lineups.map(({ key }) => pinnedTo(key).filter((p) => !since[p]).length + keptIn(key).length);
        const capacities = n.lineups.map((lu, li) => (undealt.includes(lu.key) ? 0 : Math.max(0, lu.seats - byHand[li])));
        const dealt = deal(n.seeding, order.length, capacities, mulberry32(hashString(`${state.seed || 0}:${n.id}`)), { fill: n.fill, held: byHand });
        n.lineups.forEach((lu, li) => {
          const back = keptIn(lu.key).filter((p) => idxOf[p] !== undefined && !pins[p] && !withdrawn.includes(p));
          const seats = seated(dealt.outs[li], order).concat(back.map((p) => mkItem(idxOf[p])), pinnedTo(lu.key).map(mkPinned));
          if (n.seeding === "inorder") seats.sort((a, b) => a.rank - b.rank);
          lists[lu.key] = seats;
        });
        rest = seated(dealt.rest, order).concat(outOfDeal.map(mkUnplaced));
      }
      const outs = { rest: flow(rest) };
      Object.keys(lists).forEach((key) => {
        outs[key] = flow(lists[key]);
      });
      return { outs, inStatus: inFlow.status, toCome: inRef ? [...stillToCome(inRef)] : [], edits: [...Object.keys(pins), ...withdrawn].filter((p) => idxOf[p] !== undefined).length };
    },

    // A group's line-ups come from its inputs until locked. A lock is a snapshot; if the pilots
    // arriving later differ, the line-up reports the change instead of taking it.
    // A group with `runsIf` only runs if the winner of the group it names came from the output
    // it names -- a grand-final reset, needed only if the losers-bracket pilot won. Until that
    // group is final, `cond` is "pending"; then "yes" or "no", and a "no" group is skipped.
    rankingGroup(n) {
      let cond = null;
      if (n.runsIf) {
        const decider = Object.prototype.hasOwnProperty.call(nodes, n.runsIf.winnerOf) ? node(nodes[n.runsIf.winnerOf]) : null;
        if (decider && decider.status === "skip") cond = "no";
        else if (!decider || decider.status !== "final") cond = "pending";
        else {
          const winner = decider.ranking[0] && decider.ranking[0].p;
          cond = out(n.runsIf.cameFrom).items.some((i) => i.p === winner) ? "yes" : "no";
        }
      }
      const locks = (state.locks || {})[n.id] || {};
      const lus = n.lineups.map((lu, li) => {
        const refs = (n.ins || {})[`lu${li}`] || [];
        const lineup = lineupOf(n, li, {
          up: refs.flatMap((r) => out(r).items.map((it) => ({ ...it }))),
          lock: locks[li],
          kept: (state.acks || {})[`${n.id}:${li}`],
          toCome: [...new Set(refs.flatMap((r) => [...stillToCome(r)]))],
        });
        return { ...lineup, runnable: lineup.ready && cond !== "no" && cond !== "pending", refs: refs.length };
      });
      const runs = (runsByGroup[n.id] || []).slice().sort(byRunOrder);
      const contender = n.ironman ? ironmanOf(n.ironman, runs) : null;
      const ranking = rankGroup({ ...n, scoringLaps: windowOf(n) }, lus, runs, contender && contender.unbeaten ? contender.p : null);
      const ironman = contender && ironmanState(contender, ranking);
      const closed = () => openClosed(graph, n, state, lus);
      if (n.rankByLineup) lus.forEach((l) => Object.assign(l, { status: groupStatus(n, { cond, lus: [l], runs: l.runs, ranking: l.ranking }, closed) }));
      const status = groupStatus(n, { cond, lus, runs, ranking }, closed);
      const places = status === "skip" ? [] : placesOf(n, lus, ranking, status);
      const outs = {};
      (n.outs || []).forEach((o) => {
        outs[o.key] = flow(places.slice(o.from || 0, o.to ?? undefined));
      });
      return { lus, runs, ranking, status, outs, cond, ironman };
    },

    // Stacks rankings into places, top tier first. Tiers marked `elim` hold pilots knocked out at
    // the same stage, placed by the node's rule: `tie` shares the tier's first place; `seed`
    // orders them by the ranking wired into its `qualifying` input;
    // `position` by their place in the race they went out in, then that ranking. Pilots level
    // on every criterion there is share a place rather than being split by something made up.
    // FAI and MultiGP brackets each use what their rule book says (formatEngine/brackets.js).
    standings(n) {
      const seedRank = {};
      out(first(n.ins && n.ins.qualifying)).items.forEach((it, i) => {
        if (it.p) seedRank[it.p] = i + 1;
      });
      let start = 1;
      const tiers = [];
      const all = [];
      (n.tiers || []).forEach((tier, ti) => {
        const items = [];
        ((n.ins || {})[`t${ti}`] || []).forEach((r) => out(r).items.forEach((it) => items.push({ ...it })));
        const entry = { tier, ti, items, start, end: start + items.length - 1 };
        start += items.length;
        const known = items.length && items.every((i) => i.p && i.st !== "none");
        if (tier.elim && known) {
          const seedOf = (i) => seedRank[i.p] ?? Infinity;
          const posOf = (i) => i.pos ?? Infinity;
          const keyOf = { tie: () => [], seed: (i) => [seedOf(i)], position: (i) => [posOf(i), seedOf(i)] }[n.rule];
          const compare = (a, b) => keyOf(a).reduce((d, k, j) => d || (k === keyOf(b)[j] ? 0 : k < keyOf(b)[j] ? -1 : 1), 0);
          items.sort(compare);
          items.forEach((it) => {
            const level = items.filter((o) => compare(o, it) === 0);
            it.place = entry.start + items.indexOf(level[0]);
            it.tied = level.length > 1;
          });
        } else {
          items.forEach((it, i) => {
            it.place = entry.start + i;
            it.tied = false;
          });
        }
        // A group's line-ups ranked one after another are each a block of the tier, under their own names.
        items.forEach((it) => {
          it.tier = (!tier.elim && it.lineup) || tier.label;
        });
        tiers.push(entry);
        all.push(...items);
      });
      return { tiers, seedRank, outs: { out: flow(all) } };
    },

    // Adds up points across rankings: each ranking gives points for its places on its own scale,
    // and a pilot's total is the sum. Ties go to countback, then to the better place in the
    // latest ranking; pilots level on all of it share a place. The totals are final once every
    // ranking is. Seats still waiting for a pilot stay as seats at the foot, as many as the
    // longest ranking is short of pilots, so the count of pilots holds.
    points(n) {
      const inputs = rankingsIn(n);
      const tally = new Map();
      inputs.forEach(({ spec, ri, items }) => {
        placesIn(items).forEach((place, p) => {
          if (!tally.has(p)) tally.set(p, { p, group: n.id, kind: "points", pts: 0, runs: 0, laps: 0, time: 0, best: null, bestLap: null, places: [] });
          const t = tally.get(p);
          t.pts += (spec.points || [])[place - 1] || 0;
          t.runs += 1;
          t.places[ri] = place;
        });
      });
      const latestFirst = (a, b) => {
        for (let ri = inputs.length - 1; ri >= 0; ri--) {
          const d = (a.places[ri] ?? Infinity) - (b.places[ri] ?? Infinity);
          if (d) return d;
        }
        return 0;
      };
      const compare = (a, b) => b.pts - a.pts || countback(a.places, b.places, inputs.length) || latestFirst(a, b);
      const ranking = [...tally.values()].sort(compare);
      const st = inputs.length && inputs.every((r) => r.status === "final") ? "final" : "prov";
      const items = ranking.map((m, i) => {
        const level = ranking.findIndex((o) => compare(o, m) === 0);
        const tied = ranking.some((o) => o !== m && compare(o, m) === 0);
        return { p: m.p, st, src: n.id, pos: i + 1, place: level + 1, tied, m, label: `${n.title} · ${ordinal(i + 1)}` };
      });
      const longest = Math.max(0, ...inputs.map((r) => r.items.length));
      for (let i = items.length; i < longest; i++) items.push({ p: null, st: "none", src: n.id, pos: i + 1, label: `${n.title} · ${ordinal(i + 1)}` });
      return { inputs, ranking, outs: { out: flow(items) } };
    },

    // The races of several ranking groups ranked as one group would rank them: their runs pooled
    // and combined by this node's rule, on the scoring of the first (the checks flag groups that
    // score differently, whose times would not compare). For qualifying split across sessions,
    // so a pilot's best run counts wherever it was flown. It ranks the pilots arriving on its
    // rankings, and only their runs, so a cut of a group brings just its pilots. Final once every
    // ranking is; until any race is flown, seats waiting for their pilots, as a group's are. Its
    // places are named by the first group's code ("Q · 1st"): it is that ranking, carried on.
    pooled(n) {
      const inputs = rankingsIn(n);
      const sources = pooledSources(nodes, n);
      const pilots = [];
      inputs.forEach((r) =>
        r.items.forEach((it) => {
          if (it.p && !pilots.includes(it.p)) pilots.push(it.p);
        })
      );
      const runs = sources
        .flatMap((id) => node(nodes[id]).runs || [])
        .map((run) => ({ ...run, entries: run.entries.filter((e) => pilots.includes(String(e.pilotId))) }))
        .sort(byRunOrder);
      const scoring = sources.length ? nodes[sources[0]] : {};
      const tag = scoring.code || scoring.title || n.title;
      const rules = { id: n.id, combine: n.combine, points: n.points, rankingMode: scoring.rankingMode, raceDistance: scoring.raceDistance, scoringLaps: windowOf(scoring) };
      const ranking = rankRuns(rules, pilots, runs);
      let status = "none";
      if (runs.length) status = inputs.length && inputs.every((r) => r.status === "final") ? "final" : "prov";
      const items =
        status === "none"
          ? [...Array(Math.max(0, ...inputs.map((r) => r.items.length))).keys()].map((i) => ({ p: null, st: "none", label: `${tag} · ${ordinal(i + 1)}`, src: n.id, pos: i + 1 }))
          : ranking.map((r, i) => ({ p: r.p, st: status, src: n.id, pos: i + 1, m: r, label: `${tag} · ${ordinal(i + 1)}` }));
      return { inputs, sources, ranking, status, outs: { out: flow(items) } };
    },

    // Splits a ranking by class, keeping its order: pilots in the node's classes go to `match`,
    // everyone else to `rest`. Each side is a ranking of its own, so the places the pilots
    // carried in the whole field are dropped. A seat still waiting for its pilot can't be
    // split, so it waits here (`held`) and goes to neither side until it is known.
    classFilter(n) {
      const input = out(first(n.ins && n.ins.in));
      const wanted = new Set(n.classes || []);
      const match = [];
      const rest = [];
      let held = 0;
      input.items.forEach((it) => {
        if (!it.p) {
          held += 1;
          return;
        }
        const seat = { ...it };
        ["place", "tied", "pos", "tier"].forEach((key) => delete seat[key]);
        (wanted.has(entered.classOf[it.p]) ? match : rest).push(seat);
      });
      return { held, outs: { match: flow(match), rest: flow(rest) } };
    },

    // Ranks teams from a ranking of pilots, on each team's best `counting` pilots (every one
    // of them when it is blank): the lowest sum of their places, or the most points on the
    // node's scale. Scored on places, a team short of that many pilots ranks below every full
    // team, and among the short ones more pilots rank higher; on points a short team simply
    // has fewer. Ties go to the team's best pilot, then the teams share the place. A pilot's
    // team is the pilot's own (`state.teamOf`), and a pilot with none counts for nobody. It
    // passes no pilots on: the teams are a board of their own.
    teamStandings(n) {
      const input = out(first(n.ins && n.ins.in));
      const teamOf = state.teamOf || {};
      const onPoints = n.scoring === "points";
      const byTeam = new Map();
      let unteamed = 0;
      placesIn(input.items).forEach((place, p) => {
        const team = teamOf[p];
        if (team == null) {
          unteamed += 1;
          return;
        }
        if (!byTeam.has(team)) byTeam.set(team, []);
        byTeam.get(team).push({ p, place, points: (n.points || [])[place - 1] || 0 });
      });
      const teams = [...byTeam.entries()].map(([team, pilots]) => {
        pilots.sort((a, b) => a.place - b.place);
        const counted = n.counting ? pilots.slice(0, n.counting) : pilots;
        counted.forEach((c) => {
          c.counts = true;
        });
        return {
          team,
          pilots,
          total: counted.reduce((sum, c) => sum + (onPoints ? c.points : c.place), 0),
          counted: counted.length,
          complete: !n.counting || counted.length >= n.counting,
          best: pilots[0].place,
        };
      });
      const compare = onPoints
        ? (a, b) => b.total - a.total || a.best - b.best
        : (a, b) => b.complete - a.complete || b.counted - a.counted || a.total - b.total || a.best - b.best;
      teams.sort(compare);
      teams.forEach((t) => {
        t.place = teams.findIndex((o) => compare(o, t) === 0) + 1;
        t.tied = teams.some((o) => o !== t && compare(o, t) === 0);
      });
      return { input, status: input.status, teams, unteamed, outs: {} };
    },
  };

  Object.values(nodes).forEach((n) => node(n));
  return { info, out, errors, entered };
}

module.exports = { NOBODY, evaluate, slotKey, roundComplete, consumerLineups, soleConsumers, groupFilledBy, groupBehind, isForShow, pooledSources, pooledInto };
