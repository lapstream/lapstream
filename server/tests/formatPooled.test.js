const test = require("node:test");
const assert = require("node:assert");

const { applyEdit } = require("../services/formatEngine/edits");
const { validateGraph } = require("../services/formatEngine/validate");
const { newRaceRules } = require("../services/formatEngine/raceRules");
const { byHand, boardFormat, enteredOf, evaluateFormat } = require("./formatFixture");
const { buildBoards } = require("../services/boards");

// A Pooled ranking ranks the races of several ranking groups as one. The case it was built for
//: a pilot moves heats between qualifying rounds, so qualifying stops after
// round 2 and carries on as a second group with the edited line-ups, and both count.

const ref = (node, out) => ({ node, out });
const group = (id, title, lus) => ({
  id,
  type: "rankingGroup",
  ...newRaceRules(),
  title,
  code: id === "q1" ? "Q" : "R",
  x: 0,
  y: 0,
  rankingMode: "consecutive",
  scoringLaps: 3,
  raceDistance: null,
  repeats: "open",
  combine: "best",
  points: [],
  lineups: lus.map((key, i) => ({ label: `Heat ${i + 1}`, code: `H${i + 1}`, seats: 3 })),
  outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
  ins: Object.fromEntries(lus.map((key, i) => [`lu${i}`, [ref(id === "q1" ? "draw1" : "draw2", key)]])),
});
const draw = (id, input, heats) => ({ id, type: "draw", title: id, x: 0, y: 0, seeding: "hand", lineups: heats.map((key) => ({ key, label: key, seats: 3 })), ins: { in: [input] } });

// Six pilots; after two rounds pilot 3 swaps heats with pilot 4 for the rest of qualifying.
function splitQualifying() {
  return {
    version: 1,
    entered: enteredOf([1, 2, 3, 4, 5, 6]),
    handChanges: { draw1: byHand({ H1: [1, 2, 3], H2: [4, 5, 6] }), draw2: byHand({ H1: [1, 2, 4], H2: [3, 5, 6] }) },
    nodes: {
      entrants: { id: "entrants", type: "entrants", title: "Entrants", x: 0, y: 0, ins: {} },
      draw1: draw("draw1", ref("entrants", "out"), ["H1", "H2"]),
      q1: group("q1", "Qualifying", ["H1", "H2"]),
      draw2: draw("draw2", ref("q1", "rank"), ["H1", "H2"]),
      q2: group("q2", "Qualifying, rounds 3 on", ["H1", "H2"]),
      pooled: { id: "pooled", type: "pooled", title: "Qualifying, all rounds", x: 0, y: 0, combine: "best", points: [], rankings: [{ label: "Rounds 1-2" }, { label: "Rounds 3 on" }], ins: { r0: [ref("q1", "rank")], r1: [ref("q2", "rank")] } },
      result: { id: "result", type: "standings", title: "Event result", x: 0, y: 0, rule: "tie", tiers: [{ label: "Qualifying" }], ins: { t0: [ref("pooled", "out")] } },
      board: { id: "board", type: "board", title: "Board", name: "qualifying", x: 0, y: 0, ins: { in: [ref("pooled", "out")] } },
    },
    results: ["result"],
    frames: [
      { id: "early", sessionId: 1, nodes: ["draw1", "q1"], running: { order: "linear", sequence: ["q1"] } },
      { id: "late", sessionId: 2, nodes: ["draw2", "q2"], running: { order: "linear", sequence: ["q2"] } },
    ],
  };
}

// A race: each pilot's best 3-lap window in seconds, ranked by it.
let seq = 0;
function race(windows) {
  seq += 1;
  const entries = Object.entries(windows)
    .sort(([, a], [, b]) => a - b)
    .map(([pilotId, s], i) => ({ pilotId: Number(pilotId), position: i + 1, laps: 3, bestConsecMs: s * 1000, bestLapMs: s * 333, totalTimeMs: s * 1000 }));
  return { heatId: seq, seq, entries };
}

const ids = (ranking) => ranking.map((r) => r.p);

test("pooled qualifying ranks each pilot on their best run in either group", () => {
  const graph = splitQualifying();
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1, 2] }), []);

  // Before anyone flies the merge holds a seat per pilot, as a group does.
  let { ev } = evaluateFormat(graph, {});
  assert.strictEqual(ev.info.pooled.status, "none");
  assert.strictEqual(ev.info.pooled.outs.out.items.length, 6);
  assert.strictEqual(ev.info.pooled.outs.out.items[0].label, "Q · 1st", "named by the first group's code");

  const runs = {
    "q1:1:0": race({ 1: 40, 2: 41, 3: 30 }),
    "q1:1:1": race({ 4: 42, 5: 43, 6: 44 }),
    "q1:2:0": race({ 1: 39, 2: 45, 3: 31 }),
    "q1:2:1": race({ 4: 46, 5: 38, 6: 47 }),
  };
  ({ ev } = evaluateFormat(graph, { runs, stops: { early: { round: 2, mode: "round" } } }));
  assert.strictEqual(ev.info.pooled.status, "prov", "rounds 3 on are still to fly");
  assert.deepStrictEqual(ids(ev.info.pooled.ranking), ["3", "5", "1", "2", "4", "6"]);

  // Pilot 4, now in pilot 3's old heat, finds a best that beats everyone's earlier runs; pilot 3's
  // round 1 still counts though they fly slower now.
  Object.assign(runs, { "q2:1:0": race({ 1: 41, 2: 40, 4: 29 }), "q2:1:1": race({ 3: 35, 5: 39, 6: 37 }) });
  ({ ev } = evaluateFormat(graph, { runs, stops: { early: { round: 2, mode: "round" }, late: { round: 1, mode: "round" } } }));
  assert.strictEqual(ev.info.pooled.status, "final");
  assert.deepStrictEqual(ids(ev.info.pooled.ranking), ["4", "3", "6", "5", "1", "2"]);
  assert.deepStrictEqual(ev.info.pooled.ranking.slice(0, 2).map((r) => [r.best, r.runs]), [[29000, 3], [30000, 3]]);
});

test("feeding qualifying's ranking to the next draw and to the merge is no fork, and everyone is placed once", () => {
  const { checks } = evaluateFormat(splitQualifying(), {});
  const byCode = (code) => checks.find((c) => c.code === code);
  assert.strictEqual(byCode("fork").level, "ok");
  assert.strictEqual(byCode("conservation").level, "ok", byCode("conservation").text);
  assert.ok(!checks.some((c) => c.code === "leak"));
});

test("groups scored differently are flagged, and only a group's ranking can be pooled", () => {
  const graph = splitQualifying();
  graph.nodes.q2.scoringLaps = 2;
  const { checks } = evaluateFormat(graph, {});
  assert.match(checks.find((c) => c.code === "pool-scoring").text, /Qualifying and Qualifying, rounds 3 on are scored differently/);

  const placed = splitQualifying();
  placed.nodes.pooled.ins.r1 = [ref("result", "out")];
  assert.match(validateGraph(placed, { sessionIds: [1, 2] }).join(" "), /only pools the rankings of ranking groups/);
});

test("on points, a pilot's places in every pooled race add up", () => {
  const graph = splitQualifying();
  Object.assign(graph.nodes.pooled, { combine: "points", points: [3, 2, 1] });
  const runs = { "q1:1:0": race({ 1: 40, 2: 41, 3: 42 }), "q2:1:0": race({ 1: 42, 2: 40, 4: 41 }) };
  const { ev } = evaluateFormat(graph, { runs });
  const pts = Object.fromEntries(ev.info.pooled.ranking.map((r) => [r.p, r.pts]));
  assert.deepStrictEqual([pts[1], pts[2], pts[3], pts[4]], [4, 5, 1, 2]);
});

test("a new Pooled ranking starts with two rankings, and they are added and removed like Combined points'", () => {
  let { graph, nodeId } = applyEdit(splitQualifying(), { op: "addNode", type: "pooled", x: 10, y: 20 });
  assert.strictEqual(nodeId, "pooled-2");
  assert.deepStrictEqual(graph.nodes["pooled-2"].rankings, [{ label: "Ranking 1" }, { label: "Ranking 2" }]);
  ({ graph } = applyEdit(graph, { op: "addItem", node: "pooled-2", list: "rankings" }));
  assert.deepStrictEqual(graph.nodes["pooled-2"].rankings[2], { label: "Ranking 3" });
  const { note } = applyEdit(graph, { op: "connect", from: ref("q1", "rank"), to: { node: "pooled-2", in: "r0" } });
  assert.strictEqual(note, "Wired Qualifying (Ranking) into Pooled ranking (Ranking 1)");
});

// The boards while the second group's first race is on, after a round of the first group.
function boardsDuring(graph) {
  const runs = { "q1:1:0": race({ 1: 40, 2: 41, 3: 30 }), "q1:1:1": race({ 4: 42, 5: 43, 6: 44 }) };
  const format = { rankingMode: "consecutive", scoringLaps: 3, raceDistance: null };
  const inputs = {
    ...boardFormat(graph, { runs, stops: { early: { round: 1, mode: "round" } } }),
    liveSlot: { id: "q2:1:0", group: "q2" },
    liveGroupId: "q2",
    movementSlot: null,
    liveRaceSlotted: false,
    formats: { q1: format, q2: format, pooled: format },
    pilots: [],
    teams: [],
  };
  return buildBoards({ inputs });
}

test("the live board shows the pooled ranking while a race of either group is flown", () => {
  const { liveBoard, boards } = boardsDuring(splitQualifying());
  assert.strictEqual(liveBoard.title, "Qualifying, all rounds");
  assert.ok(liveBoard.asAt, "as at a race of a group it pools");
  assert.deepStrictEqual(liveBoard.rows.map((r) => r.pilotId).slice(0, 3), ["3", "1", "2"]);
  assert.strictEqual(boards.qualifying.sections[0].figureLabel, "3 LAP");
});

test("one pooled only for a board loses nobody, and a race's live board is its own group's, which fills the finals", () => {
  const graph = splitQualifying();
  graph.nodes.result.tiers = [{ label: "Second" }];
  graph.nodes.result.ins = { t0: [ref("q2", "rank")] };
  const { checks } = evaluateFormat(graph, {});
  assert.deepStrictEqual(checks.filter((c) => c.code === "leak"), []);
  const { liveBoard, boards } = boardsDuring(graph);
  assert.deepStrictEqual([liveBoard.title, boards.qualifying.title], ["Qualifying, rounds 3 on", "Qualifying, all rounds"]);

  graph.nodes.result.ins = { t0: [ref("q1", "rank")] };
  assert.strictEqual(boardsDuring(graph).liveBoard.title, "Qualifying, all rounds", "the second group's ranking decides nothing by itself");
});
