const test = require("node:test");
const assert = require("node:assert");

const { evaluateFormat } = require("../services/formatEngine");
const { applyEdit } = require("../services/formatEngine/edits");
const { validateGraph } = require("../services/formatEngine/validate");
const { newRaceRules } = require("../services/formatEngine/raceRules");
const { serializeEvaluation } = require("../services/formatEngine/serialize");
const { boardFormat } = require("./formatFixture");
const { buildBoards } = require("../services/boards");

// The node types of step 5 of the format graph (docs/design/format-graph.md): combined
// points, team standings and the class filter. Small graphs built by hand, so each test shows
// exactly what is wired to what.

const ref = (node, out) => ({ node, out });
const ids = (items) => items.map((i) => i.p);

// Six pilots dealt in order into one line-up, raced by two single-race groups. Both groups
// take the same line-up, which the checks would call a fork; the engine doesn't mind, and it
// keeps these graphs small.
function twoRaces(extra = {}) {
  const race = (id, title) => ({
    id,
    type: "rankingGroup",
    ...newRaceRules(),
    title,
    code: title[0],
    rankingMode: "race_result",
    raceDistance: 3,
    repeats: 1,
    combine: "position",
    points: [],
    lineups: [{ label: title, code: "H1", seats: 6 }],
    outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
    ins: { lu0: [ref("draw", "H1")] },
  });
  return {
    version: 1,
    nodes: {
      entrants: { id: "entrants", type: "entrants", title: "Entrants", pilots: [1, 2, 3, 4, 5, 6], ins: {} },
      draw: {
        id: "draw",
        type: "draw",
        title: "Draw",
        seeding: "inorder",
        lineups: [{ key: "H1", label: "Heat 1", seats: 6 }],
        hand: {},
        pins: {},
        withdrawn: [],
        ins: { in: [ref("entrants", "out")] },
      },
      race1: race("race1", "Race 1"),
      race2: race("race2", "Race 2"),
      ...extra,
    },
    frames: [{ id: "racing", sessionId: 1, nodes: ["race1", "race2"], running: { order: "linear", sequence: ["race1", "race2"] } }],
  };
}

// A race-result run from a finishing order.
const raceRun = (order, seq) => ({
  seq,
  entries: order.map((id, i) => ({ pilotId: id, position: i + 1, laps: 3, totalTimeMs: 150000 + i * 1000, bestLapMs: 45000 })),
});

const SCALE = [10, 8, 6, 5, 4, 3];
const combined = (rankings) => ({
  id: "combined",
  type: "points",
  title: "Combined points",
  rankings: rankings.map((label) => ({ label, points: SCALE })),
  ins: Object.fromEntries(rankings.map((label, i) => [`r${i}`, [ref(`race${i + 1}`, "rank")]])),
});

test("combined points: totals across rankings, countback, then the latest ranking", () => {
  const graph = twoRaces({ combined: combined(["Race 1", "Race 2"]) });
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), []);
  const runs = { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1), "race2:1:0": raceRun([2, 1, 4, 3, 6, 5], 2) };
  const { ev } = evaluateFormat(graph, { runs });
  const out = ev.out(ref("combined", "out"));
  // 1 and 2 both have 18 and a 1st and a 2nd each, so the latest race decides: 2 won it.
  assert.deepStrictEqual(ids(out.items), ["2", "1", "4", "3", "6", "5"]);
  assert.deepStrictEqual(out.items.map((i) => i.m.pts), [18, 18, 11, 11, 7, 7]);
  assert.strictEqual(out.status, "final");
  assert.ok(out.items.every((i) => !i.tied));
});

test("combined points: places a Standings node shared stay shared, and level pilots share", () => {
  // Everyone out of Race 1 at the same stage, placed by tie: all six share 1st.
  const graph = twoRaces({
    stage: { id: "stage", type: "standings", title: "Stage", rule: "tie", tiers: [{ label: "Out in Race 1", elim: true }], ins: { t0: [ref("race1", "rank")] } },
    combined: { id: "combined", type: "points", title: "Combined points", rankings: [{ label: "Stage", points: SCALE }], ins: { r0: [ref("stage", "out")] } },
  });
  const { ev } = evaluateFormat(graph, { runs: { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1) } });
  const out = ev.out(ref("combined", "out"));
  assert.ok(out.items.every((i) => i.m.pts === 10 && i.place === 1 && i.tied));
});

test("combined points: provisional until every ranking is final, with seats kept for pilots not known yet", () => {
  const graph = twoRaces({ combined: combined(["Race 1", "Race 2"]) });
  const half = evaluateFormat(graph, { runs: { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1) } }).ev.out(ref("combined", "out"));
  assert.deepStrictEqual(ids(half.items), ["1", "2", "3", "4", "5", "6"]);
  assert.strictEqual(half.status, "prov");
  const none = evaluateFormat(graph, { runs: {} }).ev.out(ref("combined", "out"));
  assert.strictEqual(none.items.length, 6);
  assert.ok(none.items.every((i) => !i.p && i.st === "none"));
  assert.strictEqual(none.items[0].label, "Combined points · 1st");
});

test("combined points: added, given rankings and scales by edits, and checked", () => {
  let graph = twoRaces();
  const added = applyEdit(graph, { op: "addNode", type: "points", x: 0, y: 0 });
  graph = added.graph;
  const id = added.nodeId;
  assert.strictEqual(id, "points");
  assert.deepStrictEqual(graph.nodes[id].rankings, [{ label: "Ranking 1", points: [] }]);
  graph = applyEdit(graph, { op: "connect", from: ref("race1", "rank"), to: { node: id, in: "r0" } }).graph;
  // Its output goes nowhere yet, which the leak check says; these are the ranking checks.
  const rowChecks = () => evaluateFormat(graph, {}).checks.filter((c) => c.node === id && c.code !== "leak").map((c) => c.code);
  assert.deepStrictEqual(rowChecks(), ["no-points"]);
  graph = applyEdit(graph, { op: "updateNode", node: id, set: { rankings: [{ label: "Race 1", points: [10, 8, 6] }] } }).graph;
  graph = applyEdit(graph, { op: "addItem", node: id, list: "rankings" }).graph;
  assert.deepStrictEqual(graph.nodes[id].rankings[1], { label: "Ranking 2", points: [10, 8, 6] });
  assert.deepStrictEqual(rowChecks(), ["unwired"]);
  assert.throws(() => applyEdit(graph, { op: "updateNode", node: id, set: { rankings: [{ points: [10, "x"] }, {}] } }), /wrong kind of value/);
  graph.nodes[id].rankings[0].points = "10, 8";
  assert.match(validateGraph(graph, { sessionIds: [1] }).join(" "), /points aren't a list of numbers/);
});

test("combined points: the Format page's view, and a board that reads it", () => {
  const graph = twoRaces({
    combined: combined(["Race 1", "Race 2"]),
    board: { id: "board", type: "board", title: "Board", name: "points", ins: { in: [ref("combined", "out")] } },
  });
  const runs = { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1), "race2:1:0": raceRun([2, 1, 4, 3, 6, 5], 2) };
  const view = serializeEvaluation(graph, evaluateFormat(graph, { runs })).nodes.combined;
  assert.deepStrictEqual(view.inputs, [{ label: "Race 1", status: "final" }, { label: "Race 2", status: "final" }]);
  assert.deepStrictEqual(view.ranking[0], { pilotId: 2, state: "final", points: 18, place: 1, tied: false, places: [2, 1] });

  const formats = { race1: { rankingMode: "race_result", raceDistance: 3 }, race2: { rankingMode: "race_result", raceDistance: 3 } };
  const state = { runs, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: 0 };
  const { boards } = buildBoards({ inputs: { ...boardFormat(graph, state), liveSlot: null, liveGroupId: null, movementSlot: null, liveRaceSlotted: false, formats } });
  assert.deepStrictEqual(boards.points.sections, [{ label: "Combined points", figure: "points", figureLabel: "POINTS" }]);
  assert.deepStrictEqual(boards.points.rows.map((r) => [r.pilotId, r.points]), [["2", 18], ["1", 18], ["4", 11], ["3", 11], ["6", 7], ["5", 7]]);
});

test("combined points only reads its rankings: no fork beside a race, and no leak from its output", () => {
  const { championship } = require("./formatFixture");
  const graph = championship({ entrants: [1, 2, 3, 4, 5, 6, 7, 8], qualifyingSessionId: 1, finalsSessionId: 2, heats: 2, seatsPerHeat: 4, finals: { names: ["A", "B"], seats: 4 } });
  graph.nodes.combined = {
    id: "combined",
    type: "points",
    title: "Combined points",
    rankings: [
      { label: "Qualifying", points: [10, 8, 6] },
      { label: "Event result", points: [20, 16, 12] },
    ],
    ins: { r0: [ref("qualifying", "rank")], r1: [ref("event-result", "out")] },
  };
  const bad = evaluateFormat(graph, {}).checks.filter((c) => c.level === "bad");
  assert.deepStrictEqual(bad, []);
});

test("an output wired only to a board is a fault only for pilots no other output takes onward", () => {
  const { championship } = require("./formatFixture");
  const build = () => championship({ entrants: [1, 2, 3, 4, 5, 6, 7, 8], qualifyingSessionId: 1, finalsSessionId: 2, heats: 2, seatsPerHeat: 4, finals: { names: ["A", "B"], seats: 4 } });
  const board = (name, out) => ({ id: name, type: "board", title: name, name, ins: { in: [ref("qualifying", out)] } });
  const bad = (graph) => evaluateFormat(graph, {}).checks.filter((c) => c.level === "bad");

  // A top-4 board beside the output that carries everyone: all eight still go onward.
  let graph = build();
  graph.nodes.qualifying.outs.push({ key: "top", label: "Top 4", role: "flow", from: 0, to: 4 });
  graph.nodes.top = board("top", "top");
  assert.deepStrictEqual(bad(graph), []);

  // An unwired output those pilots also leave by is no fault either: nobody is stranded.
  graph = build();
  graph.nodes.qualifying.outs.push({ key: "spare", label: "Spare", role: "flow", from: 0, to: 4 });
  assert.deepStrictEqual(bad(graph), []);

  // Only the top four go onward, so the board's output strands the other four, and says so.
  graph = build();
  graph.nodes.qualifying.outs = [
    { key: "top", label: "Top 4", role: "flow", from: 0, to: 4 },
    { key: "all", label: "All", role: "flow", from: 0, to: null },
  ];
  graph.nodes["finals-seeding"].ins.in = [ref("qualifying", "top")];
  graph.nodes.everyone = board("everyone", "all");
  assert.strictEqual(bad(graph).find((c) => c.code === "leak").text, `Q: output "all" isn't wired onward, so 4 pilots go nowhere.`);

  // A board on its own takes nobody onward: the whole ranking is stranded.
  graph = build();
  graph.nodes["finals-seeding"].ins.in = [];
  graph.nodes.everyone = board("everyone", "rank");
  assert.ok(bad(graph).some((c) => c.code === "leak" && c.out === "rank" && /8 pilots go nowhere/.test(c.text)));
});

test("a qualifying ranking is wired in and only read: nobody goes onward by it, and one output can feed it and a race", () => {
  const { championship } = require("./formatFixture");
  const build = () => {
    const graph = championship({ entrants: [1, 2, 3, 4, 5, 6, 7, 8], qualifyingSessionId: 1, finalsSessionId: 2, heats: 2, seatsPerHeat: 4, finals: { names: ["A", "B"], seats: 4 } });
    return { graph, sink: graph.sink };
  };
  const bad = (graph) => evaluateFormat(graph, {}).checks.filter((c) => c.level === "bad");
  const wire = (graph, sink, out) => applyEdit(graph, { op: "connect", from: { node: "qualifying", out }, to: { node: sink, in: "qualifying" } });

  // Beside the wire that seeds the finals, it is no fork.
  let { graph, sink } = build();
  graph = wire(graph, sink, "rank").graph;
  assert.deepStrictEqual(bad(graph), []);
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1, 2] }), []);

  // On its own, it strands the pilots: being read takes nobody onward.
  ({ graph, sink } = build());
  graph.nodes["finals-seeding"].ins.in = [];
  graph = wire(graph, sink, "rank").graph;
  assert.ok(bad(graph).some((c) => c.code === "leak" && c.out === "rank"));

  // It takes one wire, and a second replaces the first.
  ({ graph, sink } = build());
  graph.nodes.qualifying.outs.push({ key: "top", label: "Top 4", role: "flow", from: 0, to: 4 });
  graph = wire(graph, sink, "rank").graph;
  const rewired = wire(graph, sink, "top");
  assert.deepStrictEqual(rewired.graph.nodes[sink].ins.qualifying, [ref("qualifying", "top")]);
  assert.match(rewired.note, /into .*\(Qualifying ranking\)/);
  graph.nodes[sink].ins.qualifying.push(ref("qualifying", "top"));
  assert.ok(validateGraph(graph, { sessionIds: [1, 2] }).some((e) => /takes one wire into "qualifying"/.test(e)));
});

test("a qualifying ranking's wire outlasts its tiers changing, and goes with what it reads", () => {
  const places = {
    id: "places",
    type: "standings",
    title: "Places",
    rule: "seed",
    tiers: [{ label: "A", elim: false }, { label: "B", elim: true }],
    ins: { t0: [ref("race1", "rank")], t1: [ref("race2", "rank")], qualifying: [ref("entrants", "out")] },
  };
  const graph = twoRaces({ places });
  const removed = applyEdit(graph, { op: "removeItem", node: "places", list: "tiers", index: 0 }).graph.nodes.places;
  assert.deepStrictEqual(removed.ins, { t0: [ref("race2", "rank")], qualifying: [ref("entrants", "out")] });
  assert.ok(!("qualifying" in applyEdit(graph, { op: "removeNode", node: "entrants" }).graph.nodes.places.ins));
  assert.throws(() => applyEdit(graph, { op: "updateNode", node: "places", set: { seedFrom: "draw" } }));
});

// Six pilots on three teams: 1 and 4 on team 10, 2 and 5 on team 20, 3 on team 30; 6 has none.
const TEAM_OF = { 1: 10, 4: 10, 2: 20, 5: 20, 3: 30 };
const teamsNode = (extra = {}) => ({ id: "teams", type: "teamStandings", title: "Team standings", name: "teams", scoring: "places", counting: 2, points: [], ins: { in: [ref("race1", "rank")] }, ...extra });
const teamRows = (ev) => ev.info.teams.teams.map((t) => [t.team, t.total, t.place]);

test("team standings on places: the lowest sum of the best pilots' places, short teams below", () => {
  const graph = twoRaces({ teams: teamsNode() });
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), []);
  // Race 1 in order 1..6: team 10 has 1st and 4th (5), team 20 2nd and 5th (7), team 30 only 3rd.
  const { ev, checks } = evaluateFormat(graph, { runs: { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1) }, teamOf: TEAM_OF });
  assert.deepStrictEqual(teamRows(ev), [[10, 5, 1], [20, 7, 2], [30, 3, 3]]);
  assert.strictEqual(ev.info.teams.teams[2].complete, false);
  assert.strictEqual(ev.info.teams.unteamed, 1);
  assert.deepStrictEqual(checks.filter((c) => c.node === "teams").map((c) => c.code), ["no-team"]);
});

test("team standings on points: the most points, ties to the team's best pilot, then shared", () => {
  const graph = twoRaces({ teams: teamsNode({ scoring: "points", points: [10, 8, 6, 5, 4, 3] }) });
  // 1st and 6th against 2nd and 4th: 13 points each; team 10's best pilot won, so it is ahead.
  const teamOf = { 1: 10, 6: 10, 2: 20, 4: 20 };
  const { ev } = evaluateFormat(graph, { runs: { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1) }, teamOf });
  assert.deepStrictEqual(teamRows(ev), [[10, 13, 1], [20, 13, 2]]);
  // Counting everyone, two teams level on every count share the place.
  const level = twoRaces({ teams: teamsNode({ scoring: "points", counting: null, points: [5, 5, 5, 5, 5, 5] }) });
  const both = evaluateFormat(level, { runs: { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1) }, teamOf: { 2: 10, 1: 20 } }).ev;
  assert.deepStrictEqual(teamRows(both), [[20, 5, 1], [10, 5, 2]]);
});

test("team standings: read pilots without taking them, share board names, and publish a team board", () => {
  let graph = twoRaces({ teams: teamsNode() });
  const added = applyEdit(graph, { op: "addNode", type: "teamStandings", x: 0, y: 0 });
  assert.strictEqual(added.graph.nodes[added.nodeId].name, "teams-2");
  const board = applyEdit(added.graph, { op: "addNode", type: "board", x: 0, y: 0 }).graph;
  board.nodes.board.name = "teams";
  assert.match(validateGraph(board, { sessionIds: [1] }).join(" "), /Two boards are called "teams"/);

  // Race 1's ranking feeds the team standings beside the combined points: no fork, and the
  // team standings themselves pass nobody on. (The draw's line-up feeding both races is this
  // test graph's own fork.)
  graph = twoRaces({ teams: teamsNode(), combined: combined(["Race 1", "Race 2"]) });
  const checks = evaluateFormat(graph, {}).checks;
  assert.deepStrictEqual(checks.filter((c) => c.code === "fork" && c.level === "bad").map((c) => c.node), ["draw"]);

  const runs = { "race1:1:0": raceRun([1, 2, 3, 4, 5, 6], 1) };
  const state = { runs, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: 0, teamOf: TEAM_OF };
  const teams = [{ teamId: 10, name: "Red", color: "#ff0000", logoExt: null }, { teamId: 20, name: "Blue", color: null, logoExt: "png" }];
  const formats = { race1: { rankingMode: "race_result", raceDistance: 3 }, race2: { rankingMode: "race_result", raceDistance: 3 } };
  const { teamBoards } = buildBoards({ inputs: { ...boardFormat(graph, state), liveSlot: null, liveGroupId: null, movementSlot: null, liveRaceSlotted: false, formats, teams } });
  assert.deepStrictEqual(Object.keys(teamBoards), ["teams"]);
  const { rows, ...head } = teamBoards.teams;
  assert.deepStrictEqual(head, { name: "teams", title: "Team standings", asAt: teamBoards.teams.asAt, scoring: "places", counting: 2, status: "final" });
  assert.deepStrictEqual(rows.map((r) => [r.name, r.color, r.total, r.place]), [["Red", "#ff0000", 5, 1], ["Blue", null, 7, 2], ["Team 30", null, 3, 3]]);
  assert.deepStrictEqual(rows[0].pilots, [{ pilotId: 1, place: 1, points: 0, counts: true }, { pilotId: 4, place: 4, points: 0, counts: true }]);
});

// One race of six, its ranking split by class into a two-tier event result. Pilots 2 and 5 are
// Juniors.
function classGraph(extra = {}) {
  const graph = twoRaces({
    filter: { id: "filter", type: "classFilter", title: "Juniors", classes: ["Junior"], ins: { in: [ref("race1", "rank")] } },
    result: {
      id: "result",
      type: "standings",
      title: "Result",
      rule: "tie",
      tiers: [{ label: "Juniors", elim: false }, { label: "Everyone else", elim: false }],
      ins: { t0: [ref("filter", "match")], t1: [ref("filter", "rest")] },
    },
    ...extra,
  });
  delete graph.nodes.race2;
  graph.frames[0].nodes = ["race1"];
  graph.frames[0].running.sequence = ["race1"];
  graph.nodes.entrants.classes = { 2: "Junior", 5: "Junior", 1: "Open" };
  graph.sink = "result";
  return graph;
}

test("class filter: splits a ranking by class in its order, as rankings of their own", () => {
  const graph = classGraph();
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), []);
  const { ev, checks } = evaluateFormat(graph, { runs: { "race1:1:0": raceRun([6, 5, 4, 3, 2, 1], 1) } });
  assert.deepStrictEqual(ids(ev.out(ref("filter", "match")).items), ["5", "2"]);
  assert.deepStrictEqual(ids(ev.out(ref("filter", "rest")).items), ["6", "4", "3", "1"]);
  // The whole field's places go; Combined points or a board reading a side counts from 1 again.
  assert.ok(ev.out(ref("filter", "match")).items.every((i) => i.pos === undefined && i.place === undefined));
  assert.deepStrictEqual(ev.out(ref("result", "out")).items.map((i) => [i.p, i.place]), [["5", 1], ["2", 2], ["6", 3], ["4", 4], ["3", 5], ["1", 6]]);
  assert.strictEqual(checks.find((c) => c.code === "conservation").level, "ok");
});

test("class filter: a seat still waiting for its pilot waits at the filter, and still counts", () => {
  const { ev, checks } = evaluateFormat(classGraph(), { runs: {} });
  assert.strictEqual(ev.info.filter.held, 6);
  assert.strictEqual(ev.out(ref("filter", "match")).items.length, 0);
  const conservation = checks.find((c) => c.code === "conservation");
  assert.strictEqual(conservation.level, "info");
  assert.match(conservation.text, /0 entrants reach the event result, and 6 more wait at a class filter/);
});

// The class graph with each side of its filter dealt into a final: Juniors by a draw, and
// everyone else by a bracket's first races.
function classFinals() {
  const { nodes, frames } = classGraph();
  const final = { ...nodes.race1, id: "final", title: "Junior Final", code: "J", ins: { lu0: [ref("seeding", "H1")] } };
  const graph = {
    version: 1,
    nodes: { ...nodes, final, seeding: { ...nodes.draw, id: "seeding", ins: { in: [ref("filter", "match")] } } },
    frames: [{ ...frames[0], nodes: ["race1", "final"], running: { order: "linear", sequence: ["race1", "final"] } }],
    sink: "result",
  };
  const { graph: withBracket, nodeId } = applyEdit(graph, { op: "addNode", type: "nodeGroup", x: 0, y: 0 });
  withBracket.nodes[nodeId].ins = { in: [ref("filter", "rest")] };
  return { graph: withBracket, bracket: nodeId };
}

test("pilot counts: known before the pilots are, except past a class filter still waiting for them", () => {
  const { graph, bracket } = classFinals();
  const countsWith = (runs) => {
    const { nodes } = serializeEvaluation(graph, evaluateFormat(graph, { runs }));
    const firstRaces = Object.values(graph.nodes).find((n) => n.parent === bracket && n.type === "draw");
    return {
      heat: nodes.draw.pilotCounts,
      juniors: nodes.seeding.pilotCounts,
      final: nodes.final.lineups.map((lu) => lu.pilotCount),
      bracket: Object.values(nodes[firstRaces.id].pilotCounts),
    };
  };
  const before = countsWith({});
  assert.deepStrictEqual(before.heat, { rest: 0, H1: 6 });
  assert.deepStrictEqual([before.juniors, before.final], [{ rest: null, H1: null }, [null]]);
  assert.ok(before.bracket.length > 1 && before.bracket.every((count) => count === null), "a bracket's races too");

  const after = countsWith({ "race1:1:0": raceRun([6, 5, 4, 3, 2, 1], 1) });
  assert.deepStrictEqual([after.juniors, after.final], [{ rest: 0, H1: 2 }, [2]]);
  assert.strictEqual(after.bracket.reduce((sum, count) => sum + count, 0), 4);
});

test("pilot counts: a final's are known ahead of qualifying", () => {
  const graph = twoRaces();
  graph.nodes.race2.ins = { lu0: [ref("race1", "rank")] };
  const { nodes } = serializeEvaluation(graph, evaluateFormat(graph, { runs: {} }));
  assert.strictEqual(nodes.race2.lineups[0].pilotCount, 6);
  assert.ok(nodes.race2.lineups[0].seats.every((s) => s.pilotId === null), "though nobody knows who");
});

test("class filter: a class result after the event result is a view, not pilots going nowhere", () => {
  const graph = classGraph({
    juniors: { id: "juniors", type: "classFilter", title: "Junior result", classes: ["Junior"], ins: { in: [ref("result", "out")] } },
    "junior-board": { id: "junior-board", type: "board", title: "Junior board", name: "juniors", ins: { in: [ref("juniors", "match")] } },
  });
  const { ev, checks } = evaluateFormat(graph, { runs: { "race1:1:0": raceRun([6, 5, 4, 3, 2, 1], 1) } });
  assert.deepStrictEqual(ids(ev.out(ref("juniors", "match")).items), ["5", "2"]);
  assert.deepStrictEqual(checks.filter((c) => c.level === "bad"), []);
});

test("class filter: classes belong to entered pilots, and a filter is checked for its classes", () => {
  let graph = classGraph();
  // Taking pilot 5 out of the entrants takes their class too.
  graph = applyEdit(graph, { op: "updateNode", node: "entrants", set: { pilots: [1, 2, 3, 4, 6] } }).graph;
  assert.deepStrictEqual(graph.nodes.entrants.classes, { 1: "Open", 2: "Junior" });
  graph.nodes.entrants.classes = { 9: "Junior" };
  assert.match(validateGraph(graph, { sessionIds: [1] }).join(" "), /gives a class to a pilot who isn't entered/);
  graph.nodes.entrants.classes = { 2: "" };
  assert.match(validateGraph(graph, { sessionIds: [1] }).join(" "), /malformed classes/);
  graph.nodes.entrants.classes = { 2: "Junior" };
  graph.nodes.filter.classes = ["Junior", "Junior"];
  assert.match(validateGraph(graph, { sessionIds: [1] }).join(" "), /needs a list of class names/);

  graph = applyEdit(classGraph(), { op: "updateNode", node: "filter", set: { classes: ["Women"] } }).graph;
  assert.deepStrictEqual(evaluateFormat(graph, {}).checks.filter((c) => c.code === "no-class").map((c) => c.text), ["Juniors: no entrant is in Women."]);
  graph = applyEdit(graph, { op: "updateNode", node: "filter", set: { classes: [] } }).graph;
  assert.match(evaluateFormat(graph, {}).checks.find((c) => c.code === "no-class").text, /has no class ticked/);
  const added = applyEdit(graph, { op: "addNode", type: "classFilter", x: 0, y: 0 });
  assert.deepStrictEqual(added.graph.nodes[added.nodeId], { id: "class-filter", type: "classFilter", title: "Class filter", classes: [], x: 0, y: 0, ins: {} });
  const view = serializeEvaluation(classGraph(), evaluateFormat(classGraph(), {})).nodes;
  assert.deepStrictEqual(view.entrants.classCounts, { Junior: 2, Open: 1 });
  assert.strictEqual(view.filter.held, 6);
});

// A format sent straight to the API can carry anything. A list setting that isn't a list is
// reported as wrong rather than crashing the check, which answered a 500 for a malformed save.
test("a list setting that isn't a list is reported, not thrown", () => {
  const graph = {
    nodes: {
      entrants: { id: "entrants", type: "entrants", pilots: [1, 2], ins: {} },
      draw: { id: "draw", type: "draw", seeding: "inorder", lineups: "H1", ins: { in: [{ node: "entrants", out: "out" }] } },
      q: { id: "q", type: "rankingGroup", rankingMode: "consecutive", combine: "best", repeats: 1, points: [], lineups: [{ seats: 2 }], outs: { key: "x" }, ins: { lu0: [{ node: "draw", out: "H1" }] } },
    },
    frames: [],
  };
  const errors = validateGraph(graph, { sessionIds: [1] });
  assert.match(errors.join(" "), /Node "draw" needs at least one line-up/);
  assert.match(errors.join(" "), /Node "q" needs at least one output/);
});
