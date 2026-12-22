const test = require("node:test");
const assert = require("node:assert");

const { deal, dryRun, evaluateFormat } = require("../services/formatEngine");
const { applyEdit } = require("../services/formatEngine/edits");
const { fitLineups } = require("../services/formatEngine/fitLineups");
const { getPreset } = require("../services/formatEngine/presets");
const { serializeEvaluation } = require("../services/formatEngine/serialize");
const { validateGraph } = require("../services/formatEngine/validate");
const { championship, formatsOf } = require("./formatFixture");

// A draw that makes enough line-ups for everyone (`enoughForAll`), and how a draw fills them
// (`fill`). See docs/design/lineups-that-fit.md.

const entered = (count) => Array.from({ length: count }, (_, i) => i + 1);

// A built-in format with `count` pilots and both kinds of draw making their own line-ups. The class
// split's Spec class is every third pilot.
function formatFor(preset, count) {
  const graph = JSON.parse(JSON.stringify(getPreset(preset).graph));
  graph.frames.forEach((frame, i) => {
    frame.sessionId = i + 1;
  });
  const draws = Object.values(graph.nodes).filter((n) => n.type === "draw");
  draws.forEach((n) => Object.assign(n, { enoughForAll: true }));
  return enter(graph, count);
}

function enter(graph, count) {
  const next = JSON.parse(JSON.stringify(graph));
  const { entrants } = next.nodes;
  entrants.pilots = entered(count);
  entrants.classes = Object.fromEntries(entrants.pilots.filter((id) => id % 3 === 0).map((id) => [id, "Spec"]));
  return next;
}

const sizes = (ev, id) => ev.info[id].lus.map((l) => l.seats.length);
const labels = (graph, id) => graph.nodes[id].lineups.map((lu) => lu.label);
const sessionIds = [1, 2, 3];

test("every number of pilots gets a seat in qualifying and in the finals, with no line-up to spare", () => {
  for (let count = 1; count <= 40; count++) {
    const { graph } = fitLineups(formatFor("one-final", count));
    assert.deepStrictEqual(validateGraph(graph, { sessionIds }), []);
    const { ev } = evaluateFormat(graph, {});
    const lineups = Math.ceil(count / 6);
    ["qualifying", "finals"].forEach((id) => assert.strictEqual(sizes(ev, id).length, lineups, `${count} pilots, ${id}`));
    ["qualifying-draw", "finals-seeding"].forEach((id) => assert.strictEqual(ev.info[id].outs.rest.items.length, 0, `${count} pilots, ${id}`));
    assert.ok(sizes(ev, "finals").every((n) => n > 0), `${count} pilots`);
  }
});

test("line-ups come and go at the end, named after the one before, with the group they fill", () => {
  const five = fitLineups(formatFor("one-final", 30)).graph;
  assert.deepStrictEqual(labels(five, "finals-seeding"), ["A Final", "B Final", "C Final", "D Final", "E Final"]);
  assert.deepStrictEqual(five.nodes.finals.lineups.map((lu) => lu.code), ["A", "B", "C", "D", "E"]);
  assert.deepStrictEqual(five.nodes.finals.ins.lu4, [{ node: "finals-seeding", out: "E" }]);
  const { graph: two, notes } = fitLineups(enter(five, 12));
  assert.deepStrictEqual(labels(two, "finals"), ["A Final", "B Final"]);
  assert.deepStrictEqual(Object.keys(two.nodes.finals.ins), ["lu0", "lu1"]);
  assert.deepStrictEqual(notes, ["Qualifying draw now has 2 line-ups", "Finals seeding now has 2 line-ups"]);
  assert.deepStrictEqual(fitLineups(two).notes, []);
  assert.strictEqual(labels(fitLineups(enter(two, 0)).graph, "finals").length, 2, "nobody entered keeps what there is");
});

test("the seats decide how many, and a class's letters carry on inside its name", () => {
  const seats = (graph, n) => {
    const { lineups } = graph.nodes["finals-seeding"];
    return applyEdit(graph, { op: "updateNode", node: "finals-seeding", set: { lineups: lineups.map((lu) => ({ ...lu, seats: n })) } }).graph;
  };
  const sixes = fitLineups(formatFor("one-final", 12)).graph;
  const fours = fitLineups(seats(sixes, 4)).graph;
  assert.deepStrictEqual(fours.nodes.finals.lineups.map((lu) => lu.seats), [4, 4, 4]);
  const { nodes } = fitLineups(formatFor("class-split", 60)).graph;
  assert.deepStrictEqual(nodes["spec-finals"].lineups.map((lu) => lu.code), ["SA", "SB", "SC", "SD"]);
  assert.deepStrictEqual(nodes["spec-seeding"].lineups.map((lu) => lu.label).slice(0, 4), ["Spec A Final", "Spec B Final", "Spec C Final", "Spec D Final"]);
});

test("before the classes can be split, a class's line-ups are counted from its entrants", () => {
  // 21 Spec and 42 Open.
  const { graph } = fitLineups(formatFor("class-split", 63));
  assert.strictEqual(graph.nodes["spec-seeding"].lineups.length, 4);
  assert.strictEqual(graph.nodes["open-seeding"].lineups.length, 7);
  const cut = applyEdit(graph, { op: "updateNode", node: "qualifying", set: { outs: [{ from: 0, to: 14 }] } }).graph;
  assert.strictEqual(fitLineups(cut).graph.nodes["spec-seeding"].lineups.length, 3, "no more of a class than the cut lets through");
});

test("a withdrawal counts at its own draw and at the ones after it", () => {
  const { graph } = fitLineups(formatFor("one-final", 13));
  graph.nodes["qualifying-draw"].withdrawn = [13];
  const { graph: twelve } = fitLineups(graph);
  assert.deepStrictEqual([labels(twelve, "qualifying").length, labels(twelve, "finals").length], [2, 2]);
});

test("the number stays once a line-up is locked or has flown, for that draw alone", () => {
  const { graph } = fitLineups(formatFor("one-final", 12));
  const more = enter(graph, 20);
  const lineupsAt = (state) => ["qualifying", "finals"].map((id) => fitLineups(more, state).graph.nodes[id].lineups.length);
  assert.deepStrictEqual(lineupsAt({}), [4, 4]);
  assert.deepStrictEqual(lineupsAt({ locks: { finals: { 1: [7, 8, 9, 10, 11, 12] } } }), [4, 2]);
  const { state } = dryRun(graph, {}, { formats: formatsOf(graph), races: 1, rounds: 1 });
  assert.strictEqual(lineupsAt({ runs: state.runs })[0], 2);
  const view = (s) => serializeEvaluation(graph, evaluateFormat(graph, s)).nodes["qualifying-draw"].lineupsStay;
  assert.deepStrictEqual([view({}), view({ runs: state.runs })], [false, true]);
});

test("a line-up someone placed a pilot in, or wired to a group of its own, is never taken away", () => {
  const { graph } = fitLineups(formatFor("one-final", 18));
  const pinned = enter(graph, 6);
  pinned.nodes["finals-seeding"].pins = { 2: "C" };
  const kept = fitLineups(pinned).graph;
  assert.deepStrictEqual([labels(kept, "finals").length, kept.nodes["finals-seeding"].pins[2]], [3, "C"]);

  const boxed = championship({ entrants: entered(6), qualifyingSessionId: 1, finalsSessionId: 2 });
  ["qualifying-draw", "finals-seeding"].forEach((id) => Object.assign(boxed.nodes[id], { enoughForAll: true }));
  const boxes = fitLineups(boxed).graph;
  assert.strictEqual(labels(boxes, "finals-seeding").length, 4, "a box for each final keeps its line-up");
  assert.strictEqual(labels(boxes, "qualifying").length, 1);
});

test("a draw by hand gets enough line-ups to place everyone in", () => {
  const graph = formatFor("one-final", 20);
  graph.nodes["qualifying-draw"].seeding = "hand";
  const fitted = fitLineups(graph).graph;
  assert.strictEqual(labels(fitted, "qualifying").length, 4);
});

test("line-ups a draw makes aren't added or removed by hand, at the draw or its group", () => {
  const { graph } = fitLineups(formatFor("one-final", 12));
  ["finals-seeding", "finals"].forEach((node) => {
    [{ op: "addItem" }, { op: "removeItem", index: 1 }].forEach((edit) =>
      assert.throws(() => applyEdit(graph, { ...edit, node, list: "lineups" }), { code: "MADE_BY_DRAW" }));
  });
  const listed = applyEdit(graph, { op: "updateNode", node: "finals-seeding", set: { enoughForAll: false } }).graph;
  assert.strictEqual(labels(applyEdit(listed, { op: "addItem", node: "finals-seeding", list: "lineups" }).graph, "finals").length, 3);
});

test("filling: from the top or evenly, for ranking order and a random draw", () => {
  const { random } = Math;
  const dealt = (seeding, fill, more = {}) => deal(seeding, 13, [6, 6, 6], random, { fill, ...more }).outs;
  const counts = (...args) => dealt(...args).map((o) => o.length);
  assert.deepStrictEqual(["inorder", "random"].map((s) => counts(s, "top")), [[6, 6, 1], [6, 6, 1]]);
  assert.deepStrictEqual(["inorder", "random"].map((s) => counts(s, "even")), [[5, 4, 4], [5, 4, 4]]);
  assert.deepStrictEqual(["inorder", "random"].map((s) => counts(s)), [[6, 6, 1], [5, 4, 4]], "unset is as each always has");
  assert.deepStrictEqual(dealt("inorder", "even").flat(), [...Array(13).keys()], "still in ranking order");
  assert.deepStrictEqual(deal("inorder", 13, [6, 2, 6], random, { fill: "even" }).outs.map((o) => o.length), [6, 2, 5]);
  assert.deepStrictEqual(deal("inorder", 20, [6, 6, 6], random, { fill: "even" }).rest, [18, 19]);
});

test("filling evenly counts the pilots moved by hand", () => {
  const { graph } = fitLineups(formatFor("one-final", 13));
  Object.assign(graph.nodes["finals-seeding"], { fill: "even", pins: { 1: "C", 2: "C" } });
  graph.nodes["finals-seeding"].ins = { in: [{ node: "entrants", out: "out" }] };
  const { ev } = evaluateFormat(graph, {});
  assert.deepStrictEqual(sizes(ev, "finals"), [5, 4, 4]);
  assert.deepStrictEqual(ev.info.finals.lus[2].seats.map((s) => s.p).slice(0, 2), ["1", "2"]);
});

test("a wrong value for either choice is refused", () => {
  const graph = formatFor("one-final", 6);
  Object.assign(graph.nodes["finals-seeding"], { fill: "sideways", enoughForAll: "yes" });
  assert.strictEqual(validateGraph(graph, { sessionIds }).length, 2);
});
