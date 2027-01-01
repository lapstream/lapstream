"use strict";

// An event's results: the Standings nodes that give pilots their final places, `graph.results`. An event has as many as it
// needs, normally one for each class in each discipline (docs/ideas/entrants.md, "Results").

// A node's wires that carry pilots. A qualifying ranking is only read, to split places, so it
// takes nobody onward and feeds no race.
const carrying = (n) =>
  Object.entries(n.ins || {})
    .filter(([key]) => key !== "qualifying")
    .flatMap(([, refs]) => refs || []);

// Every node `starts` lead to, themselves included, following `next` from node to node.
function reach(starts, next) {
  const seen = new Set(starts);
  const queue = [...seen];
  while (queue.length) {
    (next(queue.shift()) || []).forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      queue.push(id);
    });
  }
  return seen;
}

// Which nodes take pilots straight from a node, as a function of its id: into a node group and out of it again too.
function takersIn(graph) {
  const nodes = Object.values(graph.nodes);
  const takers = new Map();
  nodes.forEach((n) => carrying(n).forEach(({ node }) => takers.set(node, [...(takers.get(node) || []), n.id])));
  return (id) => {
    const n = graph.nodes[id];
    const inside = n?.type === "nodeGroup" ? nodes.filter((other) => other.parent === id && other.type === "groupInput").map((other) => other.id) : [];
    return [...(takers.get(id) || []), ...inside, ...(n?.type === "groupOutput" ? takers.get(n.parent) || [] : [])];
  };
}

// Nodes that show pilots and pass none on: a board, and the teams ranked from them.
const PUBLISHERS = new Set(["board", "teamStandings"]);

// Whether the ranking of node `id` decides anything, reroutes followed: a line-up, a cut or a place. Being shown or pooled doesn't.
function isDeciding(graph, id) {
  const typeOf = (taker) => graph.nodes[taker].type;
  return takersIn(graph)(id).some((taker) => (typeOf(taker) === "reroute" ? isDeciding(graph, taker) : typeOf(taker) !== "pooled" && !PUBLISHERS.has(typeOf(taker))));
}

// The way pilots go from `starts` to their results: `{ nodes, results }`, every node on it and the results it ends at.
// What comes after a result is a view of pilots it has already placed, a result of its own included.
function wayToResults(graph, starts) {
  const isResult = (id) => (graph.results || []).includes(id);
  const takers = takersIn(graph);
  const nodes = reach(starts, (id) => (isResult(id) ? [] : takers(id)));
  return { nodes, results: [...nodes].filter(isResult) };
}

// What a result is called beside others, "Pro" for a node called "Pro result"; null for an event's only one, which is the event's.
function resultName(graph, id) {
  if ((graph.results || []).length < 2 || !graph.nodes[id]) return null;
  return graph.nodes[id].title.replace(/\s+results?$/i, "");
}

// Where the pilots of a node finish: `{ result, isSplit }`, the name of the only result it leads to (resultName), and whether
// it leads to several, when a place on it is a place in none of them.
function finishIn(graph, node) {
  const { results } = wayToResults(graph, [node]);
  return { result: results.length === 1 ? resultName(graph, results[0]) : null, isSplit: results.length > 1 };
}

module.exports = { PUBLISHERS, carrying, finishIn, isDeciding, reach, resultName, takersIn, wayToResults };
