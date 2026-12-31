"use strict";

// Sessions that take turns (docs/ideas/entrants.md, "Taking turns"). `graph.turns` lists them, each
// `{ sessions, by }`: the frames that share the track, and whether they swap by "round" or by "race".
// They run as one block, in the order of their frames.

const TURNS_BY = ["round", "race"];

// The set a session frame takes turns in, or null when it runs on its own.
const turnsOf = (graph, frameId) => (graph.turns || []).find((set) => set.sessions.includes(frameId)) || null;

// `frames` as the blocks they run in, each `{ frames, by }`, `by` null for a session on its own. A set
// runs where the first of its sessions does.
function blocksOf(graph, frames = graph.frames || []) {
  const blocks = [];
  frames.forEach((frame) => {
    const set = turnsOf(graph, frame.id);
    if (!set) blocks.push({ frames: [frame], by: null });
    else if (!blocks.some((block) => block.set === set)) blocks.push({ set, frames: frames.filter((f) => set.sessions.includes(f.id)), by: set.by });
  });
  return blocks.map(({ frames: held, by }) => ({ frames: held, by }));
}

// `frames` with those taking turns side by side, as they run.
const inBlocks = (graph, frames) => blocksOf(graph, frames).flatMap((block) => block.frames);

// The ids of the frames that are active when `frameId` is: those it takes turns with, and itself.
const activeWith = (graph, frameId) => turnsOf(graph, frameId)?.sessions ?? [frameId];

// The ids of the other session frames `frame`'s races wait for: those holding a ranking group
// upstream of anything in `frame`, through any wire. A bracket's races reach outside it through
// the bracket's own input. Running `frame` before one of these would stop the running order at
// its first race, waiting for pilots who can't be known yet.
function framesWaitedOn(graph, frame) {
  const frameOf = new Map();
  (graph.frames || []).forEach((f) => (f.nodes || []).forEach((id) => frameOf.set(id, f.id)));
  const waited = new Set();
  const seen = new Set();
  const stack = [...(frame.nodes || [])];
  while (stack.length) {
    const id = stack.pop();
    const n = graph.nodes[id];
    if (!n || seen.has(id)) continue;
    seen.add(id);
    const home = frameOf.get(id);
    if (home && home !== frame.id && n.type === "rankingGroup") waited.add(home);
    Object.values(n.ins || {}).forEach((refs) => (refs || []).forEach((ref) => stack.push(ref.node)));
    if (n.type === "groupInput" && n.parent) stack.push(n.parent);
  }
  return waited;
}

// Two sessions of one set where the first waits for the second's results, as `{ waiting, on }` frame ids, or null. They
// can't take turns: the first has nobody to fly until the second is over.
function waitingInSet(graph) {
  for (const { sessions } of graph.turns || []) {
    for (const id of sessions) {
      const frame = (graph.frames || []).find((f) => f.id === id);
      const waited = frame ? framesWaitedOn(graph, frame) : new Set();
      const on = sessions.find((other) => other !== id && waited.has(other));
      if (on) return { waiting: id, on };
    }
  }
  return null;
}

// `frames` with a set's sessions brought together where the first of them is. Sessions between them that one of the set
// waits for go before it.
function broughtTogether(graph, frames, sessions) {
  const isIn = (f) => sessions.includes(f.id);
  const members = frames.filter(isIn);
  const waited = new Set(members.flatMap((f) => [...framesWaitedOn(graph, f)]));
  const first = frames.indexOf(members[0]);
  const after = frames.slice(first).filter((f) => !isIn(f));
  return [...frames.slice(0, first), ...after.filter((f) => waited.has(f.id)), ...members, ...after.filter((f) => !waited.has(f.id))];
}

// The slots of sessions taking turns in one order, from `rounds`, each session's list of rounds of slots. Race by race
// they swap within a round and start the next together, so nobody gets rounds ahead.
function inTurns(rounds, by) {
  const most = Math.max(0, ...rounds.map((own) => own.length));
  return Array.from({ length: most }, (_, turn) => {
    const now = rounds.map((own) => own[turn] || []);
    if (by === "round") return now.flat();
    const races = Math.max(0, ...now.map((slots) => slots.length));
    return Array.from({ length: races }, (_race, i) => now.flatMap((slots) => slots.slice(i, i + 1))).flat();
  }).flatMap((slots, turn) => slots.map((slot) => ({ ...slot, turn: turn + 1 })));
}

// Session names apart from the words they share at the end: "Pro" and "Sport", sharing "Qualifying".
function toldApart(names) {
  const words = names.map((name) => name.split(" "));
  const atEnd = (n) => new Set(words.map((own) => (own.length > n ? own[own.length - n] : null)));
  let shared = 0;
  while (names.length > 1 && atEnd(shared + 1).size === 1 && !atEnd(shared + 1).has(null)) shared += 1;
  return { parts: words.map((own) => own.slice(0, own.length - shared).join(" ")), shared: words[0].slice(words[0].length - shared) };
}

// What sessions that run together are called: "Pro and Sport Qualifying".
function calledTogether(names) {
  const { parts, shared } = toldApart(names);
  return [new Intl.ListFormat("en-GB").format(parts), ...shared].join(" ");
}

module.exports = { TURNS_BY, activeWith, blocksOf, broughtTogether, calledTogether, framesWaitedOn, inBlocks, inTurns, toldApart, turnsOf, waitingInSet };
