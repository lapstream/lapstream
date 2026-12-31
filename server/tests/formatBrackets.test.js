const test = require("node:test");
const assert = require("node:assert");

const { applyEdit, EditError } = require("../services/formatEngine/edits");
const { validateGraph } = require("../services/formatEngine/validate");
const { buildBrackets, stakesOf } = require("../services/bracketBoards");
const { dryRun, enteredOf, evaluateFormat } = require("./formatFixture");

// Bracket node groups. The FAI and MultiGP brackets are transcribed from their rule books
// (formatEngine/brackets.js), so these tests check the build against the published charts and
// classification tables, and play every bracket to the end with made-up results.

const SIZES = { fai16: 16, fai32: 32, fai64: 64, multigp16: 16, headsUp8: 8, headsUp16: 16 };

// An event of `size` entrants, in qualifying order (pilot k is seed k), running one bracket in
// one session, with its places and the pilots left out stacked into the event result.
function bracketEvent(bracket, extra = {}) {
  const size = SIZES[bracket];
  const empty = {
    entered: enteredOf([...Array(size).keys()].map((i) => i + 1)),
    nodes: { entrants: { id: "entrants", type: "entrants", ins: {} } },
    frames: [{ id: "bracket", sessionId: 1, nodes: [], running: { order: "linear", sequence: [] } }],
  };
  const edits = [
    { op: "addNode", type: "nodeGroup", session: "bracket" },
    { op: "updateNode", node: "bracket", set: { bracket, ...extra } },
    { op: "connect", from: { node: "entrants", out: "out" }, to: { node: "bracket", in: "in" } },
    { op: "addNode", type: "standings" },
    { op: "addItem", node: "standings", list: "tiers" },
    { op: "connect", from: { node: "bracket", out: "places" }, to: { node: "standings", in: "t0" } },
    { op: "connect", from: { node: "bracket", out: "rest" }, to: { node: "standings", in: "t1" } },
    { op: "setResult", node: "standings" },
  ];
  return edits.reduce((graph, edit) => applyEdit(graph, edit).graph, empty);
}

// Every race scored as a race to its distance, as the store would resolve it.
const formatsOf = (graph) =>
  Object.fromEntries(Object.values(graph.nodes).filter((n) => n.type === "rankingGroup").map((n) => [n.id, { rankingMode: "race_result", raceDistance: n.raceDistance }]));

function playOut(graph, seed = 3, races = null) {
  const sim = dryRun(graph, {}, { formats: formatsOf(graph), ...(races === null ? { then: "end" } : { races }), seed });
  return { sim, result: evaluateFormat(graph, sim.state) };
}

// The bracket overlay's view of the one bracket, with pilots 1-99 as the entrants' identities.
function bracketBoard(graph, result) {
  const identities = [...Array(99).keys()].map((i) => ({ pilotId: String(i + 1), name: `Pilot ${i + 1}` }));
  return buildBrackets(graph, result.ev, result.order, identities)[0];
}

// Who finished `place` in a race of the bracket.
const finisher = (result, race, place) => result.ev.info[`bracket.R${race}`].ranking[place - 1].p;

// Every way a bracket can be run: double elimination, and where its rule book allows, single
// elimination with and without a small final.
const VARIANTS = Object.keys(SIZES).flatMap((bracket) => [
  [bracket, { reset: bracket.startsWith("headsUp") }],
  ...(bracket.startsWith("multigp") ? [] : [true, false].map((smallFinal) => [bracket, { doubleElimination: false, smallFinal }])),
]);

test("every bracket builds a sound format and places every pilot once when played to the end", () => {
  VARIANTS.forEach(([bracket, settings]) => {
    const name = `${bracket} ${JSON.stringify(settings)}`;
    const graph = bracketEvent(bracket, settings);
    assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), [], name);
    const { sim, result } = playOut(graph);
    assert.ok(sim.done, `${name} plays to the end`);
    const placed = result.ev.out({ node: "standings", out: "out" }).items;
    assert.strictEqual(new Set(placed.map((i) => i.p)).size, SIZES[bracket], `${name} places everyone`);
    assert.strictEqual(placed.length, SIZES[bracket], `${name} places each pilot once`);
    const bad = result.checks.filter((c) => c.level === "bad").map((c) => c.text);
    assert.deepStrictEqual(bad, [], `${name} has no wire to nowhere and no pilot in two places`);
  });
});

test("a bracket's race is named in full by its title then its stage, and a final run until won by its race", () => {
  const full = (graph) => Object.fromEntries(evaluateFormat(graph, {}).order.slots.map((sl) => [sl.name, sl.fullName]));
  const double = full(bracketEvent("multigp16"));
  assert.strictEqual(double.R5, "Race 5, losers round 1");
  assert.strictEqual(double.R11, "Race 11, winners final");
  assert.strictEqual(double.F1, "Final, race 1");
  const single = full(bracketEvent("fai16", { doubleElimination: false, smallFinal: true }));
  assert.strictEqual(single.S1, "Semi 1, semi-final");
  assert.strictEqual(single.SF, "Small final", "a race whose stage is its title names it once");
});

test("FAI 16 is Annex C.3: its seeding, its double elimination sequence and its classification", () => {
  const graph = bracketEvent("fai16");
  const nodes = graph.nodes;
  assert.deepStrictEqual(
    nodes["bracket.seeding"].lineups.map((lu) => [lu.key, lu.seeds]),
    [["R1", [16, 1, 8, 9]], ["R2", [13, 4, 5, 12]], ["R3", [14, 3, 6, 10]], ["R4", [15, 2, 7, 11]]]
  );
  const seats = (race) => nodes[`bracket.${race}`].ins.lu0.map((r) => `${r.out.slice(1)}@${r.node.slice("bracket.R".length)}`);
  assert.deepStrictEqual(seats("R9"), ["4@8", "2@6", "1@5", "3@7"]);
  assert.deepStrictEqual(seats("R13"), ["4@12", "2@11", "1@11", "3@12"]);
  assert.deepStrictEqual(seats("final"), ["2@13", "2@12", "1@12", "1@13"]);
  assert.deepStrictEqual(
    nodes["bracket.places"].tiers.map((r) => r.label),
    ["Final", "3rd in race 13", "4th in race 13", "3rd in race 11", "4th in race 11", "3rd and 4th in races 9 and 10", "3rd and 4th in races 5 and 6"]
  );
  assert.deepStrictEqual(graph.frames[0].running.sequence.slice(-3), ["bracket.R12", "bracket.R13", "bracket.final"], "the rule book's race order");
  assert.strictEqual(nodes["bracket.final"].repeats, 1, "one final race unless successive finals are chosen");
});

test("knockout places follow each rule book: FAI by qualifying ranking, MultiGP 3rds above 4ths then seed", () => {
  // FAI: the 3rds and 4ths of races 9 and 10 share places 9-12, best qualifier first.
  let { result } = playOut(bracketEvent("fai16"));
  let tiers = result.ev.info["bracket.places"].tiers;
  let tier = tiers.find((r) => r.tier.label === "3rd and 4th in races 9 and 10");
  const out910 = [finisher(result, 9, 3), finisher(result, 9, 4), finisher(result, 10, 3), finisher(result, 10, 4)];
  assert.deepStrictEqual(tier.items.map((i) => i.p), out910.slice().sort((a, b) => a - b));
  assert.deepStrictEqual(tier.items.map((i) => i.place), [9, 10, 11, 12]);

  // MultiGP: 3rds of races 9 and 10 take 9-10 by seed, then their 4ths take 11-12.
  ({ result } = playOut(bracketEvent("multigp16")));
  tiers = result.ev.info["bracket.places"].tiers;
  tier = tiers.find((r) => r.tier.label === "3rd in races 9 and 10");
  assert.deepStrictEqual(tier.items.map((i) => i.p), [finisher(result, 9, 3), finisher(result, 10, 3)].sort((a, b) => a - b));
  assert.deepStrictEqual(tier.items.map((i) => i.place), [9, 10]);
  assert.deepStrictEqual(tiers.find((r) => r.tier.label === "4th in races 9 and 10").items.map((i) => i.place), [11, 12]);

  // Either can be switched to sharing the place instead.
  ({ result } = playOut(bracketEvent("fai16", { rule: "tie" })));
  tier = result.ev.info["bracket.places"].tiers.find((r) => r.tier.label === "3rd and 4th in races 9 and 10");
  assert.deepStrictEqual(tier.items.map((i) => [i.place, i.tied]), [[9, true], [9, true], [9, true], [9, true]]);
});

test("finals: MultiGP's is Chase the Ace, FAI's one race or first to two wins", () => {
  const multigp = bracketEvent("multigp16").nodes["bracket.final"];
  assert.deepStrictEqual([multigp.repeats, multigp.combine, multigp.wins, multigp.winNeedsDistance], ["untilWon", "wins", 2, true]);
  const fai = bracketEvent("fai16", { final: "untilWon" }).nodes["bracket.final"];
  assert.deepStrictEqual([fai.repeats, fai.wins, fai.winNeedsDistance], ["untilWon", 2, false], "FAI counts a win as placing first");
  const { result } = playOut(bracketEvent("multigp16"));
  const final = result.ev.info["bracket.final"];
  assert.strictEqual(final.status, "final");
  assert.strictEqual(final.ranking[0].wins, 2);
});

test("running order: a final run until someone has won ends with a repeat item until it is decided", () => {
  const graph = bracketEvent("multigp16");
  const { order } = evaluateFormat(graph, {});
  const finalRuns = order.slots.filter((sl) => sl.group === "bracket.final");
  assert.deepStrictEqual(order.repeats, [
    { after: finalRuns[finalRuns.length - 1].id, frame: "bracket", group: "bracket.final", repeats: "untilWon", text: "Race repeats until someone has won twice" },
  ]);
  assert.deepStrictEqual(playOut(graph).result.order.repeats, [], "decided");
});

// Plays a bracket to the end with chosen results: `order(slot, seats)` lists a race's pilots
// best first, and `short(slot)` says whether nobody finishes it.
function playWith(graph, order, short = () => false) {
  const state = { runs: {}, locks: {} };
  let result = evaluateFormat(graph, state);
  for (let seq = 1; result.order.next && seq < 100; seq++) {
    const slot = result.order.next;
    const seats = result.ev.info[slot.group].lus[slot.li].seats.map((s) => Number(s.p));
    const laps = short(slot) ? 1 : graph.nodes[slot.group].raceDistance;
    const entries = order(slot, seats).map((pilotId, i) => ({ pilotId, position: i + 1, laps, totalTimeMs: 60000 + i * 1000, bestLapMs: 20000, didNotStart: false }));
    state.runs[slot.id] = { seq, entries };
    state.locks[slot.group] = { ...(state.locks[slot.group] || {}), [slot.li]: seats };
    result = evaluateFormat(graph, state);
  }
  return result;
}

// The best qualifier wins every race they are in.
const bySeed = (slot, seats) => [...seats].sort((a, b) => a - b);
const finalRace = (slot) => slot.group === "bracket.final";

test("Ironman: the top qualifier, unbeaten through a MultiGP bracket, wins Chase the Ace by winning its first race", () => {
  const graph = bracketEvent("multigp16", { ironman: true });
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), []);
  assert.deepStrictEqual(evaluateFormat(graph, {}).ev.info["bracket.final"].ironman, { p: "1", state: "on" }, "on before a race is run");

  const result = playWith(graph, bySeed);
  const final = result.ev.info["bracket.final"];
  assert.strictEqual(final.status, "final", "decided after one race");
  assert.strictEqual(final.runs.length, 1);
  assert.deepStrictEqual([final.ranking[0].p, final.ranking[0].wins], ["1", 1]);
  assert.deepStrictEqual(final.ironman, { p: "1", state: "won" });
  assert.deepStrictEqual(bracketBoard(graph, result).final.ironman, { pilotId: 1, state: "won" }, "published for the overlay");

  // Without the clause, the same results need a second win.
  assert.strictEqual(playWith(bracketEvent("multigp16"), bySeed).ev.info["bracket.final"].runs.length, 2);
  assert.strictEqual(bracketBoard(bracketEvent("multigp16"), evaluateFormat(bracketEvent("multigp16"), {})).final.ironman, null);
});

test("Ironman is off for good once the top qualifier loses a bracket race, or doesn't win the first final race", () => {
  const graph = bracketEvent("multigp16", { ironman: true });
  const decided = (result) => {
    const final = result.ev.info["bracket.final"];
    return [final.status, final.runs.length, final.ranking[0].p, final.ranking[0].wins, final.ironman.state];
  };

  // Second to seed 8 in their first race (race 4), then winning everything: still two wins needed.
  const beaten = (slot, seats) => (slot.group === "bracket.R4" ? [8, 1, 9, 16] : bySeed(slot, seats));
  assert.deepStrictEqual(decided(playWith(graph, beaten)), ["final", 2, "1", 2, "off"]);

  // Unbeaten in the bracket, but second in the final's first race.
  const lostOpener = (slot, seats) => (finalRace(slot) && slot.round === 1 ? [...seats].sort((a, b) => b - a) : bySeed(slot, seats));
  const opener = playWith(graph, lostOpener);
  assert.deepStrictEqual(decided(opener), ["final", 3, "1", 2, "off"]);

  // Nobody finishes the final's first race: nobody won it, so neither did they (7.9.2).
  const unfinishedOpener = (slot) => finalRace(slot) && slot.round === 1;
  assert.deepStrictEqual(decided(playWith(graph, bySeed, unfinishedOpener)), ["final", 3, "1", 2, "off"]);
});

test("Ironman is only for a MultiGP bracket with Chase the Ace, and a new bracket switches it off", () => {
  const refusal = /Ironman is MultiGP's clause for Chase the Ace/;
  assert.ok(validateGraph(bracketEvent("fai16", { final: "untilWon", ironman: true }), { sessionIds: [1] }).some((e) => refusal.test(e)));
  assert.ok(validateGraph(bracketEvent("multigp16", { final: "single", ironman: true }), { sessionIds: [1] }).some((e) => refusal.test(e)));
  const switched = applyEdit(bracketEvent("multigp16", { ironman: true }), { op: "updateNode", node: "bracket", set: { bracket: "fai16" } }).graph;
  assert.strictEqual(switched.nodes.bracket.ironman, false);
  assert.strictEqual(switched.nodes["bracket.final"].ironman, undefined);
});

test("a heads-up bracket resets the grand final only if the losers'-side pilot wins it", () => {
  const graph = bracketEvent("headsUp8", { reset: true });
  assert.deepStrictEqual(graph.nodes["bracket.R1"].lineups[0].seats, 2);
  assert.deepStrictEqual(graph.nodes["bracket.seeding"].lineups.map((lu) => lu.seeds), [[1, 8], [4, 5], [2, 7], [3, 6]]);
  const before = evaluateFormat(graph, {});
  assert.strictEqual(before.order.slots.find((s) => s.code === "GF2").state, "if-needed");
  // Played with enough seeds, some grand finals need the reset and some don't.
  const outcomes = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => playOut(graph, seed).result.order.slots.find((s) => s.code === "GF2").state));
  assert.deepStrictEqual([...outcomes].sort(), ["done", "not-needed"]);
  assert.deepStrictEqual(
    graph.nodes["bracket.places"].tiers.map((r) => r.label),
    ["Grand final", "Out in losers final", "Out in losers round 3", "Out in losers round 2", "Out in losers round 1"]
  );
});

test("a node group's insides are built from its settings: edited through the group, or ungrouped", () => {
  let graph = bracketEvent("fai16");
  assert.throws(
    () => applyEdit(graph, { op: "updateNode", node: "bracket.R5", set: { raceDistance: 4 } }),
    (error) => error instanceof EditError && error.code === "PART_OF_GROUP" && /Race 5 is part of Bracket/.test(error.message)
  );
  assert.throws(() => applyEdit(graph, { op: "removeNode", node: "bracket.places" }), (error) => error.code === "PART_OF_GROUP");

  // A new bracket rebuilds the races and keeps them in the group's session.
  const { graph: bigger, note } = applyEdit(graph, { op: "updateNode", node: "bracket", set: { bracket: "fai32", raceDistance: 4 } });
  assert.strictEqual(note, "Changed Bracket: bracket, race distance");
  assert.strictEqual(bigger.frames[0].running.sequence.length, 30);
  assert.ok(!bigger.nodes["bracket.R30"], "no race 30 in FAI 32");
  assert.strictEqual(bigger.nodes["bracket.R29"].raceDistance, 4);

  // Ungrouped, the races are ordinary nodes with the same ids, wired straight through.
  graph = applyEdit(graph, { op: "ungroup", node: "bracket" }).graph;
  assert.ok(!graph.nodes.bracket && !graph.nodes["bracket.in"] && !graph.nodes["bracket.out"]);
  assert.ok(!graph.nodes["bracket.R5"].parent);
  assert.deepStrictEqual(graph.nodes["bracket.seeding"].ins.in, [{ node: "entrants", out: "out" }]);
  assert.deepStrictEqual(graph.nodes.standings.ins.t0, [{ node: "bracket.places", out: "out" }]);
  assert.deepStrictEqual(graph.nodes["bracket.places"].ins.qualifying, [{ node: "entrants", out: "out" }]);
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), []);
  assert.strictEqual(playOut(graph).sim.done, true);
  // What the page warns of before ungrouping: the bracket overlay draws only bracket nodes.
  assert.deepStrictEqual(buildBrackets(graph), []);

  graph = applyEdit(bracketEvent("fai16"), { op: "removeNode", node: "bracket" }).graph;
  assert.deepStrictEqual(Object.keys(graph.nodes).sort(), ["entrants", "standings"]);
  assert.deepStrictEqual(graph.frames[0].nodes, []);
});

test("the bracket overlay's view: races by side and column, what each place means, and the next race", () => {
  const graph = bracketEvent("fai16");
  const { result } = playOut(graph, 3, 4);
  const view = bracketBoard(graph, result);
  const race = (code) => view.races.find((r) => r.code === code);
  assert.strictEqual(view.bracket, "FAI, 16 pilots, double elimination");
  assert.strictEqual(view.elimination, "double");
  assert.strictEqual(view.smallFinal, null);
  assert.strictEqual(view.seatsPerRace, 4);
  assert.strictEqual(view.races.length, 13, "the final is drawn on its own");
  assert.deepStrictEqual(race("R1").seats.map((s) => [s.place, s.outcome]), [[1, "through"], [2, "through"], [3, "drop"], [4, "drop"]]);
  assert.deepStrictEqual(race("R1").seats.map((s) => s.pilotId), [1, 2, 3, 4].map((place) => Number(finisher(result, 1, place))), "in finishing order");
  assert.deepStrictEqual([race("R1").state, race("R5").state, race("R7").state, race("R9").state], ["done", "next", "ready", "wait"]);
  assert.deepStrictEqual(view.next, { race: "bracket.R5", code: "R5", title: "Race 5" });
  assert.ok(race("R9").seats.every((s) => s.pilotId === null && /^R\d+ · \d(st|nd|rd|th)$/.test(s.label)), "seats not yet known are labelled");
  assert.deepStrictEqual(["R1", "R5", "R7", "R12", "R13"].map((c) => [race(c).side, race(c).column]), [["winners", 1], ["losers", 2], ["winners", 2], ["winners", 3], ["losers", 5]]);
  assert.deepStrictEqual(race("R7").feeds.sort(), ["bracket.R1", "bracket.R2"]);
  assert.deepStrictEqual(race("R5").feeds, [], "drops to the losers' side are not lines");
  assert.deepStrictEqual(view.final.feeds.sort(), ["bracket.R12", "bracket.R13"]);
  assert.deepStrictEqual([view.final.kind, view.final.state, view.final.winner], ["single", "wait", null]);
  assert.strictEqual(view.pilots.length, 16, "the identities of the pilots it names, and no others");
});

test("the bracket overlay's focus: the race it is at, the races around it, and the one run last", () => {
  const graph = bracketEvent("fai16");
  const at = (races) => bracketBoard(graph, playOut(graph, 3, races).result).focus;
  const sorted = (focus) => ({ ...focus, races: [...focus.races].sort() });
  assert.deepStrictEqual(sorted(at(0)), { race: "bracket.R1", races: ["bracket.R1", "bracket.R7"], last: null });
  assert.deepStrictEqual(
    sorted(at(9)),
    { race: "bracket.R10", races: ["bracket.R10", "bracket.R11", "bracket.R5", "bracket.R6"], last: "bracket.R9" },
    "its own side's lines in and its top places' race out; the winners' drops into it are not framed"
  );
  assert.deepStrictEqual(sorted(at(null)), { race: "bracket.final", races: ["bracket.R12", "bracket.R13", "bracket.final"], last: "bracket.final" });

  // A grand final's reset is drawn in the final's box, so the focus is that box.
  const headsUp = bracketEvent("headsUp8", { reset: true });
  const reset = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((seed) => bracketBoard(headsUp, playOut(headsUp, seed, 14).result)).find((v) => v.final.resetNeeded);
  assert.strictEqual(reset.next.code, "GF2");
  assert.deepStrictEqual([reset.focus.race, reset.focus.last], [reset.final.id, reset.final.id]);
});

test("a seat filled by a race with no line into it says which race: the winners' side's drops", () => {
  const graph = bracketEvent("fai16");
  const { result } = playOut(graph, 3, 9);
  const view = bracketBoard(graph, result);
  const fromOf = (code) => new Map(view.races.find((r) => r.code === code).seats.map((s) => [s.pilotId, s.from]));
  // R10 is 4th in R7, 2nd in R5, 1st in R6 and 3rd in R8; R5 and R6 are drawn as lines into it.
  const r10 = fromOf("R10");
  assert.deepStrictEqual(
    [[7, 4], [5, 2], [6, 1], [8, 3]].map(([race, place]) => r10.get(Number(finisher(result, race, place)))),
    ["R7", null, null, "R8"]
  );
  assert.ok([...fromOf("R11").values()].every((from) => from === null), "seats not known yet, and a race not run, name no race");
  assert.ok(view.races.find((r) => r.code === "R9").seats.every((s) => !("from" in s)), "a race that has run shows where places go instead");
});

test("the bracket overlay's final: Chase the Ace counts wins, and a grand final resets only when needed", () => {
  const multigp = bracketEvent("multigp16");
  const played = playOut(multigp).result;
  const aces = bracketBoard(multigp, played).final;
  assert.deepStrictEqual([aces.kind, aces.state, aces.winsNeeded], ["wins", "done", 2]);
  assert.strictEqual(aces.seats[0].wins, 2);
  assert.strictEqual(aces.winner, aces.seats[0].pilotId);
  assert.strictEqual(aces.round, played.ev.info["bracket.final"].runs.length, "the last round, once decided");
  assert.deepStrictEqual(new Set(aces.seats.map((s) => s.cameFrom)), new Set(["winners", "losers"]));

  const headsUp = bracketEvent("headsUp8", { reset: true });
  const seen = new Set();
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].forEach((seed) => {
    const before = bracketBoard(headsUp, playOut(headsUp, seed, 13).result);
    assert.deepStrictEqual([before.final.kind, before.final.state, before.next.code], ["reset", "next", "GF"]);
    const { result } = playOut(headsUp, seed, 14);
    const after = bracketBoard(headsUp, result).final;
    const losersWon = after.seats[0].cameFrom === "losers";
    assert.strictEqual(after.resetNeeded, losersWon, `seed ${seed}`);
    assert.strictEqual(after.state, losersWon ? "next" : "done");
    assert.strictEqual(after.winner, losersWon ? null : after.seats[0].pilotId);
    seen.add(losersWon);
  });
  assert.strictEqual(seen.size, 2, "some grand finals need the reset and some don't");
});

test("what a bracket race decides, for the next-up board: each place's way on, and how a final is won", () => {
  const fai = bracketEvent("fai16");
  const race = (n) => `bracket.R${n}`;
  const ways = (id) => stakesOf(fai, id).places.map((p) => [p.places, p.outcome, p.to && p.to.code]);
  // FAI race 1: the top two go on together, but 3rd and 4th drop to different losers' races.
  assert.deepStrictEqual(ways(race(1)), [[[1, 2], "through", "R7"], [[3], "drop", "R6"], [[4], "drop", "R5"]]);
  // A losers' race: 3rd and 4th are out, with nowhere to go.
  assert.deepStrictEqual(ways(race(5)), [[[1], "through", "R9"], [[2], "through", "R10"], [[3, 4], "out", null]]);
  // Into the final, which is named by its own side.
  assert.deepStrictEqual(stakesOf(fai, race(12)).places[0].to, { code: "F", title: "Final", side: "final" });

  const final = (graph, id) => stakesOf(graph, id).final;
  assert.deepStrictEqual(final(fai, "bracket.final"), { kind: "single", winsNeeded: null, resetIfWonBy: null });
  assert.deepStrictEqual(final(bracketEvent("multigp16"), "bracket.final"), { kind: "wins", winsNeeded: 2, resetIfWonBy: null });
  // A heads-up grand final with a reset names the race whose winner forces it; the reset is one race.
  const headsUp = bracketEvent("headsUp8", { reset: true });
  assert.deepStrictEqual(final(headsUp, "bracket.GF"), { kind: "reset", winsNeeded: null, resetIfWonBy: "R13" });
  assert.strictEqual(final(headsUp, "bracket.GF2").kind, "single");

  // Nothing at stake outside a bracket.
  assert.strictEqual(stakesOf(fai, "standings"), null);
});

// A single elimination of `bracket`, with FAI's small final unless `smallFinal` is false.
const single = (bracket, smallFinal = true) => bracketEvent(bracket, { doubleElimination: false, smallFinal });
// A race's seats as the chart writes them: "2@R1" is 2nd in race 1, by the race's local id.
const chartSeats = (graph, local) => graph.nodes[`bracket.${local}`].ins.lu0.map((r) => `${r.out.slice(1)}@${r.node.slice("bracket.".length)}`);

test("FAI 16 single elimination is Annexes C.2 and C.4: the semi-finals, the finals and the classification", () => {
  const graph = single("fai16");
  const { nodes } = graph;
  assert.deepStrictEqual(
    nodes["bracket.seeding"].lineups.map((lu) => lu.seeds),
    [[16, 1, 8, 9], [13, 4, 5, 12], [14, 3, 6, 10], [15, 2, 7, 11]],
    "the same first round as with the double elimination sequence"
  );
  assert.deepStrictEqual([nodes["bracket.R5"].title, nodes["bracket.R5"].code, nodes["bracket.R5"].stage], ["Semi 1", "S1", "Semi-final"]);
  assert.deepStrictEqual(chartSeats(graph, "R5"), ["2@R1", "1@R1", "1@R2", "2@R2"]);
  assert.deepStrictEqual(chartSeats(graph, "R6"), ["2@R3", "1@R3", "1@R4", "2@R4"]);
  assert.deepStrictEqual(chartSeats(graph, "SF"), ["4@R5", "3@R5", "3@R6", "4@R6"]);
  assert.deepStrictEqual(chartSeats(graph, "final"), ["2@R5", "1@R5", "1@R6", "2@R6"]);
  assert.strictEqual(nodes["bracket.R1"].stage, "Round 1");
  assert.deepStrictEqual(nodes["bracket.R1"].outs.map((o) => o.role), ["through", "through", "out", "out"], "no losers' side to drop to");
  assert.deepStrictEqual(nodes["bracket.R5"].outs.map((o) => o.role), ["through", "through", "drop", "drop"], "down to the small final");
  assert.deepStrictEqual(nodes["bracket.places"].tiers.map((r) => r.label), ["Final", "Small final", "3rd and 4th in races 1 to 4"]);
  assert.deepStrictEqual(graph.frames[0].running.sequence.slice(-3), ["bracket.R6", "bracket.SF", "bracket.final"], "the small final before the final");

  // Without a small final the semi-finals' 3rds and 4ths are out, and share places 5-8.
  const bare = single("fai16", false);
  assert.ok(!bare.nodes["bracket.SF"]);
  assert.deepStrictEqual(bare.nodes["bracket.R5"].outs.map((o) => o.role), ["through", "through", "out", "out"]);
  assert.deepStrictEqual(bare.nodes["bracket.places"].tiers.map((r) => r.label), ["Final", "3rd and 4th in Semi 1 and Semi 2", "3rd and 4th in races 1 to 4"]);
});

test("FAI 32 and 64 single elimination are Annexes B.2 and A.2, each race the top two of a pair", () => {
  const fai32 = single("fai32");
  assert.deepStrictEqual(chartSeats(fai32, "R9"), ["2@R1", "1@R1", "1@R2", "2@R2"]);
  assert.deepStrictEqual(chartSeats(fai32, "R13"), ["2@R9", "1@R9", "1@R10", "2@R10"], "semi 1");
  assert.deepStrictEqual(chartSeats(fai32, "R14"), ["2@R11", "1@R11", "1@R12", "2@R12"], "semi 2");
  assert.deepStrictEqual(fai32.nodes["bracket.places"].tiers.map((r) => r.label), ["Final", "Small final", "3rd and 4th in races 9 to 12", "3rd and 4th in races 1 to 8"]);

  const fai64 = single("fai64");
  assert.deepStrictEqual(fai64.nodes["bracket.seeding"].lineups[15].seeds, [63, 2, 31, 47]);
  assert.deepStrictEqual(chartSeats(fai64, "R24"), ["2@R15", "1@R15", "1@R16", "2@R16"]);
  assert.deepStrictEqual(chartSeats(fai64, "R28"), ["2@R23", "1@R23", "1@R24", "2@R24"]);
  assert.deepStrictEqual([fai64.nodes["bracket.R29"].title, fai64.nodes["bracket.R30"].title], ["Semi 1", "Semi 2"]);
  assert.deepStrictEqual(chartSeats(fai64, "final"), ["2@R29", "1@R29", "1@R30", "2@R30"]);
  assert.deepStrictEqual(
    fai64.nodes["bracket.places"].tiers.map((r) => r.label),
    ["Final", "Small final", "3rd and 4th in races 25 to 28", "3rd and 4th in races 17 to 24", "3rd and 4th in races 1 to 16"]
  );
});

test("a small final's result is places 5-8, below the final's and above the rest", () => {
  const { result } = playOut(single("fai16"));
  const placed = result.ev.out({ node: "standings", out: "out" }).items;
  const small = result.ev.info["bracket.SF"].ranking.map((r) => r.p);
  assert.deepStrictEqual(placed.slice(4, 8).map((i) => [i.p, i.place]), small.map((p, i) => [p, i + 5]));
  assert.deepStrictEqual(placed.slice(0, 4).map((i) => i.p), result.ev.info["bracket.final"].ranking.map((r) => r.p));
});

test("a heads-up single elimination: a final, not a grand final, and a race for 3rd", () => {
  const graph = single("headsUp8");
  const { nodes } = graph;
  assert.deepStrictEqual(nodes["bracket.seeding"].lineups.map((lu) => lu.seeds), [[1, 8], [4, 5], [2, 7], [3, 6]]);
  assert.deepStrictEqual([nodes["bracket.final"].title, nodes["bracket.final"].code], ["Final", "F"]);
  assert.ok(!nodes["bracket.GF"]);
  assert.deepStrictEqual(chartSeats(graph, "SF"), ["2@R5", "2@R6"]);
  assert.deepStrictEqual(nodes["bracket.places"].tiers.map((r) => r.label), ["Final", "Small final", "Out in round 1"]);
  assert.deepStrictEqual(stakesOf(graph, "bracket.SF").smallFinal, { from: 3, to: 4 });
});

test("single elimination is only where the rule book has it, has no grand-final reset, and swaps its small final with the setting", () => {
  const errors = (graph) => validateGraph(graph, { sessionIds: [1] });
  assert.ok(errors(bracketEvent("fai16", { smallFinal: true })).some((e) => /a small final is for single elimination/.test(e)));
  assert.ok(errors(bracketEvent("headsUp8", { doubleElimination: false, reset: true })).some((e) => /grand-final reset is for a heads-up double elimination/.test(e)));
  const multigp = bracketEvent("multigp16");
  multigp.nodes.bracket.doubleElimination = false;
  assert.ok(errors(multigp).some((e) => /this bracket \(MultiGP, 16 pilots\) has only double elimination/.test(e)));

  // Turning it off brings the small final and drops a reset; on takes the small final away.
  const off = applyEdit(bracketEvent("headsUp8", { reset: true }), { op: "updateNode", node: "bracket", set: { doubleElimination: false } });
  assert.deepStrictEqual([off.graph.nodes.bracket.smallFinal, off.graph.nodes.bracket.reset], [true, false]);
  assert.strictEqual(off.note, "Changed Bracket: double elimination");
  const on = applyEdit(off.graph, { op: "updateNode", node: "bracket", set: { doubleElimination: true } }).graph;
  assert.strictEqual(on.nodes.bracket.smallFinal, false);
  assert.ok(!on.nodes["bracket.SF"]);
  // A bracket whose rule book has only double elimination brings it; FAI to FAI stays single.
  const toMultigp = applyEdit(single("fai16"), { op: "updateNode", node: "bracket", set: { bracket: "multigp16" } }).graph;
  assert.deepStrictEqual([toMultigp.nodes.bracket.doubleElimination, toMultigp.nodes.bracket.smallFinal], [true, false]);
  assert.deepStrictEqual(errors(toMultigp), []);
  assert.strictEqual(applyEdit(single("fai16"), { op: "updateNode", node: "bracket", set: { bracket: "fai32" } }).graph.nodes.bracket.doubleElimination, false);
});

test("the bracket overlay's view of a single elimination: one side, the semi-finals' 3rds and 4ths down to the small final", () => {
  const graph = single("fai16");
  const { result } = playOut(graph, 3, 6);
  const view = bracketBoard(graph, result);
  const race = (code) => view.races.find((r) => r.code === code);
  assert.deepStrictEqual([view.bracket, view.elimination], ["FAI, 16 pilots, single elimination", "single"]);
  assert.deepStrictEqual(view.races.map((r) => r.code), ["R1", "R2", "R3", "R4", "S1", "S2"], "the finals are drawn on their own");
  assert.ok(view.races.every((r) => r.side === "winners"));
  assert.deepStrictEqual(race("R1").seats.map((s) => s.outcome), ["through", "through", "out", "out"]);
  assert.deepStrictEqual(race("S1").seats.map((s) => s.outcome), ["through", "through", "drop", "drop"]);
  assert.deepStrictEqual([race("S1").column, race("S1").stage, race("S1").feeds.sort()], [2, "Semi-final", ["bracket.R1", "bracket.R2"]]);
  assert.deepStrictEqual(view.final.feeds.sort(), ["bracket.R5", "bracket.R6"]);
  const sf = view.smallFinal;
  assert.deepStrictEqual([sf.code, sf.title, sf.kind, sf.state, sf.feeds], ["SF", "Small final", "single", "next", []]);
  const dropped = [3, 4].flatMap((place) => [5, 6].map((r) => Number(finisher(result, r, place))));
  assert.deepStrictEqual(new Set(sf.seats.map((s) => s.pilotId)), new Set(dropped));
  assert.deepStrictEqual(view.next, { race: "bracket.SF", code: "SF", title: "Small final" });
  assert.strictEqual(view.focus.race, "bracket.SF");

  // What the next-up board says each race decides.
  const ways = (id) => stakesOf(graph, id).places.map((p) => [p.places, p.outcome, p.to && p.to.code]);
  assert.deepStrictEqual(ways("bracket.R1"), [[[1, 2], "through", "S1"], [[3, 4], "out", null]]);
  assert.deepStrictEqual(ways("bracket.R5"), [[[1, 2], "through", "F"], [[3, 4], "drop", "SF"]]);
  assert.deepStrictEqual(stakesOf(graph, "bracket.SF"), { places: null, final: null, smallFinal: { from: 5, to: 8 }, result: null });
  const bare = single("fai16", false);
  assert.strictEqual(bracketBoard(bare, evaluateFormat(bare, {})).smallFinal, null);
});

// "Third and fourth finish 13th to 16th": read from the rule book's classification table, below
// the places the final (and small final) decide.
test("a place that is out says where it finishes in the event", () => {
  const outs = (graph, id) => stakesOf(graph, id).places.filter((p) => p.outcome === "out").map((p) => [p.places, p.finishes]);
  const fai = bracketEvent("fai16");
  assert.deepStrictEqual(outs(fai, "bracket.R5"), [[[3, 4], { from: 13, to: 16 }]], "the first losers' round shares the last tier");
  // The losers' final's 3rd and 4th are tiers of their own; they stay one entry, spanning both.
  assert.deepStrictEqual(outs(fai, "bracket.R13"), [[[3, 4], { from: 5, to: 6 }]]);
  // MultiGP ranks 3rds above 4ths: race 5's are 13th-14th and 15th-16th.
  assert.deepStrictEqual(outs(bracketEvent("multigp16"), "bracket.R5"), [[[3, 4], { from: 13, to: 16 }]]);
  assert.ok(stakesOf(fai, "bracket.R1").places.every((p) => p.finishes === null), "nobody is out of race 1");

  const bare = single("fai16", false);
  assert.deepStrictEqual(outs(bare, "bracket.R5"), [[[3, 4], { from: 5, to: 8 }]], "no small final: the semi-finals' others");
  assert.deepStrictEqual(outs(bare, "bracket.R1"), [[[3, 4], { from: 9, to: 16 }]]);

  // A race that has run says the same on its seats, each seat its own row.
  const graph = single("fai16");
  const view = bracketBoard(graph, playOut(graph, 3, 6).result);
  const r1 = view.races.find((r) => r.code === "R1");
  assert.deepStrictEqual(r1.seats.map((s) => s.finishes), [null, null, { from: 9, to: 16 }, { from: 9, to: 16 }]);
  const multigp = bracketEvent("multigp16");
  const r5 = bracketBoard(multigp, playOut(multigp).result).races.find((r) => r.code === "R5");
  assert.deepStrictEqual(r5.seats.map((s) => s.finishes), [null, null, { from: 13, to: 14 }, { from: 15, to: 16 }]);
});
