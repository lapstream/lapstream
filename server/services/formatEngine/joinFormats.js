"use strict";

const { wayToResults } = require("./results");

// Puts a format made for one discipline into one that has others (docs/ideas/entrants.md, "Disciplines"): one graph, so that
// they can share a running order and a combined table, with a path for each from its output on the Entrants node.

const EVENT_RESULT = "Event result";
const nodesOf = (graph) => Object.values(graph.nodes);
const entrantsOf = (graph) => nodesOf(graph).find((n) => n.type === "entrants");

// The start of a discipline's name that its races' codes begin with: a letter, or as many as no other of the event's has.
function codeFor(discipline, others) {
  const plain = (name) => name.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const own = plain(discipline);
  let length = 1;
  while (length < own.length && others.some((name) => plain(name).startsWith(own.slice(0, length)))) length++;
  return own.slice(0, length);
}

// Finals ranked one after another are races in their own right, called by their line-up: "Tinywhoop A Final", TA.
function nameFinalsAfter(graph, group, discipline, code) {
  group.lineups.forEach((lu, i) => {
    (group.ins?.[`lu${i}`] || []).forEach((ref) => {
      const seeded = (graph.nodes[ref.node].lineups || []).find((other) => other.key === ref.out && other.label === lu.label);
      if (seeded) seeded.label = `${discipline} ${lu.label}`;
    });
    Object.assign(lu, { label: `${discipline} ${lu.label}`, code: `${code}${lu.code || ""}` });
  });
}

// Names a format's nodes, races, boards and sessions after the discipline it is for, as those of the event's `others` can
// have the same ones: "Event result" becomes "Tinywhoop result", and its board tinywhoop-result. The races inside a bracket
// keep their names.
function nameAfter(graph, discipline, others) {
  const code = codeFor(discipline, others);
  const slug = discipline.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "discipline";
  nodesOf(graph).forEach((n) => {
    if (n.parent || !n.title || n.type === "entrants") return;
    n.title = `${discipline} ${n.title.replace(/^event /i, "")}`;
    if (n.name) n.name = `${slug}-${n.name.replace(/^event-/, "")}`;
    if (n.type !== "rankingGroup") return;
    n.code = `${code}${n.code || ""}`;
    if (n.rankByLineup) nameFinalsAfter(graph, n, discipline, code);
  });
  (graph.frames || []).forEach((f) => {
    f.label = `${discipline} ${f.label || f.id}`;
  });
}

// New ids for `added`'s nodes, by their old ones, none of them used in `graph`. A node in a group has its group's id in its
// own (nodeGroups.js), and one ungrouped since still has.
function newIds(graph, added) {
  const used = new Set(Object.keys(graph.nodes));
  const isUsed = (id) => [...used].some((other) => other === id || other.startsWith(`${id}.`));
  const ids = new Map();
  nodesOf(added)
    .filter((n) => !n.parent)
    .forEach((n) => {
      let id = n.id;
      for (let i = 2; isUsed(id); i++) id = `${n.id}-${i}`;
      used.add(id);
      ids.set(n.id, id);
    });
  nodesOf(added)
    .filter((n) => n.parent)
    .forEach((n) => ids.set(n.id, `${ids.get(n.parent)}${n.id.slice(n.parent.length)}`));
  return ids;
}

// A copy of a node with every id in it a new one.
function withIds(n, idOf) {
  const refTo = (ref) => ({ ...ref, node: idOf(ref.node) });
  return {
    ...n,
    id: idOf(n.id),
    ins: Object.fromEntries(Object.entries(n.ins || {}).map(([key, refs]) => [key, refs.map(refTo)])),
    ...(n.parent && { parent: idOf(n.parent) }),
    ...(n.decidedBy && { decidedBy: idOf(n.decidedBy) }),
    ...(n.runsIf && { runsIf: { winnerOf: idOf(n.runsIf.winnerOf), cameFrom: refTo(n.runsIf.cameFrom) } }),
    // A bracket's own is whether it has the clause; a race's says whose record it reads.
    ...(n.ironman?.races && { ironman: { seedFrom: idOf(n.ironman.seedFrom), races: n.ironman.races.map(idOf) } }),
  };
}

// About where a node ends on the canvas, whose nodes are as tall as what is in them.
const bottomOf = (n) => (n.y || 0) + 160 + (n.lineups || []).reduce((sum, { seats }) => sum + (n.type === "rankingGroup" ? 40 + 16 * Math.ceil(seats / 2) : 16), 0);

// With a second result, one still called "Event result" is only its own discipline's, and is called that.
function renameEventResult(graph, disciplines) {
  const entrants = entrantsOf(graph)?.id;
  const startsOf = (key) => nodesOf(graph).filter((n) => Object.values(n.ins || {}).flat().some((ref) => ref.node === entrants && ref.out === key)).map((n) => n.id);
  (graph.results || []).filter((id) => graph.nodes[id].title === EVENT_RESULT).forEach((id) => {
    const feeding = disciplines.filter(({ key }) => wayToResults(graph, startsOf(key)).results.includes(id));
    if (feeding.length === 1) graph.nodes[id].title = `${feeding[0].name} result`;
  });
}

// Puts `added`, a format wired to its own discipline's output, below what `graph` has, in place. `disciplines` are the
// event's. Answers the ids of its nodes that are in no bracket.
function joinFormat(graph, added, disciplines) {
  renameEventResult(graph, disciplines);
  const ids = newIds(graph, added);
  const [ours, theirs] = [entrantsOf(graph), entrantsOf(added)];
  if (ours && theirs) ids.set(theirs.id, ours.id);
  const idOf = (id) => ids.get(id) ?? id;
  const top = Math.max(0, ...nodesOf(graph).filter((n) => !n.parent).map(bottomOf)) + 80;
  const highest = Math.min(...nodesOf(added).filter((n) => !n.parent).map((n) => n.y || 0));
  const across = (ours?.x || 0) - (theirs?.x || 0);
  const joined = nodesOf(added).filter((n) => !(ours && n === theirs));
  joined.forEach((n) => {
    const copy = withIds(n, idOf);
    if (!copy.parent) Object.assign(copy, { x: (n.x || 0) + across, y: (n.y || 0) - highest + top });
    graph.nodes[copy.id] = copy;
  });
  graph.results = [...(graph.results || []), ...(added.results || []).map(idOf)];
  const frameIds = new Set((graph.frames || []).map((f) => f.id));
  const newFrameIds = new Map();
  const frames = (added.frames || []).map((f) => {
    let id = f.id;
    for (let i = 2; frameIds.has(id); i++) id = `${f.id}-${i}`;
    frameIds.add(id);
    newFrameIds.set(f.id, id);
    return { ...f, id, nodes: (f.nodes || []).map(idOf), ...(f.running?.sequence && { running: { ...f.running, sequence: f.running.sequence.map(idOf) } }) };
  });
  graph.frames = [...(graph.frames || []), ...frames];
  if (added.turns) graph.turns = [...(graph.turns || []), ...added.turns.map((set) => ({ ...set, sessions: set.sessions.map((id) => newFrameIds.get(id)) }))];
  return joined.filter((n) => !n.parent).map((n) => idOf(n.id));
}

module.exports = { joinFormat, nameAfter };
