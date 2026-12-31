const test = require("node:test");
const assert = require("node:assert");

const { getPreset } = require("../services/formatEngine/presets");
const { championship: buildChampionship, dryRun, enteredOf, evaluateFormat, formatsOf } = require("./formatFixture");
const { applyEdit, EditError } = require("../services/formatEngine/edits");
const { validateGraph } = require("../services/formatEngine/validate");

// Structural edits are pure: each takes a graph and answers a new one with a note. These
// tests start from the championship template and check the graph that comes back, and that
// it still passes validateGraph wherever the edit should leave it sound.

const ENTRANTS = [...Array(12).keys()].map((i) => i + 1);
const SESSIONS = { sessionIds: [1, 2, 3] };
const NAMES = { sessionNames: { qualifying: "Qualifying", finals: "Finals" } };

function championship() {
  return buildChampionship({ entrants: ENTRANTS, qualifyingSessionId: 1, finalsSessionId: 2, heats: 2, finals: { names: ["A", "B"], repeats: 2 } });
}

// Applies edits in turn, each to the last one's graph.
function edit(graph, ...edits) {
  return edits.reduce((acc, e) => applyEdit(acc.graph, e, NAMES), { graph });
}

const refused = (fn, code) => assert.throws(fn, (error) => error instanceof EditError && error.code === code);
const sound = (graph) => assert.deepStrictEqual(validateGraph(graph, SESSIONS), []);

test("adding a node gives it a free id and the defaults for its type, and the original graph is untouched", () => {
  const base = championship();
  const { graph, nodeId, note } = applyEdit(base, { op: "addNode", type: "rankingGroup", x: 100.4, y: 50, session: "finals" }, NAMES);
  assert.strictEqual(nodeId, "group-c");
  assert.strictEqual(note, "Added Group C");
  assert.deepStrictEqual([graph.nodes[nodeId].code, graph.nodes[nodeId].x], ["C", 100]);
  assert.deepStrictEqual(graph.frames[1].running.sequence, ["final-B", "final-A", "group-c"]);
  assert.ok(!base.nodes[nodeId], "the input graph is left as it was");
  sound(graph);

  const boards = edit(graph, { op: "addNode", type: "board" }, { op: "addNode", type: "board" }).graph;
  assert.deepStrictEqual(
    Object.values(boards.nodes).filter((n) => n.type === "board").map((n) => [n.id, n.name]),
    [["qualifying-board", "qualifying"], ["event-result-board", "event-result"], ["board", "board"], ["board-2", "board-2"]]
  );
  refused(() => applyEdit(base, { op: "addNode", type: "teleporter" }), "UNKNOWN_TYPE");
});

test("a wire into a single input replaces the old one; a line-up or tier takes several", () => {
  const base = championship();
  let { graph, note } = applyEdit(base, { op: "connect", from: { node: "entrants", out: "out" }, to: { node: "finals-seeding", in: "in" } });
  assert.deepStrictEqual(graph.nodes["finals-seeding"].ins.in, [{ node: "entrants", out: "out" }]);
  assert.strictEqual(note, "Wired Entrants into Finals seeding");

  ({ graph, note } = applyEdit(base, { op: "connect", from: { node: "qualifying-draw", out: "rest" }, to: { node: "final-A", in: "lu0" } }));
  assert.strictEqual(graph.nodes["final-A"].ins.lu0.length, 2);
  assert.strictEqual(note, "Wired Qualifying draw (Not in a line-up) into A Final");

  refused(() => applyEdit(base, { op: "connect", from: { node: "final-A", out: "rank" }, to: { node: "final-A", in: "lu0" } }), "SELF");
  refused(() => applyEdit(base, { op: "connect", from: { node: "final-A", out: "nope" }, to: { node: "event-result", in: "t0" } }), "UNKNOWN_SOCKET");
  refused(() => applyEdit(base, { op: "connect", from: { node: "final-A", out: "rank" }, to: { node: "event-result", in: "t0" } }), "ALREADY_WIRED");
  refused(() => applyEdit(base, { op: "connect", from: { node: "constructor", out: "out" }, to: { node: "final-A", in: "lu0" } }), "NOT_FOUND");
});

test("cutting a wire removes just that wire, and a missing one is refused", () => {
  const base = championship();
  const { graph, note } = applyEdit(base, { op: "disconnect", from: { node: "final-A", out: "rank" }, to: { node: "event-result", in: "t0" } });
  assert.ok(!("t0" in graph.nodes["event-result"].ins));
  assert.ok("t1" in graph.nodes["event-result"].ins);
  assert.strictEqual(note, "Cut the wire from A Final (Ranking) into Event result (A Final)");
  refused(() => applyEdit(graph, { op: "disconnect", from: { node: "final-A", out: "rank" }, to: { node: "event-result", in: "t0" } }), "NO_WIRE");
});

test("removing a node takes its wires, its place in a session and the event result with it", () => {
  let { graph } = applyEdit(championship(), { op: "removeNode", node: "final-B" });
  assert.ok(!graph.nodes["final-B"]);
  assert.ok(!("t1" in graph.nodes["event-result"].ins));
  assert.deepStrictEqual(graph.frames[1].running.sequence, ["final-A"]);
  sound(graph);

  ({ graph } = applyEdit(graph, { op: "removeNode", node: "event-result" }));
  assert.deepStrictEqual(graph.results, []);
  assert.ok(!graph.nodes["event-result-board"].ins.in);
  sound(graph);
});

test("settings change in place: list items keep their keys, and only what a type has can be set", () => {
  const base = championship();
  const lineups = base.nodes["finals-seeding"].lineups.map((lu) => ({ ...lu, key: "X", seats: 8 }));
  let { graph, note } = applyEdit(base, { op: "updateNode", node: "finals-seeding", set: { title: "Seeding", lineups } });
  assert.deepStrictEqual(graph.nodes["finals-seeding"].lineups.map((lu) => [lu.key, lu.seats]), [["A", 8], ["B", 8]]);
  // Each final's line-up is filled by the seeding alone, so its seats follow.
  assert.deepStrictEqual([graph.nodes["final-A"].lineups[0].seats, graph.nodes["final-B"].lineups[0].seats], [8, 8]);
  assert.strictEqual(note, "Renamed Finals seeding to Seeding, and changed: line-ups, and the seats in A Final, B Final");

  ({ graph, note } = applyEdit(base, { op: "updateNode", node: "final-A", set: { repeats: 3, points: [12, 9, 7] } }));
  assert.strictEqual(note, "Changed A Final: repeats, points");
  sound(graph);

  refused(() => applyEdit(base, { op: "updateNode", node: "board-x", set: {} }), "NOT_FOUND");
  refused(() => applyEdit(base, { op: "updateNode", node: "final-A", set: { seeding: "snake" } }), "UNKNOWN_SETTING");
  refused(() => applyEdit(base, { op: "updateNode", node: "final-A", set: { lineups: [] } }), "LIST_LENGTH");
  refused(() => applyEdit(base, { op: "updateNode", node: "final-A", set: { title: "  " } }), "BAD_VALUE");
  refused(() => applyEdit(base, { op: "updateNode", node: "final-A", set: { outs: [{ to: "all" }] } }), "BAD_VALUE");
  // An output's role belongs to the bracket that built it, so an edit can't set one.
  const before = base.nodes["final-A"].outs[0].role;
  assert.strictEqual(applyEdit(base, { op: "updateNode", node: "final-A", set: { outs: [{ role: "drop" }] } }).graph.nodes["final-A"].outs[0].role, before);

  // Values the edit can't judge are left to validateGraph, which names the rule.
  ({ graph } = applyEdit(base, { op: "updateNode", node: "final-A", set: { combine: "position" } }));
  assert.match(validateGraph(graph, SESSIONS).join(" "), /a single race only works for a single round/);
});

test("race rules: a new group and bracket start with a new group's, a bracket's races take its own, and nonsense is named", () => {
  const rules = { channelsMhz: null, timeLimitSeconds: null, windowSeconds: 30, minLapSeconds: null, countdown: null };
  let { graph, nodeId } = applyEdit(championship(), { op: "addNode", type: "rankingGroup", session: "finals" }, NAMES);
  assert.deepStrictEqual(
    Object.fromEntries(Object.keys(rules).map((field) => [field, graph.nodes[nodeId][field]])),
    rules
  );
  ({ graph } = edit(championship(), { op: "addNode", type: "nodeGroup", session: "finals" }, { op: "updateNode", node: "bracket", set: { timeLimitSeconds: 120, countdown: "beeps" } }));
  const races = Object.values(graph.nodes).filter((n) => n.parent === "bracket" && n.type === "rankingGroup");
  assert.ok(races.length > 1);
  races.forEach((race) =>
    assert.deepStrictEqual([race.channelsMhz, race.timeLimitSeconds, race.windowSeconds, race.minLapSeconds, race.countdown], [null, 120, 30, null, "beeps"])
  );

  const { note } = applyEdit(championship(), { op: "updateNode", node: "qualifying", set: { timeLimitSeconds: 120, minLapSeconds: 5 } });
  assert.strictEqual(note, "Changed Qualifying: time limit, minimum lap");
  ({ graph } = applyEdit(championship(), { op: "updateNode", node: "qualifying", set: { channelsMhz: [5658, 5658], timeLimitSeconds: 0, windowSeconds: -1, countdown: "klaxon" } }));
  assert.deepStrictEqual(validateGraph(graph, SESSIONS), [
    'Node "qualifying" has the same channel twice.',
    'Node "qualifying" has an unknown countdown "klaxon".',
    `Node "qualifying" has a time limit that isn't a number of seconds.`,
    'Node "qualifying" needs the window to finish a lap, in seconds.',
  ]);
});

test("a node races by the event's channels, minimum lap and countdown until it has its own, and by the standard channels for its seats when the event has none", () => {
  const four = [5658, 5732, 5843, 5917];
  const imd6 = [5658, 5695, 5760, 5800, 5880, 5917];
  const { graph } = edit(
    championship(),
    { op: "addNode", type: "nodeGroup", session: "finals" },
    { op: "updateNode", node: "bracket", set: { countdown: "beeps" } },
    { op: "updateNode", node: "qualifying", set: { minLapSeconds: 0 } }
  );
  const rulesIn = (eventRules, id) => {
    const { channelsMhz, minLapSeconds, countdown } = evaluateFormat(graph, { eventRules }).raceRules[id].rules;
    return [channelsMhz, minLapSeconds, countdown];
  };
  assert.deepStrictEqual(rulesIn(undefined, "qualifying"), [imd6, 0, "random"], "none is a minimum lap of its own");
  assert.deepStrictEqual(rulesIn(undefined, "bracket"), [four, 3, "beeps"]);
  const event = { channelsMhz: [5695, 5760, 5800, 5880, 5917, 5658], minLapSeconds: 8, countdown: "random" };
  assert.deepStrictEqual(rulesIn(event, "qualifying"), [event.channelsMhz, 0, "random"]);
  assert.deepStrictEqual(rulesIn(event, "bracket.R1"), [event.channelsMhz, 8, "beeps"], "a bracket's races are run as it is");
  assert.deepStrictEqual(rulesIn({ ...event, countdown: "beeps" }, "final-A")[2], "beeps");
});

test("a group with more seats than channels is a check, as race control can't run its races", () => {
  const { graph } = applyEdit(championship(), { op: "updateNode", node: "qualifying", set: { channelsMhz: [5658, 5732] } });
  const { checks } = evaluateFormat(graph, {});
  const channels = checks.filter((c) => c.code === "channels");
  assert.deepStrictEqual(channels, [
    { level: "warn", code: "channels", node: "qualifying", text: "Qualifying races 6 pilots but has channels for 2, so race control can't run its races." },
  ]);
  assert.ok(checks.indexOf(channels[0]) < checks.findIndex((c) => c.level === "ok"), "listed above what is fine");
});

test("a line-up added to qualifying into one final is the B Final, in the draw and its group alike", () => {
  const add = { op: "addItem", node: "finals-seeding", list: "lineups" };
  const { graph } = applyEdit(applyEdit(getPreset("one-final").graph, add).graph, add);
  assert.deepStrictEqual(graph.nodes["finals-seeding"].lineups.map((lu) => lu.label), ["A Final", "B Final", "C Final"]);
  const { title, lineups } = graph.nodes.finals;
  assert.deepStrictEqual([title, lineups.map((lu) => [lu.code, lu.label])], ["Finals", [["A", "A Final"], ["B", "B Final"], ["C", "C Final"]]]);

  graph.entered = enteredOf([...Array(13).keys()].map((i) => i + 1));
  graph.frames.forEach((f, i) => (f.sessionId = i + 1));
  const { state } = dryRun(graph, {}, { formats: formatsOf(graph), then: "end" });
  const { order, checks } = evaluateFormat(graph, state);
  assert.deepStrictEqual(order.slots.filter((sl) => sl.group === "finals").map((sl) => sl.code), ["C1", "B1", "A1", "C2", "B2", "A2", "C3", "B3", "A3"]);
  assert.deepStrictEqual(checks.filter((c) => ["bad", "warn"].includes(c.level)), [], "nothing more to set up");

  const renamed = applyEdit(graph, { op: "updateNode", node: "finals-seeding", set: { lineups: [{}, {}, { label: "Consolation" }] } }).graph;
  assert.strictEqual(applyEdit(renamed, add).graph.nodes["finals-seeding"].lineups[3].label, "Heat 4", "a name that doesn't count on");
});

test("adding and removing line-ups, outputs and tiers keeps every wire on the item it named", () => {
  const base = championship();
  // The draw fills Qualifying heat for heat, so a heat added to it is added there too, wired.
  let { graph, note } = applyEdit(base, { op: "addItem", node: "qualifying-draw", list: "lineups" });
  assert.deepStrictEqual(graph.nodes["qualifying-draw"].lineups[2], { key: "H3", label: "Heat 3", seats: 6 });
  assert.deepStrictEqual(graph.nodes.qualifying.lineups[2], { label: "Heat 3", code: "H3", seats: 6 });
  assert.deepStrictEqual(graph.nodes.qualifying.ins.lu2, [{ node: "qualifying-draw", out: "H3" }]);
  assert.strictEqual(note, "Added Heat 3 to Qualifying draw and Qualifying, wired together");
  sound(graph);

  // Removed at the draw, a heat goes from Qualifying too, with any hand edit that put a pilot in
  // it; a group's line-ups are numbered, so the inputs after it move up.
  graph.nodes["qualifying-draw"].pins = { 3: "H1", 4: "H2" };
  let removedLineup;
  ({ graph, note, removedLineup } = applyEdit(graph, { op: "removeItem", node: "qualifying-draw", list: "lineups", index: 0 }));
  assert.deepStrictEqual(graph.nodes["qualifying-draw"].pins, { 4: "H2" });
  assert.deepStrictEqual(graph.nodes.qualifying.ins, { lu0: [{ node: "qualifying-draw", out: "H2" }], lu1: [{ node: "qualifying-draw", out: "H3" }] });
  assert.deepStrictEqual(removedLineup, { node: "qualifying", index: 0 });
  assert.strictEqual(note, "Removed Heat 1 from Qualifying draw and Qualifying");

  // The group leads nothing: a line-up removed there goes alone, and the draw, no longer
  // filling it heat for heat, adds its next heat to itself only.
  ({ graph, removedLineup } = applyEdit(graph, { op: "removeItem", node: "qualifying", list: "lineups", index: 0 }));
  assert.deepStrictEqual(graph.nodes.qualifying.ins, { lu0: [{ node: "qualifying-draw", out: "H3" }] });
  assert.deepStrictEqual(removedLineup, { node: "qualifying", index: 0 });
  ({ graph } = applyEdit(graph, { op: "addItem", node: "qualifying-draw", list: "lineups" }));
  assert.deepStrictEqual([graph.nodes["qualifying-draw"].lineups.length, graph.nodes.qualifying.lineups.length], [3, 1]);

  // Finals seeding feeds a group per final, so a line-up added there is its own.
  ({ graph, note } = applyEdit(base, { op: "addItem", node: "finals-seeding", list: "lineups" }));
  assert.deepStrictEqual([graph.nodes["final-A"].lineups.length, graph.nodes["final-B"].lineups.length], [1, 1]);
  assert.strictEqual(note, "Added C Final to Finals seeding", "named on from the last");

  ({ graph } = applyEdit(base, { op: "removeItem", node: "event-result", list: "tiers", index: 1 }));
  assert.deepStrictEqual(graph.nodes["event-result"].tiers.map((r) => r.label), ["A Final", "Not in a final"]);
  assert.deepStrictEqual(graph.nodes["event-result"].ins.t1, [{ node: "finals-seeding", out: "rest" }]);

  ({ graph } = edit(base, { op: "updateNode", node: "final-A", set: { outs: [{ label: "Top 2", to: 2 }] } }, { op: "addItem", node: "final-A", list: "outs" }));
  assert.deepStrictEqual(graph.nodes["final-A"].outs[1], { key: "cut2", label: "Rest", role: "flow", from: 2, to: null });
  sound(graph);

  refused(() => applyEdit(base, { op: "removeItem", node: "final-A", list: "lineups", index: 0 }), "LAST_ONE");
  refused(() => applyEdit(base, { op: "removeItem", node: "final-A", list: "lineups", index: 4 }), "NOT_FOUND");
  refused(() => applyEdit(base, { op: "addItem", node: "entrants", list: "lineups" }), "UNKNOWN_LIST");
});

test("a draw's seats carry on into the line-ups it fills alone", () => {
  const base = championship();
  const fours = base.nodes["qualifying-draw"].lineups.map((lu) => ({ ...lu, seats: 4 }));
  let { graph, note } = applyEdit(base, { op: "updateNode", node: "qualifying-draw", set: { lineups: fours } });
  assert.deepStrictEqual(graph.nodes.qualifying.lineups.map((lu) => lu.seats), [4, 4]);
  assert.strictEqual(note, "Changed Qualifying draw: line-ups, and the seats in Qualifying");

  // Renaming a heat changes no seats, so nothing follows.
  const renamed = base.nodes["qualifying-draw"].lineups.map((lu, i) => ({ ...lu, label: `Round robin ${i + 1}` }));
  ({ graph, note } = applyEdit(base, { op: "updateNode", node: "qualifying-draw", set: { lineups: renamed } }));
  assert.deepStrictEqual(graph.nodes.qualifying.lineups.map((lu) => lu.seats), [6, 6]);
  assert.strictEqual(note, "Changed Qualifying draw: line-ups");

  // A line-up wired from two places takes its seats from neither.
  ({ graph } = edit(base, { op: "connect", from: { node: "qualifying-draw", out: "H2" }, to: { node: "qualifying", in: "lu0" } }, { op: "updateNode", node: "qualifying-draw", set: { lineups: fours } }));
  assert.deepStrictEqual(graph.nodes.qualifying.lineups.map((lu) => lu.seats), [6, 4]);
});

test("sessions: a node moves between them, a new one starts empty, and the event result is a Standings node", () => {
  const base = championship();
  let { graph, note } = applyEdit(base, { op: "addSession", name: "Practice Finals!", sessionId: 3 });
  assert.deepStrictEqual(graph.frames[2], { id: "practice-finals", sessionId: 3, nodes: [], running: { order: "linear", sequence: [] } });
  assert.strictEqual(note, "Added a session: Practice Finals!");

  // Only what a session runs, and a draw, can be in one.
  refused(() => applyEdit(graph, { op: "setSession", node: "event-result", session: "finals" }, NAMES), "NOT_FOR_SESSION");
  refused(() => applyEdit(graph, { op: "setSession", node: "event-result-board", session: null }, NAMES), "NOT_FOR_SESSION");
  refused(() => applyEdit(graph, { op: "addNode", type: "board", session: "finals" }, NAMES), "NOT_FOR_SESSION");
  const boardInSession = JSON.parse(JSON.stringify(graph));
  boardInSession.frames[0].nodes.push("event-result-board");
  assert.ok(validateGraph(boardInSession, { sessionIds: [1, 2, 3] }).some((e) => /"event-result-board", which can't be in a session/.test(e)));

  ({ graph } = applyEdit(graph, { op: "setSession", node: "final-B", session: "practice-finals" }, NAMES));
  assert.deepStrictEqual([graph.frames[1].running.sequence, graph.frames[2].running.sequence], [["final-A"], ["final-B"]]);
  sound(graph);

  ({ graph } = applyEdit(graph, { op: "updateSession", session: "finals", set: { order: "linear" } }));
  assert.strictEqual(graph.frames[1].running.order, "linear");
  ({ graph } = applyEdit(graph, { op: "removeSession", session: "practice-finals" }, NAMES));
  assert.strictEqual(graph.frames.length, 2);

  ({ graph } = applyEdit(base, { op: "updateSession", session: "finals", set: { sequence: ["final-A"] } }));
  assert.match(validateGraph(graph, SESSIONS).join(" "), /holds "final-B" but never runs it/);

  refused(() => applyEdit(base, { op: "setResult", node: "final-A" }), "NOT_STANDINGS");
  const [only] = base.results;
  assert.deepStrictEqual(applyEdit(base, { op: "setResult", node: only, isResult: false }).graph.results, []);
  assert.deepStrictEqual(applyEdit(base, { op: "setResult", node: only }).graph.results, [only], "marked already");
  assert.match(validateGraph({ ...base, results: ["final-A"] }, SESSIONS).join(" "), /list of Standings nodes/);
  refused(() => applyEdit(base, { op: "launch" }), "UNKNOWN_EDIT");
});

test("validateGraph: an output's places run forwards and boards have names of their own", () => {
  const graph = championship();
  graph.nodes["final-A"].outs = [{ key: "rank", label: "Ranking", from: 3, to: 2 }];
  graph.nodes["qualifying-board"].name = "event-result";
  const errors = validateGraph(graph, SESSIONS).join(" ");
  assert.match(errors, /output "Ranking" needs places that run from one to a later one/);
  assert.match(errors, /Two boards are called "event-result"/);
});

test("checks: a group in no session, a node with nothing wired in, no event result and no entrants", () => {
  let { graph } = edit(championship(), { op: "addNode", type: "rankingGroup" }, { op: "addNode", type: "board" });
  let codes = evaluateFormat(graph, {}).checks.map((c) => [c.code, c.level, c.node]);
  assert.ok(codes.some(([code, level, node]) => code === "no-session" && level === "warn" && node === "group-c"));
  assert.ok(codes.some(([code, , node]) => code === "unwired" && node === "board"));

  ({ graph } = applyEdit(graph, { op: "setResult", node: graph.results[0], isResult: false }));
  let checks = evaluateFormat(graph, {}).checks;
  assert.strictEqual(checks.find((c) => c.code === "conservation").text, "No Standings node is an event result yet, so nobody gets a place.");

  graph = { ...championship(), entered: enteredOf([]) };
  checks = evaluateFormat(graph, {}).checks;
  assert.deepStrictEqual(
    [checks.find((c) => c.code === "conservation").level, checks.find((c) => c.code === "conservation").text],
    ["warn", "No pilots are entered yet."]
  );
  codes = checks.map((c) => c.code);
  assert.ok(!codes.includes("unwired"), "the template wires everything");
});

// Duplicate copies a selection, as Blender's Shift+D does: wires between the
// copies come too, wires into them are kept, wires out of them aren't.
test("duplicating a draw with its group copies the wire between them and keeps the one coming in", () => {
  const base = championship();
  base.nodes["qualifying-draw"].pins = { 3: "H2" };
  base.nodes["qualifying-draw"].withdrawn = [4];
  const { graph, nodeIds, note } = applyEdit(base, { op: "duplicate", nodes: ["qualifying-draw", "qualifying"], dx: 0, dy: 300 }, NAMES);
  assert.deepStrictEqual(nodeIds, ["qualifying-draw-2", "qualifying-2"]);
  assert.strictEqual(note, "Duplicated Qualifying draw, Qualifying");
  const [draw, group] = nodeIds.map((id) => graph.nodes[id]);
  assert.deepStrictEqual(draw.ins.in, [{ node: "entrants", out: "out" }], "still fed by the entrants");
  assert.deepStrictEqual(group.ins.lu0, [{ node: "qualifying-draw-2", out: "H1" }], "fed by the copied draw, not the original");
  assert.deepStrictEqual([draw.pins, draw.withdrawn], [{}, []], "the original's pilot moves stay behind");
  assert.deepStrictEqual([group.title, group.code, group.y], ["Qualifying 2", "C", base.nodes.qualifying.y + 300], "A and B are the finals'");
  const readers = Object.values(graph.nodes).filter((n) => Object.values(n.ins || {}).flat().some((r) => r.node === "qualifying-2"));
  assert.deepStrictEqual(readers, [], "nothing reads the copy's ranking until it is wired");
  const frame = graph.frames.find((f) => f.id === "qualifying");
  assert.ok(frame.nodes.includes("qualifying-2") && frame.running.sequence.includes("qualifying-2"), "in the original's session");
  sound(graph);
});

test("a copied board gets a name of its own, and a copied final the next free code", () => {
  const { graph, nodeIds } = applyEdit(championship(), { op: "duplicate", nodes: ["final-A", "qualifying-board"] }, NAMES);
  const [final, board] = nodeIds.map((id) => graph.nodes[id]);
  assert.strictEqual(final.code, "C");
  assert.deepStrictEqual(final.ins, championship().nodes["final-A"].ins, "still seeded from the same places");
  assert.deepStrictEqual([board.name, board.ins.in], ["qualifying-2", [{ node: "qualifying", out: "rank" }]]);
  assert.strictEqual(graph.frames.find((f) => f.id === "finals").running.sequence.at(-1), "final-A-2");
  sound(graph);
});

test("a node group is copied whole, and a race inside one only with its group", () => {
  const { graph } = applyEdit(championship(), { op: "addNode", type: "nodeGroup", session: "finals" }, NAMES);
  const inner = Object.keys(graph.nodes).filter((id) => graph.nodes[id].parent === "bracket");
  refused(() => applyEdit(graph, { op: "duplicate", nodes: [inner[0]] }), "PART_OF_GROUP");
  refused(() => applyEdit(graph, { op: "duplicate", nodes: [] }), "NOTHING_PICKED");

  const copied = applyEdit(graph, { op: "duplicate", nodes: ["bracket", ...inner] }, NAMES);
  assert.deepStrictEqual(copied.nodeIds, ["bracket-2"]);
  const copiedInner = Object.keys(copied.graph.nodes).filter((id) => copied.graph.nodes[id].parent === "bracket-2");
  assert.strictEqual(copiedInner.length, inner.length);
  const finals = copied.graph.frames.find((f) => f.id === "finals");
  const races = copiedInner.filter((id) => copied.graph.nodes[id].type === "rankingGroup");
  assert.ok(races.length && races.every((id) => finals.nodes.includes(id)), "its races are in the original's session");
  sound(copied.graph);
});

test("a bracket moves as one in its session's running order, its races in the bracket's own order", () => {
  const { graph } = applyEdit(championship(), { op: "addNode", type: "nodeGroup", session: "finals" }, NAMES);
  const sequence = graph.frames.find((f) => f.id === "finals").running.sequence;
  const races = sequence.filter((id) => graph.nodes[id].parent === "bracket");
  const others = sequence.filter((id) => !races.includes(id));
  assert.ok(races.length > 2 && others.length > 0);
  const order = (ids) => applyEdit(graph, { op: "updateSession", session: "finals", set: { sequence: ids } }, NAMES);

  assert.deepStrictEqual(order([...races, ...others]).graph.frames.find((f) => f.id === "finals").running.sequence, [...races, ...others], "the whole bracket can move");
  refused(() => order([...others, races[1], races[0], ...races.slice(2)]), "BRACKET_ORDER");
  refused(() => order([races[0], ...others, ...races.slice(1)]), "BRACKET_ORDER");
});

test("a bracket whose rule book has only double elimination refuses single elimination, saying why", () => {
  const { graph } = edit(championship(), { op: "addNode", type: "nodeGroup", session: "finals" }, { op: "updateNode", node: "bracket", set: { bracket: "multigp16" } });
  assert.strictEqual(graph.nodes.bracket.doubleElimination, true, "its rule book's only kind");
  assert.throws(
    () => applyEdit(graph, { op: "updateNode", node: "bracket", set: { doubleElimination: false } }, NAMES),
    (error) => error instanceof EditError && error.code === "DOUBLE_ONLY" && /The rule book for this bracket \(MultiGP, 16 pilots\) has only double elimination/.test(error.message)
  );
  sound(edit(graph, { op: "updateNode", node: "bracket", set: { bracket: "fai16", doubleElimination: false } }).graph);
});
