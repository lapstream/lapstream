const test = require("node:test");
const assert = require("node:assert");

const { dryRun, evaluateFormat, sessionsFormat } = require("./formatFixture");
const { applyEdit, EditError } = require("../services/formatEngine/edits");
const { validateGraph } = require("../services/formatEngine/validate");
const { joinFormat } = require("../services/formatEngine/joinFormats");
const { serializeEvaluation } = require("../services/formatEngine/serialize");
const { calledTogether } = require("../services/formatEngine/turns");
const { turnsView } = require("../services/formatEngine/turnViews");

// Sessions that take turns (docs/ideas/entrants.md, "Taking turns"): the order they make, how one falls behind, stops or
// finishes without the other, and the edits that set them.

const PILOTS = { pro: [1, 2, 3, 4, 5, 6], sport: [11, 12, 13, 14, 15, 16], last: [21, 22] };

// The sessions `pro`, `sport` and `last` in that order, each with its [heats of two, repeats], and those of `turns` taking turns.
function format({ pro = [2], sport = [2], last = [1], turns = [{ sessions: ["pro", "sport"], by: "round" }] } = {}) {
  const heatsOf = (id, count) => Array.from({ length: count }, (_, i) => PILOTS[id].slice(i * 2, i * 2 + 2));
  const sessions = Object.entries({ pro, sport, last }).map(([id, [heats, repeats]], i) => ({ id, sessionId: i + 1, heats: heatsOf(id, heats), repeats }));
  return sessionsFormat(sessions, turns);
}

const short = (key) => key.replace("-group", "");
const flown = (keys) => Object.fromEntries(keys.map((key, i) => [key.replace(":", "-group:"), { seq: i + 1, entries: [] }]));
const orderOf = (graph, keys = [], state = {}) => evaluateFormat(graph, { ...state, runs: flown(keys) }).order;
// The races flown from `keys` on, each the one the order says is next, until none is or `most` have been.
function flyOn(graph, { keys = [], most = 12, state } = {}) {
  const all = [...keys];
  while (all.length < most) {
    const { next } = orderOf(graph, all, state);
    if (!next) break;
    all.push(short(next.id));
  }
  return all;
}

test("round by round, each session flies all its heats before the other's, and the next session waits for both", () => {
  const graph = format({ pro: [2, 2], sport: [2, 2], last: [1, 1] });
  assert.deepStrictEqual(flyOn(graph), [
    "pro:1:0", "pro:1:1", "sport:1:0", "sport:1:1",
    "pro:2:0", "pro:2:1", "sport:2:0", "sport:2:1",
    "last:1:0",
  ]);
});

test("race by race they swap at every race, and the longer session's extra heats end the round", () => {
  const graph = format({ pro: [3, 2], sport: [2, 2], turns: [{ sessions: ["pro", "sport"], by: "race" }] });
  assert.deepStrictEqual(flyOn(graph, { most: 10 }), [
    "pro:1:0", "sport:1:0", "pro:1:1", "sport:1:1", "pro:1:2",
    "pro:2:0", "sport:2:0", "pro:2:1", "sport:2:1", "pro:2:2",
  ]);
});

test("open rounds go on swapping until each is stopped, and the other carries on alone", () => {
  const graph = format();
  assert.deepStrictEqual(flyOn(graph, { most: 10 }).slice(6), ["sport:2:0", "sport:2:1", "pro:3:0", "pro:3:1"]);
  const stopped = { stops: { pro: { round: 1, mode: "round" } } };
  assert.deepStrictEqual(flyOn(graph, { most: 8, state: stopped }), ["pro:1:0", "pro:1:1", "sport:1:0", "sport:1:1", "sport:2:0", "sport:2:1", "sport:3:0", "sport:3:1"]);
});

test("a session with fewer rounds finishes first, and the other flies the rest of its own", () => {
  const graph = format({ pro: [2, 1], sport: [1, 3], last: [1, 1] });
  assert.deepStrictEqual(flyOn(graph), ["pro:1:0", "pro:1:1", "sport:1:0", "sport:2:0", "sport:3:0", "last:1:0"]);
});

test("a session that has fallen behind still flies its rounds, while a race missed in one session is skipped", () => {
  const graph = format({ pro: [2, 3], sport: [2, 3] });
  const behind = orderOf(graph, ["pro:1:0", "pro:1:1", "pro:2:0"]);
  assert.strictEqual(short(behind.next.id), "sport:1:0");
  assert.ok(!behind.slots.some((sl) => sl.state === "skipped"));

  const missed = evaluateFormat(graph, { runs: flown(["pro:1:1"]) });
  assert.deepStrictEqual(missed.order.slots.filter((sl) => sl.state === "skipped").map((sl) => short(sl.id)), ["pro:1:0"]);
  assert.strictEqual(short(missed.checks.find((c) => c.code === "races-skipped").subject), "pro:1:1");

  const past = orderOf(graph, ["pro:1:0", "last:1:0"]);
  assert.ok(past.slots.filter((sl) => sl.set && sl.state !== "done").every((sl) => sl.state === "skipped"), "a later session passes both");
});

// The checks on pilots who fly the end of one session's turn and the start of the next, with pilots 1 to 6 in Pro and
// `sport` in Sport's heats, once `keys` have flown.
function twiceIn({ sport, by = "round", keys = [], repeats }) {
  const heats = { pro: [[1, 2], [3, 4]], sport };
  const sessions = Object.entries(heats).map(([id, own], i) => ({ id, sessionId: i + 1, heats: own, repeats }));
  const graph = sessionsFormat(sessions, [{ sessions: ["pro", "sport"], by }]);
  const names = Object.fromEntries(graph.entered.pilotIds.map((id) => [id, `Pilot ${id}`]));
  const { checks } = evaluateFormat(graph, { runs: flown(keys), names, sessionNames: { pro: "5-inch Qualifying", sport: "7-inch Qualifying" } });
  return checks.filter((c) => c.code === "twice-across-turns");
}

test("a pilot who flies the last race of one turn and the first of the next is named with both, and the draw to change", () => {
  const [check, ...others] = twiceIn({ sport: [[4, 11], [12, 13]] });
  assert.deepStrictEqual([check.text, check.node, check.level, others], ["Pilot 4 flies 5-inch R1 L2 and then 7-inch R1 L1 straight away.", "sport-draw", "warn", []]);
  assert.deepStrictEqual(twiceIn({ sport: [[11, 1], [12, 3]] }), [], "with a race between them");
  const swapping = twiceIn({ sport: [[1, 2], [12, 13]], by: "race" });
  assert.deepStrictEqual(swapping.map((c) => c.text), ["Pilot 1 and Pilot 2 fly 5-inch R1 L1 and then 7-inch R1 L1 straight away."]);
});

test("flying twice in a row is told a round ahead in open rounds, and once for the same two heats", () => {
  const across = twiceIn({ sport: [[11, 12], [1, 13]] });
  assert.deepStrictEqual(across.map((c) => c.text), ["Pilot 1 flies 7-inch R1 L2 and then 5-inch R2 L1 straight away."]);
  const fixed = { sport: [[4, 11], [12, 13]], repeats: 3 };
  assert.strictEqual(twiceIn(fixed).length, 1);
  const [next] = twiceIn({ ...fixed, keys: ["pro:1:0", "pro:1:1", "sport:1:0"] });
  assert.match(next.text, /5-inch pro2.L2 and then 7-inch sport2.L1/, "the next time they meet, once the first has flown");
});

test("Next round plays one session's round, or the round they share when they swap race by race", () => {
  const formats = { "pro-group": { rankingMode: "consecutive", scoringLaps: 3 }, "sport-group": { rankingMode: "consecutive", scoringLaps: 3 } };
  const racesIn = (by) => dryRun(format({ turns: [{ sessions: ["pro", "sport"], by }] }), {}, { formats, then: "round" }).races;
  assert.deepStrictEqual([racesIn("round"), racesIn("race")], [2, 4]);
});

const NAMES = { sessionNames: { pro: "Pro Qualifying", sport: "Sport Qualifying", last: "Finals" } };
const SOUND = { sessionIds: [1, 2, 3] };
const edit = (graph, asked) => applyEdit(graph, asked, NAMES);
const refused = (fn, code) => assert.throws(fn, (error) => error instanceof EditError && error.code === code);

test("setting sessions to take turns brings them together, and taking them out again ends it", () => {
  const { graph, note } = edit(format({ turns: [] }), { op: "setTurns", session: "last", others: ["pro"], by: "race" });
  assert.deepStrictEqual(graph.turns, [{ sessions: ["pro", "last"], by: "race" }]);
  assert.deepStrictEqual(graph.frames.map((f) => f.id), ["pro", "last", "sport"]);
  assert.strictEqual(note, "Pro Qualifying and Finals take turns, race by race");
  assert.deepStrictEqual(validateGraph(graph, SOUND), []);

  refused(() => edit(graph, { op: "setTurns", session: "sport", others: ["last"], by: "round" }), "TAKES_TURNS");
  refused(() => edit(graph, { op: "setTurns", session: "last", others: ["pro"], by: "lap" }), "BAD_VALUE");
  assert.deepStrictEqual(edit(graph, { op: "setTurns", session: "last", others: [] }).graph.turns, []);
  assert.deepStrictEqual(edit(graph, { op: "removeSession", session: "pro" }).graph.turns, [], "one left has nobody to take turns with");
});

test("a session can't take turns with one whose results it waits for, set or wired so", () => {
  const cut = edit(format(), { op: "disconnect", from: { node: "entrants", out: "out" }, to: { node: "sport-draw", in: "in" } }).graph;
  const wire = { op: "connect", from: { node: "pro-group", out: "rank" }, to: { node: "sport-draw", in: "in" } };
  refused(() => edit(cut, wire), "WAITS");
  const waiting = edit({ ...cut, turns: [] }, wire).graph;
  refused(() => edit(waiting, { op: "setTurns", session: "pro", others: ["sport"] }), "WAITS");
  const errors = validateGraph({ ...waiting, turns: format().turns }, SOUND);
  assert.deepStrictEqual(errors, ["A session can't take turns with one whose results it waits for."]);
});

test("a format added to one that holds the same sessions keeps its own turns apart", () => {
  const graph = format();
  joinFormat(graph, structuredClone(format()), [{ key: "out", name: null }]);
  const [own, added] = graph.turns;
  assert.deepStrictEqual(own.sessions, ["pro", "sport"]);
  assert.strictEqual(new Set([...own.sessions, ...added.sessions]).size, 4);
  assert.ok(added.sessions.every((id) => graph.frames.some((f) => f.id === id)));
});

test("sessions that run together are named together, words they share once", () => {
  assert.strictEqual(calledTogether(["Pro Qualifying", "Sport Qualifying"]), "Pro and Sport Qualifying");
  assert.strictEqual(calledTogether(["Qualifying", "Sport Qualifying"]), "Qualifying and Sport Qualifying");
  assert.strictEqual(calledTogether(["Finals"]), "Finals");
});

// What the pages are given for `graph`: each of its rows of races as `[row, labels]`, and its sessions' panels.
function shown(graph) {
  const state = { sessionNames: NAMES.sessionNames };
  const result = { ...evaluateFormat(graph, state), state };
  const rows = new Map();
  const { slots, repeats } = serializeEvaluation(graph, result).runningOrder;
  slots.filter((sl) => sl.inTurns).forEach(({ inTurns: { row, label } }) => rows.set(row, [...(rows.get(row) || []), label]));
  return { rows: [...rows], repeats, panels: turnsView(graph, result.ev, state) };
}

test("the pages name each row and race by whose it is, and open rounds go on once, after them all", () => {
  const { rows, repeats, panels } = shown(format());
  assert.deepStrictEqual(rows, [["Pro R1", ["L1", "L2"]], ["Sport R1", ["L1", "L2"]]]);
  assert.deepStrictEqual(repeats.map((item) => short(item.after)), ["sport:1:1", "last:1:0"]);
  assert.deepStrictEqual(panels.get("pro").turns, { by: "round", sessions: ["pro", "sport"], example: { steps: ["Pro R1", "Sport R1", "Pro R2", "Sport R2"], goesOn: true } });
  assert.strictEqual(panels.get("last").turns, null);

  const swapping = shown(format({ pro: [3], turns: [{ sessions: ["pro", "sport"], by: "race" }] }));
  const steps = ["Pro L1", "Sport L1", "Pro L2", "Sport L2", "Pro L3"];
  assert.deepStrictEqual(swapping.rows, [["R1", steps]]);
  assert.deepStrictEqual(swapping.panels.get("sport").turns.example, { steps, goesOn: true });
});

test("a session's panel says why another can't take turns with it", () => {
  const cut = edit(format({ turns: [] }), { op: "disconnect", from: { node: "entrants", out: "out" }, to: { node: "last-draw", in: "in" } }).graph;
  const graph = edit(cut, { op: "connect", from: { node: "pro-group", out: "rank" }, to: { node: "last-draw", in: "in" } }).graph;
  const choices = (of, id) => shown(of).panels.get(id).turnChoices.map(({ session, isOn, why }) => [session, isOn, why]);
  assert.deepStrictEqual(choices(graph, "pro"), [["sport", false, null], ["last", false, "waits for Pro Qualifying"]]);
  assert.deepStrictEqual(choices(graph, "last"), [["pro", false, "has to finish first"], ["sport", false, null]]);
  const taking = { ...graph, turns: [{ sessions: ["pro", "sport"], by: "round" }] };
  assert.deepStrictEqual(choices(taking, "sport"), [["pro", true, null], ["last", false, "waits for Pro Qualifying"]], "nor with one that takes turns with it");
  assert.deepStrictEqual(choices(taking, "last"), [["pro", false, "takes turns with Sport Qualifying"], ["sport", false, "takes turns with Pro Qualifying"]]);
});
