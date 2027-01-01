"use strict";

const { outputKeys, inputKeys, takesOneWire, IN_SESSION } = require("./validate");
const { NEW_BRACKET, rebuildGroup, innerIds, misorderedBracket } = require("./nodeGroups");
const { BRACKET_NAMES, SINGLE_BRACKETS, bracketDefinition } = require("./brackets");
const { soleConsumers } = require("./evaluate");
const { LETTERS, freeKey, nextLineup, dropWiresFrom, closeGap, dropGroupLineup, addDrawLineup, dropDrawLineup } = require("./drawLineups");
const { madeBy } = require("./fitLineups");
const { newRaceRules, RACE_RULE_FIELDS } = require("./raceRules");
const { TURNS_BY, broughtTogether, turnsOf, waitingInSet } = require("./turns");

// Structural edits to a format graph, one small change at a time: add, remove and wire nodes,
// change their settings, and say which session runs them. Pure, like the rest of the engine:
// each edit takes a graph and answers a new one with a note for the history. Whether the
// result may be saved -- no loop, no change to a line-up that has raced -- is the service's
// check, because it needs the race record. See docs/design/format-graph.md.

// An edit the graph can't take, in words the operator can act on.
class EditError extends Error {
  constructor(message, code = "BAD_EDIT") {
    super(message);
    this.code = code;
  }
}

const clone = (value) => JSON.parse(JSON.stringify(value));
const isMap = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const nameOf = (n) => (n.type === "reroute" ? "a reroute" : n.title || n.id);

// The first of `base`, `base-2`, `base-3`... that `taken` doesn't hold.
function freeName(base, taken) {
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

// A new group's code: the first letter no group uses, as finals are lettered.
function freeCode(graph) {
  const used = new Set(Object.values(graph.nodes).filter((n) => n.type === "rankingGroup").map((n) => n.code));
  return [...LETTERS].find((letter) => !used.has(letter)) || freeKey("G", used, 1);
}

const ID_BASE = { entrants: "entrants", draw: "draw", standings: "standings", points: "points", pooled: "pooled", teamStandings: "teams", classFilter: "class-filter", board: "board", reroute: "reroute", nodeGroup: "bracket" };

// The board names in use, which a board and team standings share.
const boardNames = (graph) => new Set(Object.values(graph.nodes).filter((n) => n.type === "board" || n.type === "teamStandings").map((n) => n.name));

// What a new node of each type starts as: the smallest thing that evaluates, for the operator
// to fill in from the side panel.
const NEW_NODE = {
  entrants: () => ({ title: "Entrants" }),
  draw: () => ({ title: "Draw", seeding: "inorder", lineups: [{ key: "H1", label: "Heat 1", seats: 6 }] }),
  rankingGroup: (graph) => {
    const code = freeCode(graph);
    return {
      title: `Group ${code}`,
      code,
      rankingMode: "race_result",
      raceDistance: 3,
      scoringLaps: null,
      repeats: 1,
      combine: "position",
      points: [],
      ...newRaceRules(),
      lineups: [{ label: "Heat 1", code: "H1", seats: 6 }],
      outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
    };
  },
  standings: () => ({ title: "Standings", rule: "tie", tiers: [{ label: "Tier 1", elim: false }] }),
  points: () => ({ title: "Combined points", rankings: [{ label: "Ranking 1", points: [] }] }),
  // Two rankings, since pooling takes at least two groups.
  pooled: () => ({ title: "Pooled ranking", combine: "best", points: [], rankings: [{ label: "Ranking 1" }, { label: "Ranking 2" }] }),
  classFilter: () => ({ title: "Class filter", classes: [] }),
  teamStandings: (graph) => ({ title: "Team standings", name: freeName("teams", boardNames(graph)), scoring: "places", counting: 3, points: [] }),
  board: (graph) => ({ title: "Board", name: freeName("board", boardNames(graph)) }),
  reroute: () => ({}),
  nodeGroup: () => ({ title: "Bracket", ...NEW_BRACKET }),
};

// The node an edit names, or an error saying it has gone.
function need(graph, id) {
  const n = typeof id === "string" && Object.prototype.hasOwnProperty.call(graph.nodes, id) ? graph.nodes[id] : null;
  if (!n) throw new EditError("That node isn't in the format.", "NOT_FOUND");
  return n;
}

// The session frame an edit names.
function sessionFrame(graph, id) {
  const f = (graph.frames || []).find((x) => x.id === id && x.sessionId != null);
  if (!f) throw new EditError("That session isn't in the format.", "NOT_FOUND");
  return f;
}

// How each end of a wire reads in a note: "Finals seeding (A Final)", or just the node when it
// has only the one socket. An Entrants node's are the event's `disciplines`, an only one of which has no name.
function outLabel(n, key, disciplines) {
  if (n.type === "entrants") return disciplines.find((discipline) => discipline.key === key)?.name;
  if (n.type === "classFilter") return key === "rest" ? "Other classes" : (n.classes || []).join(", ") || "Its classes";
  if (n.type === "draw") return key === "rest" ? "Not in a line-up" : (n.lineups.find((lu) => lu.key === key) || {}).label;
  if (n.type === "rankingGroup") return (n.outs.find((o) => o.key === key) || {}).label;
  return null;
}
// The input end: a group's line-up, a Standings node's tier, a ranking read by Combined points or
// a Pooled ranking, or a qualifying ranking.
function inLabel(n, key) {
  if (key === "qualifying") return "Qualifying ranking";
  if (n.type === "rankingGroup") return (n.lineups[Number(key.slice(2))] || {}).label;
  if (n.type === "standings") return (n.tiers[Number(key.slice(1))] || {}).label;
  if (n.type === "points" || n.type === "pooled") return (n.rankings[Number(key.slice(1))] || {}).label;
  return null;
}
const end = (n, label) => (label && label !== nameOf(n) ? `${nameOf(n)} (${label})` : nameOf(n));

// Takes a node out of whichever session frame holds it.
function leaveFrames(graph, nodeId) {
  (graph.frames || []).forEach((f) => {
    f.nodes = (f.nodes || []).filter((id) => id !== nodeId);
    if (f.running && Array.isArray(f.running.sequence)) f.running.sequence = f.running.sequence.filter((id) => id !== nodeId);
  });
}

// Refuses a node a session can't hold.
function needsInSession(n) {
  if (!IN_SESSION.has(n.type)) throw new EditError(`${nameOf(n)} can't be in a session: only ranking groups, brackets and draws can.`, "NOT_FOR_SESSION");
}

// Puts a node in a session frame; a ranking group joins the end of its running order.
function joinFrame(graph, n, frame) {
  leaveFrames(graph, n.id);
  frame.nodes = (frame.nodes || []).concat([n.id]);
  if (n.type === "rankingGroup" && frame.running && Array.isArray(frame.running.sequence)) frame.running.sequence = frame.running.sequence.concat([n.id]);
}

// Refuses another Entrants node: an event has one list of entrants, with an output for each discipline.
function refuseSecondEntrants(graph) {
  if (Object.values(graph.nodes).some((n) => n.type === "entrants")) throw new EditError("The format already has its Entrants node.", "ONE_ENTRANTS");
}

// A new node of `type` at (x, y), in a session frame if one is named.
function addNode(graph, { type, x = 0, y = 0, session = null }) {
  if (!NEW_NODE[type]) throw new EditError(`There's no kind of node called "${type}".`, "UNKNOWN_TYPE");
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new EditError("A new node needs a place on the canvas.", "BAD_POSITION");
  if (type === "entrants") refuseSecondEntrants(graph);
  const frame = session == null ? null : sessionFrame(graph, session);
  if (frame) needsInSession({ type });
  const fields = NEW_NODE[type](graph);
  const base = type === "rankingGroup" ? `group-${fields.code.toLowerCase()}` : ID_BASE[type];
  const id = freeName(base, new Set(Object.keys(graph.nodes)));
  const n = { id, type, ...fields, x: Math.round(x), y: Math.round(y), ins: {} };
  graph.nodes[id] = n;
  if (type === "nodeGroup") rebuildGroup(graph, n, frame ? frame.id : null);
  else if (frame) joinFrame(graph, n, frame);
  return { note: `Added ${nameOf(n)}`, nodeId: id };
}

// Removes a node and every reference to it: wires, a session frame, its place among the results. A node
// group goes with everything inside it.
function removeNode(graph, { node }) {
  const n = need(graph, node);
  [n.id, ...innerIds(graph, n.id)].forEach((id) => {
    delete graph.nodes[id];
    dropWiresFrom(graph, id, null);
    leaveFrames(graph, id);
  });
  graph.results = (graph.results || []).filter((id) => id !== n.id);
  return { note: `Removed ${nameOf(n)}` };
}

// A copy's title: "Qualifying 2", or "Qualifying 3" when that is taken.
function copyTitle(graph, title) {
  const taken = new Set(Object.values(graph.nodes).map((n) => n.title));
  let i = 2;
  while (taken.has(`${title} ${i}`)) i++;
  return `${title} ${i}`;
}

// The session frame holding a node, or for a node group the frame its races are in.
function frameOf(graph, n) {
  const members = n.type === "nodeGroup" ? innerIds(graph, n.id) : [n.id];
  return (graph.frames || []).find((f) => (f.nodes || []).some((id) => members.includes(id))) || null;
}

// Copies the nodes named, as Blender's Shift+D does, `dx`/`dy` across the canvas. Wires between
// the copies are copied and wires into them from the rest of the format kept; wires out of them
// are not, since a second reader of a ranking forks it. A copy goes in its original's session.
// Each gets an id, title and (for a group) code of its own, and a board a name of its own. A
// node group is copied whole, its races built afresh from its settings; a node inside one goes
// only with its group. A draw's pilot moves and withdrawals stay behind, made for its
// own races. Nothing raced comes along: slots and locks are keyed by node id.
function duplicate(graph, { nodes: ids, dx = 40, dy = 40 }) {
  if (!Array.isArray(ids) || !ids.length) throw new EditError("Pick the nodes to duplicate.", "NOTHING_PICKED");
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new EditError("Copies need a place on the canvas.", "BAD_POSITION");
  const picked = [...new Set(ids)].map((id) => need(graph, id));
  const loose = picked.find((n) => n.parent && !picked.some((p) => p.id === n.parent));
  if (loose) throw new EditError(`${nameOf(loose)} is part of ${nameOf(graph.nodes[loose.parent])}: duplicate the bracket, or ungroup it first.`, "PART_OF_GROUP");
  const originals = picked.filter((n) => !n.parent);
  if (originals.some((n) => n.type === "entrants")) refuseSecondEntrants(graph);
  const taken = new Set(Object.keys(graph.nodes));
  const copyOf = {};
  originals.forEach((n) => {
    copyOf[n.id] = freeName(n.id, taken);
    taken.add(copyOf[n.id]);
  });
  const remap = (ref) => (copyOf[ref.node] ? { ...ref, node: copyOf[ref.node] } : ref);
  originals.forEach((n) => {
    const c = { ...clone(n), id: copyOf[n.id], x: (n.x || 0) + dx, y: (n.y || 0) + dy };
    c.ins = Object.fromEntries(Object.entries(n.ins || {}).map(([key, refs]) => [key, refs.map(remap)]));
    if (n.type === "rankingGroup") c.code = freeCode(graph);
    if (n.title) c.title = n.type === "rankingGroup" && n.title === `Group ${n.code}` ? `Group ${c.code}` : copyTitle(graph, n.title);
    if (n.type === "board" || n.type === "teamStandings") c.name = freeName(n.name, boardNames(graph));
    graph.nodes[c.id] = c;
  });
  originals.forEach((n) => {
    const c = graph.nodes[copyOf[n.id]];
    const frame = frameOf(graph, n);
    if (n.type === "nodeGroup") rebuildGroup(graph, c, frame ? frame.id : null);
    else if (frame) joinFrame(graph, c, frame);
  });
  return { note: `Duplicated ${originals.map(nameOf).join(", ")}`, nodeIds: originals.map((n) => copyOf[n.id]) };
}

// Unpacks a node group into ordinary nodes, for a one-off variant of its bracket. Its nodes keep
// their ids, so their races keep their slots; wires through the Group Input and Output are
// joined up past them.
function ungroup(graph, { node }) {
  const group = need(graph, node);
  if (group.type !== "nodeGroup") throw new EditError(`${nameOf(group)} isn't a node group.`, "NOT_A_GROUP");
  const inner = innerIds(graph, group.id).map((id) => graph.nodes[id]);
  const input = inner.find((m) => m.type === "groupInput");
  const output = inner.find((m) => m.type === "groupOutput");
  const into = (group.ins && group.ins.in) || [];
  Object.values(graph.nodes).forEach((n) => {
    Object.keys(n.ins || {}).forEach((key) => {
      n.ins[key] = n.ins[key].flatMap((r) => {
        if (input && r.node === input.id) return into;
        if (r.node === group.id) return (output && output.ins && output.ins[r.out]) || [];
        return [r];
      });
      if (!n.ins[key].length) delete n.ins[key];
    });
  });
  inner.forEach((m) => {
    delete m.parent;
    m.x = (m.x || 0) + (group.x || 0);
    m.y = (m.y || 0) + (group.y || 0);
  });
  [group, input, output].filter(Boolean).forEach((m) => {
    delete graph.nodes[m.id];
    leaveFrames(graph, m.id);
  });
  return { note: `Ungrouped ${nameOf(group)}` };
}

// Wires an output into an input. A draw, board, reroute or qualifying ranking takes one wire, so
// a new one replaces the old; a line-up or tier takes several. Sending one output to two
// races is allowed here and flagged by the checks, so a rewire can pass through it.
function connect(graph, { from, to }, { disciplines }) {
  const source = need(graph, from && from.node);
  const target = need(graph, to && to.node);
  if (source.id === target.id) throw new EditError("A node can't feed itself.", "SELF");
  if (!outputKeys(source, disciplines).includes(from.out)) throw new EditError(`${nameOf(source)} has no output "${from.out}".`, "UNKNOWN_SOCKET");
  if (!inputKeys(target).includes(to.in)) throw new EditError(`${nameOf(target)} has no input "${to.in}".`, "UNKNOWN_SOCKET");
  target.ins = target.ins || {};
  const refs = target.ins[to.in] || [];
  if (refs.some((r) => r.node === source.id && r.out === from.out)) throw new EditError("Those two are already wired together.", "ALREADY_WIRED");
  const ref = { node: source.id, out: from.out };
  target.ins[to.in] = takesOneWire(target, to.in) ? [ref] : refs.concat([ref]);
  return { note: `Wired ${end(source, outLabel(source, from.out, disciplines))} into ${end(target, inLabel(target, to.in))}` };
}

// Cuts one wire.
function disconnect(graph, { from, to }, { disciplines }) {
  const source = need(graph, from && from.node);
  const target = need(graph, to && to.node);
  const refs = (target.ins || {})[to.in] || [];
  const kept = refs.filter((r) => !(r.node === source.id && r.out === from.out));
  if (kept.length === refs.length) throw new EditError("There's no such wire.", "NO_WIRE");
  if (kept.length) target.ins[to.in] = kept;
  else delete target.ins[to.in];
  return { note: `Cut the wire from ${end(source, outLabel(source, from.out, disciplines))} into ${end(target, inLabel(target, to.in))}` };
}

// What each type lets the side panel change. Line-ups, outputs, tiers and rankings are changed in place,
// one list at a time; their keys stay, because wires and hand changes name them.
const SETTABLE = {
  entrants: ["title"],
  draw: ["title", "seeding", "enoughForAll", "fill", "lineups"],
  rankingGroup: ["title", "code", "stage", "rankingMode", "raceDistance", "scoringLaps", "repeats", "combine", "wins", "winNeedsDistance", "points", "rankByLineup", "lastLineupFirst", "judging", ...RACE_RULE_FIELDS, "lineups", "outs"],
  standings: ["title", "rule", "tiers"],
  points: ["title", "rankings"],
  pooled: ["title", "combine", "points", "rankings"],
  teamStandings: ["title", "name", "scoring", "counting", "points"],
  classFilter: ["title", "classes"],
  nodeGroup: ["title", "bracket", "doubleElimination", "smallFinal", "raceDistance", "final", "reset", "ironman", "rule", "judging", ...RACE_RULE_FIELDS],
  board: ["title", "name"],
  reroute: [],
};
const ITEM_FIELDS = {
  draw: { lineups: { label: "string", seats: "number" } },
  rankingGroup: { lineups: { label: "string", code: "string", seats: "number" }, outs: { label: "string", from: "number", to: "number" } },
  standings: { tiers: { label: "string", elim: "boolean" } },
  points: { rankings: { label: "string", points: "numbers" } },
  pooled: { rankings: { label: "string" } },
};
const FIELD_WORDS = {
  code: "code",
  classes: "classes",
  seeding: "seeding",
  enoughForAll: "how many line-ups there are",
  fill: "how line-ups fill",
  rankingMode: "scoring",
  judging: "judging",
  raceDistance: "race distance",
  scoringLaps: "scoring laps",
  repeats: "repeats",
  combine: "how rounds combine",
  stage: "stage",
  wins: "wins needed",
  winNeedsDistance: "what counts as a win",
  points: "points",
  rankByLineup: "how pilots are ranked",
  lastLineupFirst: "which line-up flies first",
  lineups: "line-ups",
  outs: "outputs",
  rule: "knockout places",
  tiers: "tiers",
  rankings: "rankings",
  name: "board name",
  bracket: "bracket",
  doubleElimination: "double elimination",
  smallFinal: "small final",
  final: "final",
  reset: "grand-final reset",
  ironman: "Ironman",
  scoring: "scoring",
  counting: "pilots who count",
  timeLimitSeconds: "time limit",
  windowSeconds: "window to finish a lap",
  minLapSeconds: "minimum lap",
  countdown: "countdown",
};
const LIST_WORDS = { lineups: "line-up", outs: "output", tiers: "tier", rankings: "ranking" };

// One list's new items, keeping each item's key and taking only the fields that can change.
function mergeItems(n, list, value) {
  const fields = ITEM_FIELDS[n.type][list];
  if (!Array.isArray(value) || value.length !== n[list].length) throw new EditError(`Add or remove ${LIST_WORDS[list]}s one at a time.`, "LIST_LENGTH");
  return n[list].map((item, i) => {
    const next = { ...item };
    Object.entries(fields).forEach(([field, kind]) => {
      if (!isMap(value[i]) || !(field in value[i])) return;
      const v = value[i][field];
      // An output that runs to the last place has no `to`.
      const ok = kind === "numbers" ? Array.isArray(v) && v.every(Number.isFinite) : typeof v === kind || (field === "to" && v === null);
      if (!ok) throw new EditError(`A ${LIST_WORDS[list]}'s ${field} is the wrong kind of value.`, "BAD_VALUE");
      next[field] = kind === "string" ? v.trim() : v;
    });
    return next;
  });
}

// A draw's seats carry on into the group line-ups each of its line-ups fills alone,
// so a field resized at the draw needs no second edit at every group. Answers the groups whose
// seats followed.
function followSeats(graph, draw, before) {
  const followed = new Set();
  draw.lineups.forEach((lu, i) => {
    if (lu.seats === before[i].seats) return;
    soleConsumers(graph, draw.id, lu.key).forEach(({ groupId, li }) => {
      graph.nodes[groupId].lineups[li].seats = lu.seats;
      followed.add(nameOf(graph.nodes[groupId]));
    });
  });
  return [...followed];
}

// Changes a node's settings. Values are checked by validateGraph when the result is saved,
// so the refusal names the rule it breaks.
function updateNode(graph, { node, set }) {
  const n = need(graph, node);
  if (!isMap(set) || !Object.keys(set).length) throw new EditError("There's nothing to change.", "NOTHING");
  const unknown = Object.keys(set).filter((field) => !SETTABLE[n.type].includes(field));
  if (unknown.length) throw new EditError(`${nameOf(n)} has no setting "${unknown[0]}".`, "UNKNOWN_SETTING");
  const before = nameOf(n);
  const lineupsBefore = n.lineups;
  Object.entries(set).forEach(([field, value]) => {
    if (ITEM_FIELDS[n.type] && ITEM_FIELDS[n.type][field]) n[field] = mergeItems(n, field, value);
    else if (field === "title" || field === "name") {
      if (typeof value !== "string" || !value.trim()) throw new EditError(`${before} needs a ${field === "name" ? "board name" : "name"}.`, "BAD_VALUE");
      n[field] = value.trim();
    } else if (field === "code" || field === "stage") {
      if (typeof value !== "string") throw new EditError(`${before}'s ${field} has to be text.`, "BAD_VALUE");
      if (field === "stage" && !value.trim()) delete n.stage;
      else n[field] = value.trim();
    } else n[field] = value;
  });
  // A new bracket brings its rule book's final and knockout places, unless the edit names them,
  // and is double elimination if that is all its rule book has.
  const def = n.type === "nodeGroup" && "bracket" in set ? bracketDefinition(n.bracket) : null;
  if (def) {
    if (!("final" in set)) n.final = def.defaultFinal || "single";
    if (!("rule" in set)) n.rule = def.rule;
    if (!("reset" in set)) n.reset = false;
    if (!("ironman" in set)) n.ironman = false;
    if (!def.singleElimination && !("doubleElimination" in set)) Object.assign(n, { doubleElimination: true, smallFinal: false });
  }
  // Single elimination brings the small final FAI's charts have; double elimination has none,
  // and a grand-final reset needs a losers' side.
  if (n.type === "nodeGroup" && "doubleElimination" in set) {
    if (!("smallFinal" in set)) n.smallFinal = !n.doubleElimination;
    if (!n.doubleElimination && !("reset" in set)) n.reset = false;
  }
  // A rule book with only double elimination has no single-elimination chart to build.
  if (n.type === "nodeGroup" && n.doubleElimination === false && !SINGLE_BRACKETS.includes(n.bracket)) {
    throw new EditError(`The rule book for this bracket (${BRACKET_NAMES[n.bracket] || n.bracket}) has only double elimination.`, "DOUBLE_ONLY");
  }
  // A node group's settings are what it is built from, so a change rebuilds what is inside it.
  if (n.type === "nodeGroup" && Object.keys(set).some((f) => f !== "title")) rebuildGroup(graph, n);
  const followed = n.type === "draw" && "lineups" in set ? followSeats(graph, n, lineupsBefore) : [];
  const changed = Object.keys(set).filter((f) => f !== "title").map((f) => FIELD_WORDS[f]);
  if (followed.length) changed[changed.indexOf("line-ups")] = `line-ups, and the seats in ${followed.join(", ")}`;
  const renamed = "title" in set && n.title !== before;
  if (renamed && changed.length) return { note: `Renamed ${before} to ${n.title}, and changed: ${changed.join(", ")}` };
  if (renamed) return { note: `Renamed ${before} to ${n.title}` };
  return { note: changed.length ? `Changed ${before}: ${changed.join(", ")}` : `Changed ${before}` };
}

// Refuses adding or removing a line-up where a draw makes its own, there or in the group it fills.
function refuseMade(graph, n, list) {
  const draw = list === "lineups" ? madeBy(graph, n) : null;
  if (!draw) return;
  throw new EditError(`${nameOf(draw)} makes enough line-ups for everyone. To add or remove one yourself, set its Line-ups to A list you make.`, "MADE_BY_DRAW");
}

// Adds a line-up, output, tier or ranking at the end, sized and named after the one before it. A heat
// draw's new line-up goes into the group it fills heat for heat too, wired.
function addItem(graph, { node, list }) {
  const n = need(graph, node);
  if (!(ITEM_FIELDS[n.type] || {})[list]) throw new EditError(`${nameOf(n)} has no ${list} to add to.`, "UNKNOWN_LIST");
  refuseMade(graph, n, list);
  if (n.type === "draw") {
    const { item, filled } = addDrawLineup(graph, n);
    return { note: filled ? `Added ${item.label} to ${nameOf(n)} and ${nameOf(filled)}, wired together` : `Added ${item.label} to ${nameOf(n)}` };
  }
  const items = n[list];
  const last = items[items.length - 1] || {};
  let item;
  if (list === "lineups") {
    item = { label: nextLineup(items, "label", "Heat "), code: nextLineup(items, "code", "H"), seats: last.seats || 6 };
  } else if (list === "outs") {
    item = { key: freeKey("cut", new Set(items.map((o) => o.key)), items.length + 1), label: "Rest", role: "flow", from: Number.isInteger(last.to) ? last.to : 0, to: null };
  } else if (n.type === "points") {
    item = { label: `Ranking ${items.length + 1}`, points: [...(last.points || [])] };
  } else if (n.type === "pooled") {
    item = { label: `Ranking ${items.length + 1}` };
  } else {
    item = { label: `Tier ${items.length + 1}`, elim: false };
  }
  n[list] = items.concat([item]);
  return { note: `Added ${item.label} to ${nameOf(n)}` };
}

// Removes a line-up, output, tier or ranking, with the wires that named it. A heat
// draw's line-up goes from the group it fills heat for heat too. `removedLineup` names the
// group line-up that went, whose locks the service moves along with the ones after it.
function removeItem(graph, { node, list, index }) {
  const n = need(graph, node);
  if (!(ITEM_FIELDS[n.type] || {})[list]) throw new EditError(`${nameOf(n)} has no ${list} to remove.`, "UNKNOWN_LIST");
  if (!Number.isInteger(index) || index < 0 || index >= n[list].length) throw new EditError(`${nameOf(n)} has no such ${LIST_WORDS[list]}.`, "NOT_FOUND");
  if (n[list].length === 1) throw new EditError(`${nameOf(n)} needs at least one ${LIST_WORDS[list]}.`, "LAST_ONE");
  refuseMade(graph, n, list);
  const item = n[list][index];
  const label = item.label || item.key;
  if (n.type === "draw") {
    const filled = dropDrawLineup(graph, n, index);
    if (!filled) return { note: `Removed ${label} from ${nameOf(n)}` };
    return { note: `Removed ${label} from ${nameOf(n)} and ${nameOf(filled)}`, removedLineup: { node: filled.id, index } };
  }
  if (list === "lineups") {
    dropGroupLineup(n, index);
    return { note: `Removed ${label} from ${nameOf(n)}`, removedLineup: { node: n.id, index } };
  }
  n[list] = n[list].filter((x, i) => i !== index);
  if (list === "outs") dropWiresFrom(graph, n.id, item.key);
  else closeGap(n, list === "tiers" ? "t" : "r", index);
  return { note: `Removed ${label} from ${nameOf(n)}` };
}

// Says which session runs a node, or none. A node group's races move together, in their order.
function setSession(graph, { node, session }, { sessionNames = {} }) {
  const n = need(graph, node);
  needsInSession(n);
  if (n.type === "nodeGroup") {
    const frame = session == null ? null : sessionFrame(graph, session);
    innerIds(graph, n.id).forEach((id) => leaveFrames(graph, id));
    rebuildGroup(graph, n, frame ? frame.id : null);
  } else if (session == null) leaveFrames(graph, n.id);
  else joinFrame(graph, n, sessionFrame(graph, session));
  return { note: session == null ? `Took ${nameOf(n)} out of its session` : `Put ${nameOf(n)} in ${sessionNames[session] || session}` };
}

// A session's running order: linear (one group at a time) or interleaved, and its groups'
// order. The groups themselves come and go with setSession. A bracket moves as one, its races
// in its own order.
function updateSession(graph, { session, set }, { sessionNames = {} }) {
  const frame = sessionFrame(graph, session);
  if (!isMap(set) || !Object.keys(set).some((k) => k === "order" || k === "sequence")) throw new EditError("There's nothing to change.", "NOTHING");
  frame.running = { ...(frame.running || {}) };
  if ("order" in set) frame.running.order = set.order;
  if ("sequence" in set) {
    if (!Array.isArray(set.sequence)) throw new EditError("The running order has to be a list of groups.", "BAD_VALUE");
    const split = misorderedBracket(graph, set.sequence);
    if (split) throw new EditError(`${nameOf(split)}'s races run in the bracket's own order, so it moves as one.`, "BRACKET_ORDER");
    frame.running.sequence = set.sequence;
  }
  return { note: `Changed the running order of ${sessionNames[session] || session}` };
}

// A session frame for a session the service has found or made.
function addSession(graph, { name, sessionId }) {
  if (!Number.isInteger(sessionId)) throw new EditError("A session needs a session to run in.", "BAD_SESSION");
  const slug = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "session";
  const id = freeName(slug, new Set((graph.frames || []).map((f) => f.id)));
  graph.frames = (graph.frames || []).concat([{ id, sessionId, nodes: [], running: { order: "linear", sequence: [] } }]);
  return { note: `Added a session: ${name}`, frameId: id };
}

// Takes a session out of the set it takes turns in, which ends when only one is left.
function leaveTurns(graph, session) {
  if (!graph.turns) return;
  graph.turns = graph.turns.map((set) => ({ ...set, sessions: set.sessions.filter((id) => id !== session) })).filter((set) => set.sessions.length > 1);
}

// Sets which sessions take turns with `session` (`others`, none to run it on its own), and whether they swap by round or by
// race. They are brought together in the running order. One that takes turns with others already has to leave them first.
function setTurns(graph, { session, others = [], by = "round" }, { sessionNames = {} }) {
  const called = (id) => sessionNames[id] || id;
  const frame = sessionFrame(graph, session);
  if (!Array.isArray(others) || !TURNS_BY.includes(by)) throw new EditError(`Sessions take turns by ${TURNS_BY.join(" or by ")}.`, "BAD_VALUE");
  const own = turnsOf(graph, frame.id);
  const asked = new Set([frame.id, ...others.map((id) => sessionFrame(graph, id).id)]);
  const elsewhere = [...asked].find((id) => turnsOf(graph, id) && turnsOf(graph, id) !== own);
  if (elsewhere) throw new EditError(`${called(elsewhere)} takes turns with other sessions. Take it out of those first.`, "TAKES_TURNS");
  const rest = (graph.turns || []).filter((set) => set !== own);
  if (asked.size < 2) {
    graph.turns = rest;
    return { note: `${called(frame.id)} no longer takes turns` };
  }
  graph.frames = broughtTogether(graph, graph.frames, [...asked]);
  const sessions = graph.frames.filter((f) => asked.has(f.id)).map((f) => f.id);
  graph.turns = [...rest, { sessions, by }];
  return { note: `${new Intl.ListFormat("en-GB").format(sessions.map(called))} take turns, ${by} by ${by}` };
}

// Refuses sessions taking turns where one waits for another's results, whichever edit made it so.
function refuseWaiting(graph, { sessionNames = {} }) {
  const found = waitingInSet(graph);
  if (!found) return;
  const [waiting, on] = [found.waiting, found.on].map((id) => sessionNames[id] || id);
  throw new EditError(`${waiting} waits for ${on}'s results, so they can't take turns.`, "WAITS");
}

// Takes a session out of the format; its nodes stay, unframed.
function removeSession(graph, { session }, { sessionNames = {} }) {
  sessionFrame(graph, session);
  graph.frames = graph.frames.filter((f) => f.id !== session);
  leaveTurns(graph, session);
  return { note: `Took ${sessionNames[session] || session} out of the format` };
}

// Makes a Standings node one of the event's results, or with `isResult` false no longer one.
function setResult(graph, { node, isResult = true }) {
  const n = need(graph, node);
  if (n.type !== "standings") throw new EditError("An event result has to be a Standings node.", "NOT_STANDINGS");
  const others = (graph.results || []).filter((id) => id !== n.id);
  graph.results = isResult ? [...others, n.id] : others;
  return { note: isResult ? `Made ${nameOf(n)} an event result` : `${nameOf(n)} is no longer an event result` };
}

const EDITS = { addNode, removeNode, duplicate, ungroup, connect, disconnect, updateNode, addItem, removeItem, setSession, updateSession, addSession, removeSession, setTurns, setResult };

// A node inside a node group is built from the group's settings, so an edit naming one is
// refused: change the group, or ungroup it first.
function refuseInner(graph, edit) {
  const named = [edit.node, edit.from && edit.from.node, edit.to && edit.to.node].filter((id) => typeof id === "string");
  const inner = named.map((id) => (Object.prototype.hasOwnProperty.call(graph.nodes, id) ? graph.nodes[id] : null)).find((n) => n && n.parent);
  if (!inner) return;
  const group = graph.nodes[inner.parent];
  throw new EditError(`${nameOf(inner)} is part of ${nameOf(group)}: change it from the bracket's settings, or ungroup it first.`, "PART_OF_GROUP");
}

// Applies one edit to a copy of the graph. `context.sessionNames` maps frame ids to session
// names for the note, and `context.disciplines` are the event's. Answers { graph, note } plus `nodeId`, `nodeIds` or `frameId` for what it added.
function applyEdit(graph, edit, context = {}) {
  const fn = edit && Object.prototype.hasOwnProperty.call(EDITS, edit.op) ? EDITS[edit.op] : null;
  if (!fn) throw new EditError(`There's no edit called "${edit && edit.op}".`, "UNKNOWN_EDIT");
  const next = clone(graph);
  next.nodes = next.nodes || {};
  refuseInner(next, edit);
  const made = fn(next, edit, { disciplines: [{ key: "out", name: null }], ...context });
  refuseWaiting(next, context);
  return { graph: next, ...made };
}

module.exports = { applyEdit, EditError, outLabel };
