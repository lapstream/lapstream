const test = require("node:test");
const assert = require("node:assert");

const { evaluateFormat, dryRun } = require("../services/formatEngine");
const { applyEdit } = require("../services/formatEngine/edits");
const { getPreset, listPresets } = require("../services/formatEngine/presets");
const { BRACKET_NAMES } = require("../services/formatEngine/brackets");
const { serializeEvaluation } = require("../services/formatEngine/serialize");
const { fitLineups } = require("../services/formatEngine/fitLineups");
const { championship, formatsOf } = require("./formatFixture");

// A line-up nobody can be in isn't a race (docs/design/lineups-that-fit.md): the running order goes
// past it. One whose pilots may still come is a race, and waits.

// A built-in format with `count` pilots entered, every other one in the class split's Spec class.
function formatFor(preset, count) {
  const graph = JSON.parse(JSON.stringify(getPreset(preset).graph));
  const { entrants } = graph.nodes;
  entrants.pilots = Array.from({ length: count }, (_, i) => i + 1);
  entrants.classes = Object.fromEntries(entrants.pilots.filter((id) => id % 2 === 0).map((id) => [id, "Spec"]));
  graph.frames.forEach((frame, i) => {
    frame.sessionId = i + 1;
  });
  return graph;
}

// Qualifying into finals A to D, each a group of its own: a format that keeps its empty finals.
const boxedFinals = (count) =>
  championship({ entrants: Array.from({ length: count }, (_, i) => i + 1), qualifyingSessionId: 1, finalsSessionId: 2, heats: 6 });

// Plays a format to its end with two rounds of anything open, and evaluates where that leaves it.
function play(graph, options = {}) {
  const { state } = dryRun(graph, {}, { formats: formatsOf(graph), then: "end", rounds: 2, ...options });
  return { state, ...evaluateFormat(graph, state) };
}

const stateOf = (order, groupId, li = null) => order.slots.filter((sl) => sl.group === groupId && (li == null || sl.li === li)).map((sl) => sl.state);

// What is wrong with a format played to its end, or null: it stopped early, or somebody has no
// settled place.
function problemWith(graph) {
  const { ev, order } = play(graph);
  if (order.blocked) return `stopped at ${order.blocked.code}`;
  const { pilots } = graph.nodes.entrants;
  const placed = ev.out({ node: graph.sink, out: "out" }).items;
  const settled = new Set(placed.filter((it) => it.p && it.st === "final").map((it) => Number(it.p)));
  const missing = pilots.filter((id) => !settled.has(id)).length;
  return missing || placed.length !== pilots.length ? `${missing} without a settled place, ${placed.length} places` : null;
}

const seatsIn = (draw) => draw.lineups.reduce((sum, lu) => sum + lu.seats, 0);

// The built-in formats with qualifying, up to the seats they come with and given the line-ups an
// event building one gets; finals in a group each; and each bracket seeded straight from the entrants.
const FORMATS = [
  ["finals in a group each", 36, boxedFinals],
  ...listPresets()
    .filter((p) => getPreset(p.key).graph.nodes["qualifying-draw"])
    .map((p) => [p.key, seatsIn(getPreset(p.key).graph.nodes["qualifying-draw"]), (count) => fitLineups(formatFor(p.key, count)).graph]),
  ...Object.keys(BRACKET_NAMES).map((bracket) => [
    `bracket ${bracket}`,
    Number(bracket.match(/\d+$/)[0]),
    (count) => applyEdit(formatFor("heads-up-knockout", count), { op: "updateNode", node: "bracket", set: { bracket } }).graph,
  ]),
];

FORMATS.forEach(([name, most, build]) => {
  test(`${name} runs to a full result with any number of pilots from 2 to ${most}`, () => {
    const problems = [];
    for (let count = 2; count <= most; count++) {
      const problem = problemWith(build(count));
      if (problem) problems.push(`${count} pilots: ${problem}`);
    }
    assert.deepStrictEqual(problems, []);
  });
});

test("a final nobody reaches is not needed from the start, and comes back when more pilots enter", () => {
  const twelve = evaluateFormat(boxedFinals(12), {});
  assert.deepStrictEqual(new Set([...stateOf(twelve.order, "final-C"), ...stateOf(twelve.order, "final-D")]), new Set(["not-needed"]));
  assert.ok(stateOf(twelve.order, "final-B").every((state) => state === "wait"), "its pilots aren't known, but there will be some");

  const thirteen = evaluateFormat(boxedFinals(13), {});
  assert.ok(stateOf(thirteen.order, "final-C").every((state) => state === "wait"));
});

test("a final that gets a pilot after the order has passed it is skipped, not run late", () => {
  const graph = boxedFinals(13);
  graph.nodes["finals-seeding"].withdrawn = [String(graph.nodes.entrants.pilots[0])];
  // Two rounds of six heats, then the first of the B Final's races.
  const { state } = dryRun(graph, {}, { formats: formatsOf(graph), races: 13, rounds: 2 });
  assert.ok(state.runs["final-B:1:0"], "the C Final had nobody in it, so the B Final went first");
  graph.nodes["finals-seeding"].withdrawn = [];
  const { order } = evaluateFormat(graph, state);
  assert.deepStrictEqual(stateOf(order, "final-C"), ["skipped", "ready", "ready"]);
  assert.strictEqual(order.next.group, "final-A");
});

test("a class's finals wait while the class filter does, then an empty one is not needed", () => {
  const graph = formatFor("class-split", 12);
  graph.nodes.entrants.classes = { 1: "Spec", 2: "Spec" };
  const before = evaluateFormat(graph, {});
  assert.ok(stateOf(before.order, "spec-finals", 1).every((state) => state === "wait"), "nobody can say yet how many are in Spec");
  assert.ok(!before.checks.some((c) => c.code === "empty"));

  const after = play(graph);
  assert.deepStrictEqual(new Set(stateOf(after.order, "spec-finals", 1)), new Set(["not-needed"]));
});

test("a heat drawn by hand waits while there are pilots to place, and so does everything after it", () => {
  const graph = boxedFinals(12);
  const draw = graph.nodes["qualifying-draw"];
  draw.seeding = "hand";
  draw.hand = { H1: graph.nodes.entrants.pilots.slice(0, 6) };
  const before = evaluateFormat(graph, {});
  assert.strictEqual(before.order.next.code, "H1");
  assert.ok(stateOf(before.order, "qualifying").includes("wait"), "six pilots could still go in any heat");
  assert.ok(stateOf(before.order, "final-B").every((state) => state === "wait"));

  draw.hand.H2 = graph.nodes.entrants.pilots.slice(6);
  const after = evaluateFormat(graph, {});
  assert.deepStrictEqual(stateOf(after.order, "qualifying"), ["next", "ready", "not-needed", "not-needed", "not-needed", "not-needed"]);
});

test("open rounds go on past a heat with nobody in it", () => {
  const graph = formatFor("one-final", 5);
  const { state } = dryRun(graph, {}, { formats: formatsOf(graph), races: 5, rounds: 9 });
  const { order } = evaluateFormat(graph, { runs: state.runs, locks: state.locks });
  assert.strictEqual(order.next.round, 2);
});

test("a format with nobody entered yet waits, rather than needing no races", () => {
  const { order } = evaluateFormat(boxedFinals(0), {});
  assert.ok(order.slots.every((sl) => sl.state === "wait"));
});

test("an empty final says it won't run, and doesn't count among the format's problems", () => {
  const graph = boxedFinals(12);
  const result = evaluateFormat(graph, {});
  const empty = result.checks.filter((c) => c.code === "empty");
  assert.deepStrictEqual(empty.map((c) => [c.level, c.node]), [["info", "final-C"], ["info", "final-D"]]);
  const { nodes } = serializeEvaluation(graph, result);
  assert.deepStrictEqual(["final-B", "final-C"].map((id) => [nodes[id].state, nodes[id].lineups[0].empty]), [["waiting", false], ["not-needed", true]]);
});
