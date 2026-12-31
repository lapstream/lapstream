const test = require("node:test");
const assert = require("node:assert");

const { newRaceRules } = require("../services/formatEngine/raceRules");
const { finishIn } = require("../services/formatEngine/results");
const { evaluateFormat } = require("./formatFixture");

// Several event results (docs/ideas/entrants.md, "Results"): in each discipline a pilot flies in, they reach exactly one, once.

const ref = (node, out = "out") => ({ node, out });
const race = (id, from) => ({
  id,
  type: "rankingGroup",
  title: id,
  code: id,
  rankingMode: "race_result",
  repeats: 1,
  combine: "best",
  lineups: [{ label: id, code: id, seats: 8 }],
  outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
  ins: { lu0: [from] },
  ...newRaceRules(),
});
const standings = (id, title, ...tiers) => ({ id, type: "standings", title, rule: "tie", tiers: tiers.map((_, i) => ({ label: `${i}`, elim: false })), ins: Object.fromEntries(tiers.map((from, i) => [`t${i}`, from ? [from] : []])) });

// Whoops of pilots 1 to 4 and fives of 3 to 8, each discipline a race and a result; `change` alters the nodes and results.
function twoDisciplines(change = () => {}) {
  const nodes = [
    { id: "entrants", type: "entrants", title: "Entrants", ins: {} },
    race("whoops", ref("entrants")),
    race("fives", ref("entrants", "d2")),
    standings("whoop-result", "Tinywhoop result", ref("whoops", "rank")),
    standings("five-result", "5-inch results", ref("fives", "rank")),
  ];
  const graph = {
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
    frames: [{ id: "f", sessionId: 1, nodes: ["whoops", "fives"], running: { order: "linear", sequence: ["whoops", "fives"] } }],
    results: ["whoop-result", "five-result"],
    entered: {
      pilotIds: [1, 2, 3, 4, 5, 6, 7, 8],
      disciplines: [{ key: "out", name: "Tinywhoop", pilotIds: [1, 2, 3, 4] }, { key: "d2", name: "5-inch", pilotIds: [3, 4, 5, 6, 7, 8] }],
      classes: [],
      classOf: {},
    },
  };
  change(graph);
  return graph;
}
const reached = (graph) => evaluateFormat(graph, {}).checks.filter((c) => c.code === "conservation").map((c) => [c.level, c.text]);

test("each discipline is checked by itself, and a pilot in both reaches a result in each", () => {
  assert.deepStrictEqual(reached(twoDisciplines()), [
    ["ok", "Tinywhoop: all 4 entrants reach an event result, once each."],
    ["ok", "5-inch: all 6 entrants reach an event result, once each."],
  ]);
});

test("a discipline that reaches no result is said by name, and the other is still sound", () => {
  const unmarked = twoDisciplines((graph) => (graph.results = ["whoop-result"]));
  assert.deepStrictEqual(reached(unmarked), [["bad", "5-inch: 0 of 6 entrants reach the event result."], ["ok", "Tinywhoop: all 4 entrants reach the event result, once each."]]);
});

test("a pilot in two results of one discipline, or twice in a result two disciplines share, is one place too many", () => {
  const twice = twoDisciplines((graph) => {
    graph.nodes.extra = standings("extra", "Extra", ref("fives", "rank"));
    graph.results.push("extra");
  });
  assert.deepStrictEqual(reached(twice)[0], ["bad", "5-inch: 6 entrants have 12 places in the event results, so somebody finishes twice."]);
  const shared = twoDisciplines((graph) => {
    graph.nodes.all = standings("all", "Everyone", ref("whoops", "rank"), ref("fives", "rank"));
    graph.results = ["all"];
  });
  assert.deepStrictEqual(reached(shared), [["bad", "Tinywhoop and 5-inch: 8 entrants have 10 places in the event result, so somebody finishes twice."]]);
});

test("a table made from the results is a view of them, whether or not it is marked as one", () => {
  const overall = twoDisciplines((graph) => {
    graph.nodes.overall = standings("overall", "All-rounders", ref("whoop-result"), ref("five-result"));
    graph.results.push("overall");
  });
  assert.ok(reached(overall).every(([level]) => level === "ok"));
});

test("where pilots finish is named only beside other results, and is nowhere in particular when there are several ahead", () => {
  const graph = twoDisciplines();
  assert.deepStrictEqual([finishIn(graph, "whoops"), finishIn(graph, "fives")], [{ result: "Tinywhoop", isSplit: false }, { result: "5-inch", isSplit: false }]);
  assert.deepStrictEqual(finishIn(graph, "entrants"), { result: null, isSplit: true });
  assert.deepStrictEqual(finishIn({ ...graph, results: ["whoop-result"] }, "whoops"), { result: null, isSplit: false });
});
