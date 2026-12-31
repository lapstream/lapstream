"use strict";

const { groupBehind, pooledSources } = require("./evaluate");
const { changedInto, flownBefore } = require("./lateEntries");
const { raceNameOf } = require("../raceNames");

// The states of a slot that won't run any more.
const OVER = new Set(["done", "unused", "not-needed"]);

// The race where a change to a locked line-up is settled, on Race control: the first of the
// line-up's slots still to run, else, with none left, its last. Null for a line-up in no session.
function lineupChangeSlot(order, groupId, li) {
  const own = order.slots.filter((sl) => sl.group === groupId && sl.li === li);
  return (own.find((sl) => !OVER.has(sl.state)) || own[own.length - 1])?.id ?? null;
}

// Nodes that show pilots and pass none on: a board, and the teams ranked from them.
const PUBLISHERS = new Set(["board", "teamStandings"]);
// Nodes that read pilots without racing them. Combined points re-ranks pilots who are placed
// by other routes too, so feeding it a ranking that also seeds a race is no fork, and its own
// output need not go anywhere.
const READERS = new Set([...PUBLISHERS, "points"]);
// A Pooled ranking reads pilots without racing them too, but what it ranks goes on to be raced,
// so its own output is checked like a group's.
const POOLS = new Set([...READERS, "pooled"]);

// A node's wires that carry pilots. A qualifying ranking is only read, to split places, so it
// takes nobody onward and feeds no race.
const carrying = (n) =>
  Object.entries(n.ins || {})
    .filter(([key]) => key !== "qualifying")
    .flatMap(([, refs]) => refs || []);

// What to say of a line-up with nobody in it: { level, text }, or null while there is nothing to do
// but wait. Its race is left out of the running order only once nobody can arrive.
function emptyCheck(lineup) {
  if (lineup.empty && !lineup.refs) return { level: "warn", text: " has nothing wired into it, so it won't run." };
  if (lineup.empty) return { level: "info", text: ": no pilots arrive, so it won't run." };
  return lineup.toCome.includes("placing") ? { level: "warn", text: ": no pilots are placed yet." } : null;
}

// Every node `start` leads to, `start` included, following `next` from node to node.
function reach(start, next) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    (next(queue.shift()) || []).forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      queue.push(id);
    });
  }
  return seen;
}

// What a group's line-up is called in a check: by its own name when it is ranked on its own, as a
// final is, else as one of its group's.
const lineupName = (graph, n, li) => (n.rankByLineup ? n.lineups[li].label : `${nameOf(graph, n.id)}${n.lineups.length > 1 ? ` ${n.lineups[li].label}` : ""}`);

const nameOf = (graph, id) => {
  const n = graph.nodes[id];
  return n ? n.code || n.title || id : id;
};

// What a line-up receives from a group's output, for the back-to-back message.
function whoFrom(graph, groupId, outKey) {
  const n = graph.nodes[groupId];
  const o = (n.outs || []).find((x) => x.key === outKey);
  const plural = o && o.to != null && o.to - (o.from || 0) > 1;
  const who = o ? `${nameOf(graph, groupId)}'s ${o.label}` : `The ${nameOf(graph, groupId)} pilots`;
  return `${who} ${plural ? "fly" : "flies"}`;
}

// Whether a group's races run back to back with the same pilots by design: a final run until
// someone has won, or a practice, one line-up in open rounds until the session is stopped.
const againByDesign = (group) => group.repeats === "untilWon" || (group.repeats === "open" && group.lineups.length === 1);

// Pilots who would fly twice in a row within one session. Across sessions there is always a
// gap the tool does not manage, so those pairs are not checked. Nor is a race that only runs
// if needed: a grand-final reset is the same two pilots again by design, as are a group's races
// that are so by design (againByDesign).
function backToBack(graph, ev, order) {
  const found = [];
  const seq = order.slots.filter((sl) => !["unused", "skipped", "not-needed", "if-needed"].includes(sl.state));
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1];
    const b = seq[i];
    if (a.frame !== b.frame) continue;
    const nb = graph.nodes[b.group];
    let text = null;
    if (a.group === b.group && againByDesign(nb)) continue;
    if (a.group === b.group && a.li === b.li) {
      text = `${nb.rankByLineup ? nb.lineups[b.li].label : nb.title} runs twice in a row (${a.name}, then ${b.name}).`;
    } else {
      const ref = ((nb.ins || {})[`lu${b.li}`] || []).find((r) => groupBehind(graph.nodes, r.node) === a.group);
      if (ref) {
        text = `${whoFrom(graph, a.group, ref.out)} again straight away in ${b.name}.`;
      } else {
        const seatsA = ev.info[a.group].lus[a.li].seats.filter((s) => s.p).map((s) => s.p);
        const common = ev.info[b.group].lus[b.li].seats.filter((s) => s.p && seatsA.includes(s.p)).map((s) => s.p);
        if (common.length) text = `${common.length === 1 ? "A pilot flies" : `${common.length} pilots fly`} ${a.name} and ${b.name} back to back.`;
      }
    }
    if (text) found.push({ level: "warn", code: "back-to-back", text, node: b.group, slot: b.id });
  }
  return found;
}

// Race control gives each pilot in a race a channel of its group's (`raceRules`, resolveRaceRules'),
// so a line-up with more seats than channels can't be staged full. A bracket's races take the
// bracket's channels, so it is named once, for its biggest race.
function channelChecks(graph, raceRules) {
  const seatsOf = (n) => Math.max(0, ...(n.lineups || []).map((lu) => lu.seats));
  const short = new Map();
  Object.values(graph.nodes).forEach((n) => {
    if (n.type !== "rankingGroup") return;
    const channels = raceRules[n.id].rules.channelsMhz.length;
    const owner = n.parent && graph.nodes[n.parent] ? graph.nodes[n.parent] : n;
    const seats = seatsOf(n);
    if (seats > channels && seats > (short.get(owner.id)?.seats ?? 0)) short.set(owner.id, { owner, seats, channels });
  });
  return [...short.values()].map(({ owner, seats, channels }) => ({
    level: "warn",
    code: "channels",
    node: owner.id,
    text: `${owner.title || owner.id} races ${seats} pilots but has channels for ${channels}, so race control can't run its races.`,
  }));
}

// What a dismissal of a check on a slot holds: the slot's races in the order they arrived and the
// one that counts ("412,415>415"). A dismissed check comes back when either changes.
function slotDismissState(races = []) {
  const counting = races.find((race) => race.counts);
  return `${races.map((race) => race.heatId).join(",")}>${counting ? counting.heatId : ""}`;
}

// What a dismissal of `check` holds: for races-skipped, the slots it skips; for the rest, its
// slot's races (slotDismissState).
function dismissState(check, slotRaces) {
  return check.code === "races-skipped" ? check.skipped.join(",") : slotDismissState(slotRaces[check.subject]);
}

// Whether a dismissal made at `state` still holds for `check`. One on a slot's races holds while
// they are as they were; one on races-skipped while it skips no slot it didn't then, so typing a
// skipped race in keeps it away and skipping more brings it back.
function stillDismissed(check, state, slotRaces) {
  if (state == null) return false;
  if (check.code !== "races-skipped") return state === dismissState(check, slotRaces);
  const then = new Set(state.split(","));
  return check.skipped.every((id) => then.has(id));
}

// The first race in another slot than `sl` that `race` is numbered like: stored under the same
// session, with the same round and race numbers, and older. `numbered` holds every slot's races
// by "session:round:race". Null when there is none, or `race` lacks a number.
function numberedLike(numbered, race, sl) {
  if (race.roundNumber == null || race.heatInRound == null) return null;
  const same = numbered.get(`${race.sessionId}:${race.roundNumber}:${race.heatInRound}`) || [];
  return same.find((other) => other.slot.id !== sl.id && other.race.heatId < race.heatId) || null;
}

// Checks on a slot's races whose cause can rightly stand, so each carries its `subject`, the
// slot, to be dismissed by:
// - a race picked by hand with a newer race beside it;
// - a typed-in race whose finishing order no timed race in its slot shares, as they should be two
//   records of one flight (two timed races are an attempt and its re-run, expected to differ);
// - a re-run, a slot with more than one timed race, which may be the next race taken for one;
// - a race numbered like a race in another slot, a re-run flown after other races perhaps, with
//   `countAs`, the slot to count it in instead;
// - a timed race in a slot of another session than the one it was stored under: the session
//   wasn't switched, or a re-run was flown after it was.
function slotRaceChecks(graph, order, slotRaces) {
  const found = [];
  const sessionOf = new Map((graph.frames || []).map((f) => [f.id, f.sessionId == null ? null : Number(f.sessionId)]));
  const sameOrder = (a, b) => a.finish.join(",") === b.finish.join(",");
  const numbered = new Map();
  order.slots.forEach((sl) =>
    (slotRaces[sl.id] || []).forEach((race) => {
      const key = `${race.sessionId}:${race.roundNumber}:${race.heatInRound}`;
      numbered.set(key, [...(numbered.get(key) || []), { race, slot: sl }].sort((a, b) => a.race.heatId - b.race.heatId));
    })
  );
  order.slots.forEach((sl) => {
    const races = slotRaces[sl.id] || [];
    const about = { level: "warn", node: sl.group, slot: sl.id, subject: sl.id };
    const picked = races.find((race) => race.countsByHand);
    if (picked && races.some((race) => race.heatId > picked.heatId)) {
      found.push({ ...about, code: "newer-race", text: `A newer race arrived for ${sl.name}. The race picked by hand still counts.` });
    }
    const timed = races.filter((race) => !race.typedIn);
    if (timed.length && races.some((race) => race.typedIn && !timed.some((t) => sameOrder(race, t)))) {
      found.push({ ...about, code: "typed-and-timed-differ", text: `${sl.name}: its typed-in race and its timed race finish in different orders.` });
    }
    if (timed.length > 1) {
      found.push({ ...about, code: "rerun", text: `${sl.name} was flown again: check it was a re-run and not the next race.` });
    }
    races.forEach((race) => {
      const like = numberedLike(numbered, race, sl);
      if (!like) return;
      const name = raceNameOf({ id: race.heatId, label: race.label, startedAt: race.startedAt }, sl).name;
      found.push({
        ...about,
        code: "numbered-like",
        heatId: race.heatId,
        countAs: { slot: like.slot.id, name: like.slot.name, heatId: race.heatId },
        text: `${name} is numbered like ${like.slot.name}, which has run. Count it as a re-run of ${like.slot.name}?`,
      });
    });
    const elsewhere = timed.filter((race) => race.sessionId != null && race.sessionId !== sessionOf.get(sl.frame)).pop();
    if (elsewhere) {
      found.push({ ...about, code: "other-session", text: `${sl.name} ran while ${elsewhere.sessionName} was active.` });
    }
  });
  return found;
}

// Checks on a slot's races that each have a fix, so no Dismiss: pilots whose lap count disagrees
// with their laps, fixed by editing the race's results, and penalties still to enter in the timing
// system, by ticking them off. About the race (`heatId`) and no node, so Format's panel opens it
// on Race control, where both are done.
function raceFixChecks(order, slotRaces) {
  const found = [];
  const plural = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  order.slots.forEach((sl) =>
    (slotRaces[sl.id] || []).forEach((race) => {
      const about = { level: "warn", slot: sl.id, heatId: race.heatId };
      const name = raceNameOf({ id: race.heatId, label: race.label, startedAt: race.startedAt }, sl).name;
      if (race.lapCountMismatches > 0) {
        const who = plural(race.lapCountMismatches, "pilot", "pilots");
        found.push({ ...about, code: "check-laps", text: `${name}: for ${who}, the timing system's lap count doesn't match the laps it listed. Edit its results to get the times right.` });
      }
      if (race.penaltiesToEnter > 0) {
        const what = plural(race.penaltiesToEnter, "penalty", "penalties");
        found.push({ ...about, code: "penalties-to-enter", text: `${name}: ${what} to enter in the timing system, ticked off under its results.` });
      }
    })
  );
  return found;
}

// Races the running order moved past, each check about the race that moved it past them: the
// first, by `seq`, of the races after them to move the marker (`runs`). A late start, a race whose
// pilots fit a race far ahead, or one deliberately skipped, hence Dismiss; `skipped` lists them.
function skippedChecks(order, runs) {
  const bySkipper = new Map();
  order.slots.forEach((sl, i) => {
    if (sl.state !== "skipped") return;
    const skipper = order.slots
      .slice(i + 1)
      .filter((later) => runs[later.id] && runs[later.id].seq != null)
      .sort((a, b) => runs[a.id].seq - runs[b.id].seq)[0];
    bySkipper.set(skipper, [...(bySkipper.get(skipper) || []), sl]);
  });
  return [...bySkipper].map(([skipper, skipped]) => ({
    level: "warn",
    code: "races-skipped",
    node: skipper.group,
    slot: skipper.id,
    subject: skipper.id,
    skipped: skipped.map((sl) => sl.id),
    text: `${skipper.name} ran when ${skipped[0].name} was due: ${skipped.length === 1 ? "1 race is" : `${skipped.length} races are`} now skipped.`,
  }));
}

// One check for the races that count nowhere (`unslotted`, oldest first): Race control lists and
// places them, so Format only says there are some, linking there by the oldest's `heatId`.
function unassignedCheck(unslotted) {
  const [first] = unslotted;
  const one = unslotted.length === 1;
  const what = one ? `${first.name}${first.session ? ` in ${first.session}` : ""} counts nowhere` : `${unslotted.length} races count nowhere`;
  return { level: "warn", code: "unassigned", heatId: first.heatId, text: `${what}: put ${one ? "it" : "each"} in the race it was, on Race control.` };
}

// How many pilots without a class a check names before it only counts the rest.
const UNCLASSED_NAMED = 3;

// Names the pilots still without a class, `names`, as a Class filter sends them out by Other classes and so perhaps to the
// wrong finals. A long list is cut short, as the Entrants view can show them all.
function unclassedCheck(node, names) {
  const shown = names.length > UNCLASSED_NAMED + 1 ? [...names.slice(0, UNCLASSED_NAMED), `${names.length - UNCLASSED_NAMED} others`] : names;
  const one = names.length === 1;
  return { level: "warn", code: "unclassed", node, text: `${new Intl.ListFormat("en-GB").format(shown)} ${one ? "has" : "have"} no class yet. Give ${one ? "them one" : "each of them one"} on the Events page.` };
}

// What a Class filter needs: a class ticked, an event split into classes, and somebody in each it ticks.
function classFilterChecks(n, { classes, classOf }) {
  const check = (text) => ({ level: "warn", code: "no-class", node: n.id, text });
  if (!(n.classes || []).length) return [check(`${n.title} has no class ticked, so every pilot leaves by Other classes.`)];
  if (!classes.length) return [check(`${n.title}: the event is Open to everyone, so every pilot leaves by Other classes. Split it into classes on the Events page.`)];
  const given = new Set(Object.values(classOf));
  return n.classes.filter((name) => !given.has(name)).map((name) => check(`${n.title}: no entrant is in ${name}.`));
}

// Everything the graph can be checked for before anyone flies, and again as results arrive.
// From `state`: `runs`, the counting races with their `seq`; `unslotted`, the leftovers, finished
// races in no slot; `slotRaces`, each slot's races (loadState); `dismissals`, the state
// each dismissed check was dismissed at, by "code|subject", which leaves it out while it still
// holds (stillDismissed); `unclassed`, the names of those still without a class. Ordered worst first: bad, warn, info, ok.
function computeChecks(graph, ev, order, { runs = {}, unslotted = [], slotRaces = {}, dismissals = {}, raceRules, unclassed = [] }) {
  const nodes = graph.nodes;
  const entrantCount = ev.entered.pilotIds.length;
  const checks = [];
  const consumers = {};
  Object.values(nodes).forEach((n) => {
    carrying(n).forEach((r) => {
      const key = `${r.node}|${r.out}`;
      (consumers[key] = consumers[key] || []).push(n.id);
    });
  });
  // What the event result is built from, and what is built from it. Whatever comes after it --
  // a class result, team standings -- is a view of pilots it has already placed.
  const usedBy = {};
  Object.entries(consumers).forEach(([key, users]) => {
    const id = key.slice(0, key.indexOf("|"));
    usedBy[id] = (usedBy[id] || []).concat(users);
  });
  const feeding = (id) => (nodes[id] ? carrying(nodes[id]).map((r) => r.node) : []);
  const afterResult = graph.sink ? reach(graph.sink, (id) => usedBy[id]) : new Set();
  const beforeResult = graph.sink ? reach(graph.sink, feeding) : new Set();
  // Seats waiting at a class filter for their pilot, on the way to the event result.
  const held = Object.values(nodes)
    .filter((n) => n.type === "classFilter" && beforeResult.has(n.id))
    .reduce((sum, n) => sum + ((ev.info[n.id] || {}).held || 0), 0);
  const sinkInfo = graph.sink && ev.info[graph.sink];
  const items = sinkInfo && sinkInfo.outs && sinkInfo.outs.out ? sinkInfo.outs.out.items : [];
  // Seats not raced yet still count: the check is that the numbers add up, not that results exist.
  const known = items.filter((i) => i.p).map((i) => i.p);
  const dupes = known.length - new Set(known).size;
  const leaks = [];
  const forks = [];
  // Late pilots going nowhere because they are still to be put in a line-up, which has a check of its own.
  let unplaced = 0;
  Object.keys(nodes).forEach((id) => {
    const nodeInfo = ev.info[id];
    if (!nodeInfo || !nodeInfo.outs || afterResult.has(id) || READERS.has(nodes[id].type)) return;
    // A race that only runs if needed (a grand-final reset) takes the same pilots again.
    const usersOf = (key) => (consumers[`${id}|${key}`] || []).filter((c) => nodes[c] && !PUBLISHERS.has(nodes[c].type) && !nodes[c].runsIf);
    const keys = Object.keys(nodeInfo.outs);
    // A ranking group's outputs can overlap, as an "All" for a board does beside "Top 16" and
    // "Rest", so a place is only stranded if no output takes it onward. No other node's can.
    const routed = new Set(nodes[id].type === "rankingGroup" ? keys.filter((key) => usersOf(key).length).flatMap((key) => nodeInfo.outs[key].items.map((i) => i.pos)) : []);
    keys.forEach((key) => {
      const { items } = nodeInfo.outs[key];
      if (!items.length) return;
      const users = usersOf(key);
      const racing = users.filter((c) => !POOLS.has(nodes[c].type));
      const late = items.filter((i) => i.late && !i.hand).length;
      const stranded = items.filter((i) => !routed.has(i.pos)).length - late;
      if (!users.length) unplaced += late;
      if (!users.length && stranded) leaks.push({ id, key, count: stranded });
      if (racing.length > 1) forks.push({ id, key, to: racing });
    });
  });
  if (!graph.sink) {
    checks.push({ level: "bad", code: "conservation", text: "No Standings node is the event result yet, so nobody gets a place." });
  } else if (!entrantCount) {
    checks.push({ level: "warn", code: "conservation", text: "No pilots are entered yet." });
  } else if (items.length === entrantCount && !dupes && !leaks.length) {
    checks.push({ level: "ok", code: "conservation", text: `All ${entrantCount} entrants reach the event result, once each.` });
  } else if (items.length + held + unplaced === entrantCount && !dupes && !leaks.length) {
    if (held) {
      checks.push({
        level: "info",
        code: "conservation",
        text: `${items.length} entrants reach the event result, and ${held} more wait at a class filter until their pilots are known.`,
      });
    }
  } else {
    const waiting = held ? `, and ${held} wait at a class filter` : "";
    checks.push({
      level: "bad",
      code: "conservation",
      node: graph.sink,
      text: dupes ? `${dupes} pilot${dupes === 1 ? " appears" : "s appear"} twice in the event result.` : `${items.length} of ${entrantCount} entrants reach the event result${waiting}.`,
    });
  }
  // An Entrants node's output is a discipline, which has a name once there are several.
  const outNamed = (id, key) => (nodes[id].type === "entrants" && ev.entered.disciplines.find((d) => d.key === key)?.name) || `output "${key}"`;
  leaks.forEach((l) => checks.push({ level: "bad", code: "leak", node: l.id, out: l.key, text: `${nameOf(graph, l.id)}: ${outNamed(l.id, l.key)} isn't wired onward, so ${l.count} pilot${l.count === 1 ? " goes" : "s go"} nowhere.` }));
  const framed = new Set((graph.frames || []).filter((f) => f.sessionId != null).flatMap((f) => f.nodes || []));
  Object.values(nodes).forEach((n) => {
    if (n.type === "rankingGroup" && !framed.has(n.id)) {
      checks.push({ level: "warn", code: "no-session", node: n.id, text: `${n.title || n.id} isn't in a session, so it never runs.` });
    }
    if (["draw", "board", "teamStandings", "classFilter", "reroute", "nodeGroup"].includes(n.type) && !((n.ins || {}).in || []).length) {
      checks.push({ level: "warn", code: "unwired", node: n.id, text: `${n.type === "reroute" ? "A reroute" : n.title || n.id} has nothing wired into it.` });
    }
    if (n.type === "draw") {
      const late = ev.info[n.id].outs.rest.items.filter((it) => it.late).length;
      if (late) checks.push({ level: "warn", code: "late", node: n.id, text: `${n.title}: ${late} pilot${late === 1 ? "" : "s"} entered after racing started, still to be put in a line-up.` });
    }
    if (n.type === "entrants" && unclassed.length) checks.push(unclassedCheck(n.id, unclassed));
    if (n.type === "classFilter") checks.push(...classFilterChecks(n, ev.entered));
    // Pilots without a team are left out of the team standings, which is worth knowing about
    // before the teams are announced.
    const teamInfo = n.type === "teamStandings" ? ev.info[n.id] : null;
    if (teamInfo && teamInfo.unteamed) {
      checks.push({ level: "info", code: "no-team", node: n.id, text: `${n.title}: ${teamInfo.unteamed} pilot${teamInfo.unteamed === 1 ? " has" : "s have"} no team, so ${teamInfo.unteamed === 1 ? "counts" : "count"} for none.` });
    }
    // Pooled times only compare when every group was scored the same way.
    if (n.type === "pooled") {
      (n.rankings || []).forEach((ranking, ri) => {
        if (!((n.ins || {})[`r${ri}`] || []).length) checks.push({ level: "warn", code: "unwired", node: n.id, text: `${n.title}: ${ranking.label} has nothing wired into it.` });
      });
      const scoredAs = (g) => [g.rankingMode, g.rankingMode === "race_result" ? g.raceDistance : g.scoringLaps ?? null].join(":");
      const sources = pooledSources(nodes, n).map((id) => nodes[id]);
      if (new Set(sources.map(scoredAs)).size > 1) {
        checks.push({ level: "bad", code: "pool-scoring", node: n.id, text: `${n.title}: ${sources.map((g) => g.title).join(" and ")} are scored differently, so their times don't compare.` });
      }
    }
    // A ranking with no points scale adds nothing, so everyone ties on it: a scale left to fill in.
    if (n.type === "points") {
      (n.rankings || []).forEach((ranking, ri) => {
        if (!((n.ins || {})[`r${ri}`] || []).length) checks.push({ level: "warn", code: "unwired", node: n.id, text: `${n.title}: ${ranking.label} has nothing wired into it.` });
        else if (!(ranking.points || []).some((p) => p)) checks.push({ level: "warn", code: "no-points", node: n.id, text: `${n.title}: ${ranking.label} gives no points.` });
      });
    }
  });
  forks.forEach((f) => checks.push({ level: "bad", code: "fork", node: f.id, out: f.key, text: `${nameOf(graph, f.id)}: ${outNamed(f.id, f.key)} feeds ${f.to.map((x) => nameOf(graph, x)).join(" and ")}, so its pilots would race in two places at once.` }));
  let seatIssue = false;
  Object.values(nodes).forEach((n) => {
    const nodeInfo = ev.info[n.id];
    if (n.type !== "rankingGroup" || !nodeInfo || !nodeInfo.lus) return;
    nodeInfo.lus.forEach((l) => {
      const where = lineupName(graph, n, l.li);
      if (l.overflow) {
        seatIssue = true;
        checks.push({ level: "bad", code: "overflow", node: n.id, text: `${where}: ${l.seats.length} pilots arrive for ${l.lu.seats} seats.` });
      } else if (!l.seats.length) {
        const check = emptyCheck(l);
        if (check) checks.push({ code: "empty", node: n.id, level: check.level, text: `${where}${check.text}` });
      } else if (Number.isFinite(n.repeats) && n.repeats > 1 && l.seats.length < l.lu.seats) {
        checks.push({ level: "info", code: "underfilled", node: n.id, text: `${where}: ${l.seats.length} pilots for ${l.lu.seats} seats.` });
      }
      if (l.conflict) {
        const slot = lineupChangeSlot(order, n.id, l.li);
        checks.push({ level: "warn", code: "conflict", node: n.id, ...(slot && { slot }), text: `${where}: the pilots arriving here changed after the line-up was locked.` });
      }
    });
  });
  if (!seatIssue) checks.push({ level: "ok", code: "seats", text: "Every line-up has room for the pilots it gets." });
  checks.push(...channelChecks(graph, raceRules));
  // A race flown by other pilots than its line-up: a swap at the start line, or a race that
  // went in the wrong slot. The result stands as flown either way.
  order.slots.filter((sl) => sl.state === "done").forEach((sl) => {
    const info = ev.info[sl.group];
    const run = info && (info.runs || []).find((r) => r.key === sl.id);
    if (!run) return;
    const listed = run.entries.map((e) => String(e.pilotId));
    const flew = run.entries.filter((e) => !e.didNotStart).map((e) => String(e.pilotId));
    const seated = info.lus[sl.li].seats.map((s) => s.p).filter(Boolean);
    const extra = flew.filter((p) => !seated.includes(p)).length;
    const changed = changedInto(graph, sl.group, sl.li);
    const missing = seated.filter((p) => !listed.includes(p) && !flownBefore(run, changed.get(p))).length;
    if (!extra && !missing) return;
    const parts = [];
    if (extra) parts.push(`${extra} pilot${extra === 1 ? " who wasn't" : "s who weren't"} in its line-up flew`);
    if (missing) parts.push(`${missing} in it didn't fly`);
    const name = sl.open ? `${sl.code} in round ${sl.round}` : sl.code;
    checks.push({ level: "warn", code: "different-pilots", node: sl.group, slot: sl.id, text: `${name}: ${parts.join(", and ")}.` });
  });
  if (unslotted.length) checks.push(unassignedCheck(unslotted));
  checks.push(...slotRaceChecks(graph, order, slotRaces));
  checks.push(...raceFixChecks(order, slotRaces));
  checks.push(...skippedChecks(order, runs));
  if (!forks.length) checks.push({ level: "ok", code: "fork", text: "No output sends pilots to two places." });
  const pairs = backToBack(graph, ev, order);
  if (pairs.length) checks.push(...pairs);
  else checks.push({ level: "ok", code: "back-to-back", text: "Nobody flies twice in a row." });
  if (ev.errors.length) {
    checks.push({ level: "bad", code: "loop", text: `There's a loop through ${[...new Set(ev.errors)].map((id) => nameOf(graph, id)).join(", ")}.` });
  } else {
    checks.push({ level: "ok", code: "loop", text: "No loops." });
  }
  const rank = { bad: 0, warn: 1, info: 2, ok: 3 };
  const dismissed = (check) => check.subject != null && stillDismissed(check, dismissals[`${check.code}|${check.subject}`], slotRaces);
  return checks.filter((check) => !dismissed(check)).sort((a, b) => rank[a.level] - rank[b.level]);
}

module.exports = { computeChecks, dismissState, lineupChangeSlot };
