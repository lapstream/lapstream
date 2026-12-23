const test = require("node:test");
const assert = require("node:assert");
const { evaluateFormat, dryRun } = require("../services/formatEngine");
const { applyEdit } = require("../services/formatEngine/edits");
const { validateGraph } = require("../services/formatEngine/validate");
const { serializeEvaluation } = require("../services/formatEngine/serialize");
const { newRaceRules } = require("../services/formatEngine/raceRules");
const { buildBoards, raceBoard, roundBoard } = require("../services/boards");
const { finalDecided } = require("../services/finals");
const { boardFormat, formatsOf, raceRun } = require("./formatFixture");

// A group that ranks its line-ups one after another (`rankByLineup`) and flies the last first
// (`lastLineupFirst`): three finals of four held in one group, from the entrants in ranking order.

const ref = (node, out) => ({ node, out });
const NAMES = ["A", "B", "C"];

function finalsInOneGroup(pilots, finals = {}) {
  return {
    version: 1,
    sink: "result",
    nodes: {
      entrants: { id: "entrants", type: "entrants", title: "Entrants", pilots: [...Array(pilots).keys()].map((i) => i + 1), ins: {} },
      seeding: {
        id: "seeding",
        type: "draw",
        title: "Finals seeding",
        seeding: "inorder",
        lineups: NAMES.map((key) => ({ key, label: `${key} Final`, seats: 4 })),
        hand: {},
        pins: {},
        withdrawn: [],
        ins: { in: [ref("entrants", "out")] },
      },
      finals: {
        id: "finals",
        type: "rankingGroup",
        ...newRaceRules(),
        title: "Finals",
        code: "F",
        rankingMode: "race_result",
        raceDistance: 3,
        scoringLaps: null,
        repeats: 2,
        combine: "points",
        points: [10, 7, 5, 3],
        rankByLineup: true,
        lastLineupFirst: true,
        lineups: NAMES.map((code) => ({ code, label: `${code} Final`, seats: 4 })),
        outs: [{ key: "rank", label: "Ranking", role: "flow", from: 0, to: null }],
        ins: Object.fromEntries(NAMES.map((key, i) => [`lu${i}`, [ref("seeding", key)]])),
        ...finals,
      },
      result: { id: "result", type: "standings", title: "Event result", rule: "tie", tiers: [{ label: "Finals", elim: false }, { label: "Not in a final", elim: false }], ins: { t0: [ref("finals", "rank")], t1: [ref("seeding", "rest")] } },
      board: { id: "board", type: "board", title: "Board", name: "event-result", ins: { in: [ref("result", "out")] } },
    },
    frames: [{ id: "session", sessionId: 1, nodes: ["finals"], running: { order: "linear", sequence: ["finals"] } }],
  };
}

const stateOf = (runs = {}) => ({ runs, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: 0 });
const rankedIn = (graph, runs) => evaluateFormat(graph, stateOf(runs)).ev.info.finals.ranking.map((r) => Number(r.p));
const inputs = (graph, runs, movementSlot, more = {}) => ({ ...boardFormat(graph, stateOf(runs)), movementSlot, formats: formatsOf(graph), liveSlot: null, liveGroupId: null, liveLineup: null, liveRaceSlotted: false, ...more });

// Both finals with their wins shared differently: pilot 5 wins both B Finals for 20 points, while
// the A Final's best has 17.
const TWO_FINALS = {
  "finals:1:1": raceRun([5, 6, 7, 8], 1),
  "finals:1:0": raceRun([1, 2, 3, 4], 2),
  "finals:2:1": raceRun([5, 6, 7, 8], 3),
  "finals:2:0": raceRun([2, 1, 4, 3], 4),
};

test("ranked one line-up after another, the B Final's winner is below the whole A Final however many points they have", () => {
  const graph = finalsInOneGroup(8);
  assert.deepStrictEqual(rankedIn(graph, TWO_FINALS), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(rankedIn(finalsInOneGroup(8, { rankByLineup: false }), TWO_FINALS)[0], 5, "all together, points alone decide");

  const evaluated = evaluateFormat(graph, stateOf(TWO_FINALS));
  assert.strictEqual(evaluated.ev.info.finals.status, "final", "without the C Final nobody is in");
  const { result, finals } = serializeEvaluation(graph, evaluated).nodes;
  assert.deepStrictEqual([finals.state, finals.runsDone, finals.runsPlanned], ["done", 4, 4], "the C Final's races aren't counted as still to run");
  const { tiers } = result;
  assert.deepStrictEqual(tiers.map((t) => [t.label, t.start, t.end]), [["A Final", 1, 4], ["B Final", 5, 8], ["Not in a final", 9, 8]], "the event result says which final each pilot was in");
  assert.deepStrictEqual(buildBoards({ inputs: inputs(graph, TWO_FINALS) }).boards["event-result"].sections.map((s) => s.label), ["A Final", "B Final"]);
});

test("the last line-up flies first in every round, and each race is named for its final", () => {
  const codes = (graph) => evaluateFormat(graph, stateOf()).order.slots.map((sl) => sl.code);
  assert.deepStrictEqual(codes(finalsInOneGroup(12)), ["C1", "B1", "A1", "C2", "B2", "A2"]);
  assert.deepStrictEqual(codes(finalsInOneGroup(12, { lastLineupFirst: false })), ["A1", "B1", "C1", "A2", "B2", "C2"]);
  const takingTurns = finalsInOneGroup(12);
  takingTurns.frames[0].running.order = "interleave";
  assert.deepStrictEqual(codes(takingTurns), ["C1", "B1", "A1", "C2", "B2", "A2"]);
  assert.deepStrictEqual(codes(finalsInOneGroup(12, { repeats: "open", combine: "best" })), ["C", "B", "A"], "open rounds too");
  assert.deepStrictEqual(evaluateFormat(finalsInOneGroup(12), stateOf()).order.slots.map((sl) => sl.fullName).slice(0, 2), ["C Final, race 1", "B Final, race 1"]);

  const heats = finalsInOneGroup(12, { lineups: [1, 2, 3].map((i) => ({ code: `H${i}`, label: `Heat ${i}`, seats: 4 })) });
  assert.strictEqual(codes(heats)[0], "F1/H3", "a short name ending in a number would run into the round");
});

test("a final still waiting for its pilots keeps its places, so the final below doesn't move up into them", () => {
  const graph = finalsInOneGroup(8);
  graph.nodes.qualifying = { ...graph.nodes.finals, id: "qualifying", title: "Qualifying", code: "Q", rankByLineup: false, lineups: [{ code: "H1", label: "Heat 1", seats: 4 }], ins: { lu0: [ref("seeding", "A")] } };
  graph.nodes.finals.ins.lu0 = [ref("qualifying", "rank")];
  graph.frames.unshift({ id: "first", sessionId: 2, nodes: ["qualifying"], running: { order: "linear", sequence: ["qualifying"] } });
  const places = (runs) => evaluateFormat(graph, stateOf(runs)).ev.info.result.outs.out.items.map((it) => it.p || it.label);
  assert.deepStrictEqual(places({}), ["A · 1st", "A · 2nd", "A · 3rd", "A · 4th", "B · 1st", "B · 2nd", "B · 3rd", "B · 4th"]);
  assert.deepStrictEqual(places({ "finals:1:1": raceRun([6, 5, 7, 8], 1) }), ["A · 1st", "A · 2nd", "A · 3rd", "A · 4th", "6", "5", "7", "8"]);
});

test("a pilot who flies in another final is ranked once, in the final they have a seat in", () => {
  const swapped = rankedIn(finalsInOneGroup(8), { ...TWO_FINALS, "finals:2:0": raceRun([5, 1, 2, 3], 4) });
  assert.deepStrictEqual(swapped, [1, 2, 3, 4, 5, 6, 7, 8]);

  const guest = evaluateFormat(finalsInOneGroup(8), stateOf({ ...TWO_FINALS, "finals:2:0": raceRun([99, 1, 2, 3], 4) })).ev.info.finals.outs.rank.items;
  assert.deepStrictEqual(guest.slice(4).map((it) => Number(it.p)), [5, 6, 7, 8], "one with no seat pushes nobody out of the final below");
});

test("finals run until someone has won each stop at their own winner, and the group ends at the last", () => {
  const graph = finalsInOneGroup(8, { repeats: "untilWon", combine: "wins", wins: 2 });
  const runs = { ...TWO_FINALS };
  const { ev, order } = evaluateFormat(graph, stateOf(runs));
  assert.strictEqual(ev.info.finals.status, "prov", "the A Final is one win each");
  assert.deepStrictEqual(order.slots.filter((sl) => sl.round === 3).map((sl) => [sl.code, sl.state]), [["C3", "not-needed"], ["B3", "not-needed"], ["A3", "next"]]);

  const decided = evaluateFormat(graph, stateOf({ ...runs, "finals:3:0": raceRun([2, 1, 3, 4], 5) }));
  assert.deepStrictEqual([decided.ev.info.finals.status, decided.order.next, rankedIn(graph, { ...runs, "finals:3:0": raceRun([2, 1, 3, 4], 5) })[0]], ["final", null, 2]);
});

test("each final is decided by its own last race, and only the first decides the event", () => {
  const graph = finalsInOneGroup(8);
  const { "finals:2:0": _last, ...before } = TWO_FINALS;
  const lower = finalDecided(inputs(graph, before, "finals:2:1"));
  assert.deepStrictEqual([lower.title, lower.decidesEvent, lower.pilots[0].pilotId], ["B Final", false, "5"]);
  const event = finalDecided(inputs(graph, TWO_FINALS, "finals:2:0"));
  assert.deepStrictEqual([event.title, event.decidesEvent, event.pilots.map((p) => p.pilotId).join()], ["A Final", true, "1,2,3,4,5,6,7,8"]);
  assert.strictEqual(finalDecided(inputs(graph, before, "finals:1:0")), null, "a race of its own still to run");
});

test("the boards around a race are its own final's", () => {
  const graph = finalsInOneGroup(8);
  const rows = (board) => board.rows.map((row) => [Number(row.pilotId), row.position]);
  const { liveBoard } = buildBoards({ inputs: inputs(graph, TWO_FINALS, "finals:2:1", { liveGroupId: "finals", liveLineup: 1, liveRaceSlotted: true }) });
  assert.strictEqual(liveBoard.asAt.nameInRound, "B Final", "though the A Final has raced since");
  assert.deepStrictEqual([liveBoard.title, rows(liveBoard)], ["B Final", [[5, 1], [6, 2], [7, 3], [8, 4]]]);
  assert.strictEqual(raceBoard(inputs(graph, TWO_FINALS, "finals:2:0")).title, "A Final");
  assert.deepStrictEqual(roundBoard(inputs(graph, TWO_FINALS, "finals:2:1")).rows.map((r) => r.pilotId), ["5", "6", "7", "8"]);
  const { "finals:2:0": _a, "finals:2:1": _b, ...first } = TWO_FINALS;
  assert.strictEqual(raceBoard(inputs(graph, first, "finals:1:0")), null, "a final's first race is told by its result");
});

test("from one pilot to a full field, the finals run out and place everyone by final", () => {
  for (let pilots = 1; pilots <= 12; pilots++) {
    const graph = finalsInOneGroup(pilots);
    const { done, state } = dryRun(graph, stateOf(), { formats: formatsOf(graph), then: "end" });
    assert.ok(done, `${pilots} pilots: the running order runs out`);
    const placed = evaluateFormat(graph, state).ev.info.result.outs.out.items.map((it) => Number(it.p));
    assert.deepStrictEqual(placed.map((p) => Math.ceil(p / 4)), [...Array(pilots).keys()].map((i) => Math.ceil((i + 1) / 4)), `${pilots} pilots: final by final`);
  }
});

test("both choices are set like any other of the group's, and only as a yes or no", () => {
  const change = (set) => applyEdit(finalsInOneGroup(8), { op: "updateNode", node: "finals", set });
  const { graph, note } = change({ rankByLineup: false, lastLineupFirst: false });
  assert.strictEqual(note, "Changed Finals: how pilots are ranked, which line-up flies first");
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), []);
  assert.strictEqual(validateGraph(change({ rankByLineup: "yes" }).graph, { sessionIds: [1] }).length, 1);
});
