"use strict";

const { isForShow } = require("./evaluate");
const { PUBLISHERS, carrying, reach, takersIn, wayToResults } = require("./results");

// Whether every entrant reaches a result, once for each discipline they fly in, and nobody goes nowhere or two ways at once.

// Nodes that read pilots without racing them. Combined points re-ranks pilots who are placed
// by other routes too, so feeding it a ranking that also seeds a race is no fork, and its own
// output need not go anywhere.
const READERS = new Set([...PUBLISHERS, "points"]);
// A Pooled ranking reads pilots without racing them too, but what it ranks goes on to be raced,
// so its own output is checked like a group's, unless it is only for show.
const POOLS = new Set([...READERS, "pooled"]);

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Which nodes take each output, by "node|out".
function consumersOf(graph) {
  const consumers = {};
  Object.values(graph.nodes).forEach((n) =>
    carrying(n).forEach((r) => {
      const key = `${r.node}|${r.out}`;
      (consumers[key] = consumers[key] || []).push(n.id);
    })
  );
  return consumers;
}

// Where pilots go astray: `leaks`, outputs `{ id, key, count }` that lose that many; `forks`, `{ id, key, to }`, those that
// race in several places at once; and `unplaced`, `{ id, count }`, late pilots still to be put in one of a draw's
// line-ups, which has a check of its own.
function straysOf(graph, ev, consumers) {
  const { nodes } = graph;
  const afterResult = reach(graph.results || [], takersIn(graph));
  const strays = { leaks: [], forks: [], unplaced: [] };
  const isAnEnd = (n) => READERS.has(n.type) || (n.type === "pooled" && isForShow(graph, n));
  Object.keys(nodes).forEach((id) => {
    const nodeInfo = ev.info[id];
    if (!nodeInfo || !nodeInfo.outs || afterResult.has(id) || isAnEnd(nodes[id])) return;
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
      if (!users.length && late) strays.unplaced.push({ id, count: late });
      if (!users.length && stranded) strays.leaks.push({ id, key, count: stranded });
      if (racing.length > 1) strays.forks.push({ id, key, to: racing });
    });
  });
  return strays;
}

// The disciplines anyone flies in, those that share a result together, as nothing says which of them a seat in it is from: each
// `{ disciplines, nodes, results }`, with the nodes on their way and the results it ends at.
function competitionsOf(graph, ev, consumers) {
  const entrants = Object.values(graph.nodes).find((n) => n.type === "entrants");
  const competitions = [];
  ev.entered.disciplines
    .filter((d) => d.pilotIds.length)
    .forEach((d) => {
      const way = wayToResults(graph, (entrants && consumers[`${entrants.id}|${d.key}`]) || []);
      const shared = competitions.filter((c) => c.results.some((id) => way.results.includes(id)));
      const all = [...shared, { disciplines: [d], ...way }];
      shared.forEach((c) => competitions.splice(competitions.indexOf(c), 1));
      competitions.push({
        disciplines: all.flatMap((c) => c.disciplines),
        nodes: new Set(all.flatMap((c) => [...c.nodes])),
        results: [...new Set(all.flatMap((c) => c.results))],
      });
    });
  return competitions;
}

// How many places too many the pilots of a competition have in its results: twice in one, or in more than they have
// disciplines.
function extraPlaces({ disciplines }, placed) {
  const twice = placed.reduce((sum, pilots) => sum + pilots.length - new Set(pilots).size, 0);
  const everyone = new Set(placed.flat());
  const across = [...everyone].reduce((sum, p) => {
    const flown = disciplines.filter((d) => d.pilotIds.some((id) => String(id) === p)).length;
    return sum + Math.max(0, placed.filter((pilots) => pilots.includes(p)).length - flown);
  }, 0);
  return twice + across;
}

// The check that a competition's pilots each reach one of its results, once; null where late pilots still to be placed
// account for the difference. Seats not raced yet still count: the check is that the numbers add up, not that results exist.
function reachCheck(graph, ev, competition, strays) {
  const { disciplines, nodes, results } = competition;
  const keys = disciplines.map((d) => d.key);
  const isIts = ({ id, key }) => (graph.nodes[id].type === "entrants" ? keys.includes(key) : nodes.has(id));
  const flying = disciplines.flatMap((d) => d.pilotIds);
  // One result places a pilot once, however many of their disciplines lead to it.
  const entered = results.length === 1 ? new Set(flying).size : flying.length;
  const items = results.map((id) => ev.info[id]?.outs?.out?.items ?? []);
  const reached = items.flat().length;
  const extra = extraPlaces(competition, items.map((seats) => seats.filter((i) => i.p).map((i) => String(i.p))));
  const feeding = reach(results, (id) => (graph.nodes[id] ? carrying(graph.nodes[id]).map((r) => r.node) : []));
  // Seats waiting at a class filter for their pilot, on the way to a result.
  const held = [...nodes].filter((id) => feeding.has(id) && graph.nodes[id].type === "classFilter").reduce((sum, id) => sum + (ev.info[id]?.held || 0), 0);
  const unplaced = strays.unplaced.filter(isIts).reduce((sum, stray) => sum + stray.count, 0);
  const isSound = !extra && !strays.leaks.some(isIts);
  const [person, people] = ev.entered.pilotIds[0] < 0 ? ["made-up pilot", "made-up pilots"] : ["entrant", "entrants"];
  const theResult = graph.results.length > 1 ? "an event result" : "the event result";
  const itsResults = results.length > 1 ? "the event results" : theResult;
  // An only discipline has no name, and needs none.
  const names = disciplines.map((d) => d.name).filter(Boolean);
  const check = (level, text) => ({ level, code: "conservation", ...(level === "bad" && results.length ? { node: results[0] } : {}), text: names.length ? `${new Intl.ListFormat("en-GB").format(names)}: ${text}` : text });
  if (isSound && reached === entered) return check("ok", `${names.length ? "all" : "All"} ${entered} ${people} reach ${theResult}, once each.`);
  if (isSound && reached + held + unplaced === entered) {
    return held ? check("info", `${reached} ${people} reach ${theResult}, and ${held} more wait at a class filter until their pilots are known.`) : null;
  }
  if (reached > entered) return check("bad", `${count(entered, `${person} has`, `${people} have`)} ${reached} places in ${itsResults}, so somebody finishes twice.`);
  if (extra) return check("bad", `${count(extra, "pilot appears", "pilots appear")} twice in ${itsResults}.`);
  return check("bad", `${reached} of ${entered} ${people} reach ${theResult}${held ? `, and ${held} wait at a class filter` : ""}.`);
}

// `{ checks, leaks, forks }`: whether each discipline's pilots reach a result, and the outputs that send pilots nowhere or to two
// places (straysOf).
function resultChecks(graph, ev) {
  const consumers = consumersOf(graph);
  const strays = straysOf(graph, ev, consumers);
  const only = (level, text) => ({ ...strays, checks: [{ level, code: "conservation", text }] });
  if (!graph.results?.length) return only("bad", "No Standings node is an event result yet, so nobody gets a place.");
  if (!ev.entered.pilotIds.length) return only("warn", "No pilots are entered yet.");
  return { ...strays, checks: competitionsOf(graph, ev, consumers).map((competition) => reachCheck(graph, ev, competition, strays)).filter(Boolean) };
}

module.exports = { resultChecks };
