const test = require("node:test");
const assert = require("node:assert");

const { runningOrder, rankRuns, deal, bracketOrder, slotForRace } = require("../services/formatEngine");
const { championship: buildChampionship, DRAWN_ENTRANTS: ENTRANTS, DRAWN_HEATS: HAND, dryRun, enteredOf, evaluateFormat } = require("./formatFixture");
const { mulberry32 } = require("../services/formatEngine/deal");
const { validateGraph } = require("../services/formatEngine/validate");
const { newRaceRules } = require("../services/formatEngine/raceRules");

// The engine is pure: these tests hand it a graph and a race record and read what comes out.
// Graphs and race records carry integer pilot ids, as the database does; the engine's own
// output keys pilots by string.

const ids = (items) => items.map((i) => i.p);
const range = (from, to) => [...Array(to - from + 1).keys()].map((i) => String(from + i));

// A qualifying run where lower ids are faster, so qualifying ranks pilots in id order.
function qualifyingRun(pilotIds, seq, overrides = {}) {
  const entries = pilotIds
    .map((id) => ({ pilotId: id, laps: 3, bestConsecMs: overrides[id] ?? 100000 + id * 100, bestLapMs: 33000 + id * 30 }))
    .sort((a, b) => a.bestConsecMs - b.bestConsecMs)
    .map((e, i) => ({ ...e, position: i + 1, totalTimeMs: e.bestConsecMs }));
  return { seq, entries };
}

// A race-result run from a finishing order; everyone finishes 3 laps, a second apart.
function raceRun(order, seq, extra = {}) {
  return {
    seq,
    entries: order.map((id, i) => ({ pilotId: id, position: i + 1, laps: 3, totalTimeMs: 150000 + i * 1000, ...(extra[id] || {}) })),
  };
}

function championship(overrides = {}) {
  return buildChampionship({ entrants: ENTRANTS, qualifyingSessionId: 1, finalsSessionId: 2, hand: HAND, ...overrides });
}

function roundOne(overrides = {}) {
  const runs = {};
  Object.values(HAND).forEach((pilots, li) => {
    runs[`qualifying:1:${li}`] = qualifyingRun(pilots, li + 1, overrides);
  });
  return runs;
}

test("deal: in order, snake, bracket seeding and a repeatable random draw", () => {
  assert.deepStrictEqual(deal("inorder", 23, [6, 6, 6, 6], null).outs.map((o) => o.length), [6, 6, 6, 5]);
  assert.deepStrictEqual(deal("snake", 8, [4, 4], null).outs, [[0, 3, 4, 7], [1, 2, 5, 6]]);
  assert.deepStrictEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
  assert.deepStrictEqual(deal("bracket", 8, [2, 2, 2, 2], null).outs, [[0, 7], [3, 4], [1, 6], [2, 5]]);
  assert.deepStrictEqual(deal("bracket", 16, [4, 4, 4, 4], null).outs[0], [0, 7, 8, 15]);
  const a = deal("random", 10, [5, 5], mulberry32(7)).outs;
  const b = deal("random", 10, [5, 5], mulberry32(7)).outs;
  assert.deepStrictEqual(a, b);
  assert.notDeepStrictEqual(a, deal("inorder", 10, [5, 5], null).outs);
  assert.deepStrictEqual(deal("inorder", 25, [6, 6, 6, 6], null).rest, [24]);
  // Spare seats are spread, not left as an empty last heat (6, 6, 6, 5, 0 filled in turn).
  assert.deepStrictEqual(deal("random", 23, [6, 6, 6, 6, 6], mulberry32(7)).outs.map((o) => o.length), [5, 5, 5, 4, 4]);
  // However lopsided the free seats left by pins, everyone who fits is placed.
  assert.deepStrictEqual(deal("snake", 10, [6, 1, 1, 1, 1], null).outs.map((o) => o.length), [6, 1, 1, 1, 1]);
  assert.deepStrictEqual(deal("random", 6, [6, 0, 0, 0, 0], mulberry32(7)).rest, []);
});

// The British Championships hand draw (5, 5, 5, 4, 4) made random, as a template makes it: no
// heat is left empty to hold up the running order.
test("a random qualifying draw spreads its spare seats across the heats", () => {
  const { ev, checks } = evaluateFormat(championship({ hand: null }), {});
  assert.deepStrictEqual(ev.info.qualifying.lus.map((l) => l.seats.length), [5, 5, 5, 4, 4]);
  assert.ok(!checks.some((c) => c.code === "empty"), JSON.stringify(checks));
});

test("rankRuns: points ties go to laps capped at the race distance, then total time", () => {
  const rules = { rankingMode: "race_result", raceDistance: 3, combine: "points", points: [10, 7, 5, 3] };
  const runs = [
    // b flies a fourth lap after the tone: capped, it earns nothing in the tie break.
    raceRun(["a", "b", "c", "d"], 1, { b: { laps: 4, totalTimeMs: 152000 } }),
    raceRun(["b", "a", "d", "c"], 2),
  ];
  const ranking = rankRuns(rules, ["a", "b", "c", "d"], runs);
  assert.deepStrictEqual(ranking.map((r) => [r.p, r.pts, r.laps]), [["a", 17, 6], ["b", 17, 6], ["c", 8, 6], ["d", 8, 6]]);
  assert.ok(ranking[0].time < ranking[1].time);
});

test("rankRuns: best result ranks achievers first, then laps, and lists unflown pilots last", () => {
  const rules = { rankingMode: "consecutive", combine: "best" };
  const runs = [
    { seq: 1, entries: [
      { pilotId: "a", position: 1, laps: 5, bestConsecMs: 101000, bestLapMs: 33000 },
      { pilotId: "b", position: 2, laps: 2, bestConsecMs: null, bestLapMs: 34000 },
    ] },
    { seq: 2, entries: [
      { pilotId: "c", position: 1, laps: 4, bestConsecMs: 99000, bestLapMs: 32000 },
      { pilotId: "a", position: 2, laps: 4, bestConsecMs: 102000, bestLapMs: 33500 },
    ] },
  ];
  const ranking = rankRuns(rules, ["a", "b", "c", "d"], runs);
  assert.deepStrictEqual(ranking.map((r) => r.p), ["c", "a", "b", "d"]);
  assert.strictEqual(ranking[1].best, 101000);
  assert.strictEqual(ranking[3].runs, 0);
});

// The first heat of an event, everyone on lap two: nobody has a window yet, so the whole field
// is short of it and tied on laps. This once fell through to pilot id and put the slowest
// pilot second on the board.
test("rankRuns: pilots short of a window rank by laps, then by the pace they have shown", () => {
  const rules = { rankingMode: "consecutive", combine: "best" };
  const flew = (pilotId, laps, bestLapMs) => ({ pilotId, position: null, laps, bestConsecMs: null, bestLapMs });
  const runs = [{ seq: 1, entries: [flew("zippy", 1, 35664), flew("moxie", 1, 23384), flew("steady", 3, 34000), flew("spirals", 1, 28027)] }];
  assert.deepStrictEqual(rankRuns(rules, [], runs).map((r) => r.p), ["steady", "moxie", "spirals", "zippy"]);
});

test("line-ups are provisional while qualifying runs and final once it stops", () => {
  const graph = championship();
  const runs = roundOne();
  let { ev } = evaluateFormat(graph, { runs });
  const a = ev.info["final-A"].lus[0];
  assert.deepStrictEqual(ids(a.seats), range(1, 6));
  assert.ok(a.prov && !a.runnable);
  assert.deepStrictEqual(ev.info["final-D"].lus[0].seats.length, 5);

  ({ ev } = evaluateFormat(graph, { runs, stops: { qualifying: { round: 1, mode: "round" } } }));
  assert.ok(ev.info["final-A"].lus[0].runnable);
  assert.strictEqual(ev.info.qualifying.status, "final");
});

test("a locked line-up flags a later change instead of taking it, until it is acknowledged", () => {
  const graph = championship();
  const stops = { qualifying: { round: 1, mode: "round" } };
  const locks = { "final-A": { 0: [1, 2, 3, 4, 5, 6] } };
  // A ruling after the lock: pilot 7 now out-qualifies pilot 6.
  const runs = roundOne({ 7: 100050 });
  let { ev } = evaluateFormat(graph, { runs, stops, locks });
  const lineup = ev.info["final-A"].lus[0];
  assert.deepStrictEqual(ids(lineup.seats), range(1, 6));
  assert.deepStrictEqual(lineup.conflict.added, ["7"]);
  assert.deepStrictEqual(lineup.conflict.removed, ["6"]);

  ({ ev } = evaluateFormat(graph, { runs, stops, locks, acks: { "final-A:0": lineup.conflict.sig } }));
  assert.strictEqual(ev.info["final-A"].lus[0].conflict, null);
});

test("hand edits stick: a pinned pilot stays put and the rule refills the other seats", () => {
  const graph = championship();
  graph.nodes["finals-seeding"].pins = { 8: "A" };
  const state = { runs: roundOne() };
  let { ev } = evaluateFormat(graph, state);
  assert.deepStrictEqual(ids(ev.info["final-A"].lus[0].seats), ["1", "2", "3", "4", "5", "8"]);
  assert.deepStrictEqual(ids(ev.info["final-B"].lus[0].seats), ["6", "7", "9", "10", "11", "12"]);
  assert.ok(ev.info["final-A"].lus[0].seats.find((s) => s.p === "8").hand);

  graph.nodes["finals-seeding"].withdrawn = [2];
  let checks;
  ({ ev, checks } = evaluateFormat(graph, state));
  assert.deepStrictEqual(ids(ev.info["final-A"].lus[0].seats), ["1", "3", "4", "5", "6", "8"]);
  const result = ev.info["event-result"].tiers;
  assert.deepStrictEqual(ids(result[result.length - 1].items), ["2"]);
  assert.strictEqual(checks.find((c) => c.code === "conservation").level, "ok");
});

test("finals score on points and stack into the event result", () => {
  const graph = championship();
  const runs = roundOne();
  const stops = { qualifying: { round: 1, mode: "round" } };
  runs["final-A:1:0"] = raceRun([1, 2, 3, 4, 5, 6], 10);
  runs["final-A:2:0"] = raceRun([2, 1, 3, 4, 5, 6], 11);
  runs["final-A:3:0"] = raceRun([2, 3, 1, 4, 5, 6], 12);
  const { ev } = evaluateFormat(graph, { runs, stops });
  assert.strictEqual(ev.info["final-A"].status, "final");
  assert.deepStrictEqual(ev.info["final-A"].ranking.slice(0, 3).map((r) => [r.p, r.pts]), [["2", 27], ["1", 22], ["3", 17]]);
  const board = ev.info["event-result-board"].input;
  assert.strictEqual(board.items.length, 23);
  assert.deepStrictEqual(board.items.slice(0, 2).map((i) => [i.p, i.place]), [["2", 1], ["1", 2]]);
  assert.strictEqual(board.items[6].tier, "B Final");
  assert.strictEqual(board.status, "prov");
});

test("running order: open rounds appear one at a time and finals interleave smallest first", () => {
  const graph = championship();
  let result = evaluateFormat(graph, { runs: {} });
  const codes = result.order.slots.map((s) => s.code);
  assert.deepStrictEqual(codes.slice(0, 5), ["H1", "H2", "H3", "H4", "H5"]);
  assert.deepStrictEqual(codes.slice(5, 9), ["D1", "C1", "B1", "A1"]);
  assert.strictEqual(result.order.next.id, "qualifying:1:0");

  const runs = {};
  [0, 1, 2, 3].forEach((li) => {
    runs[`qualifying:1:${li}`] = qualifyingRun(Object.values(HAND)[li], li + 1);
  });
  result = evaluateFormat(graph, { runs });
  assert.strictEqual(result.order.slots.filter((s) => s.frame === "qualifying").length, 10);
  assert.strictEqual(result.order.next.id, "qualifying:1:4");
});

test("running order: a heat the order moves past is skipped until pinned", () => {
  const graph = championship();
  const runs = {
    "qualifying:1:0": qualifyingRun(HAND.H1, 1),
    "qualifying:1:2": qualifyingRun(HAND.H3, 2),
  };
  let { order } = evaluateFormat(graph, { runs });
  assert.strictEqual(order.slots.find((s) => s.id === "qualifying:1:1").state, "skipped");
  assert.strictEqual(order.next.id, "qualifying:1:3");

  ({ order } = evaluateFormat(graph, { runs, pinned: "qualifying:1:1" }));
  assert.strictEqual(order.next.id, "qualifying:1:1");
});

test("running order: an open session ends with a repeat item until it is stopped", () => {
  const graph = championship();
  const { order } = evaluateFormat(graph, { runs: roundOne() });
  const qualifying = order.slots.filter((sl) => sl.frame === "qualifying");
  assert.deepStrictEqual(order.repeats, [
    { after: qualifying[qualifying.length - 1].id, frame: "qualifying", group: null, repeats: "open", text: "Round repeats until the session is stopped" },
  ]);
  assert.deepStrictEqual(evaluateFormat(graph, { runs: roundOne(), stops: { qualifying: { round: 1, mode: "round" } } }).order.repeats, [], "stopped");
});

test("running order: stopping now leaves the round's other heats unused and moves to the finals", () => {
  const graph = championship();
  const runs = roundOne();
  runs["qualifying:2:0"] = qualifyingRun(HAND.H1, 6);
  const { order } = evaluateFormat(graph, { runs, stops: { qualifying: { round: 2, mode: "now" } } });
  assert.deepStrictEqual(order.slots.filter((s) => s.state === "unused").map((s) => s.code), ["H2", "H3", "H4", "H5"]);
  assert.strictEqual(order.next.id, "final-D:1:0");
});

test("slotForRace: a race fills the race still to run that its pilots are, anywhere in the event, else the next one", () => {
  const pick = (choice) => [choice.slot.id, choice.matched];
  const graph = championship();
  const fit = (order, ev, pilotIds, race = {}) => slotForRace(order, ev, pilotIds, { frameId: "qualifying", ...race });
  let { ev, order } = evaluateFormat(graph, { runs: {} });
  assert.deepStrictEqual(pick(fit(order, ev, HAND.H1)), ["qualifying:1:0", true]);
  assert.deepStrictEqual(pick(fit(order, ev, HAND.H3)), ["qualifying:1:2", true], "run out of turn");
  assert.deepStrictEqual(pick(fit(order, ev, [1, 2, 6, 7, 8])), ["qualifying:1:0", false]);
  assert.strictEqual(fit(order, ev, [1, 2, 6, 7, 8], { frameId: "finals" }), null, "the next race is in another session");
  assert.strictEqual(fit(order, ev, [1, 2, 3, 4, 5, 6], { frameId: "finals" }), null, "the finals' pilots aren't known yet");

  // H1 was skipped when H3 ran, and only a pin brings it back: its pilots don't rewind the order.
  ({ ev, order } = evaluateFormat(graph, { runs: { "qualifying:1:2": qualifyingRun(HAND.H3, 1) } }));
  assert.deepStrictEqual(pick(fit(order, ev, HAND.H1)), ["qualifying:1:3", false]);

  // Before any race only round 1 is listed; the order reaching a race's round lists round 2 too,
  // and the race's round picks between H1's two races.
  ({ ev, order } = evaluateFormat(graph, { runs: {} }));
  assert.ok(!order.slots.some((sl) => sl.id === "qualifying:2:0"));
  const reaching = runningOrder(graph, ev, { runs: {} }, { reach: () => 2 });
  assert.deepStrictEqual(pick(fit(reaching, ev, HAND.H1, { roundNumber: 2 })), ["qualifying:2:0", true]);
  assert.deepStrictEqual(pick(fit(reaching, ev, HAND.H1, { roundNumber: 1 })), ["qualifying:1:0", true]);
  assert.deepStrictEqual(pick(fit(reaching, ev, HAND.H1)), ["qualifying:1:0", true], "no round: the first in the running order");
});

test("a slot is named on its own, in full for commentary, and as a graphic shows it beside its round", () => {
  const { order } = evaluateFormat(championship(), {});
  const named = (id) => {
    const slot = order.slots.find((sl) => sl.id === id);
    return [slot.name, slot.fullName, slot.nameInRound];
  };
  assert.deepStrictEqual(named("qualifying:1:2"), ["R1 H3", "Round 1, Heat 3 of 5", "Heat 3"]);
  assert.deepStrictEqual(named("final-A:2:0"), ["A2", "A Final, race 2", "A Final"], "a group run more than once says its race");
});

test("checks: a race flown by other pilots than its line-up, and one that fills no slot, are flagged", () => {
  const graph = championship();
  const runs = { "qualifying:1:0": qualifyingRun([1, 2, 3, 4, 6], 1) };
  const unslotted = [{ heatId: 9, name: "Heat 3", session: "Qualifying" }];
  const { checks } = evaluateFormat(graph, { runs, unslotted });
  const swap = checks.find((c) => c.code === "different-pilots");
  assert.strictEqual(swap.slot, "qualifying:1:0");
  assert.strictEqual(swap.text, "H1 in round 1: 1 pilot who wasn't in its line-up flew, and 1 in it didn't fly.");
  const loose = checks.find((c) => c.code === "unassigned");
  assert.strictEqual(loose.heatId, 9);
  assert.match(loose.text, /^Heat 3 in Qualifying counts nowhere/);
});

test("checks: the races that fill no slot are one check, linking to the oldest, as Race control places them", () => {
  const unslotted = [
    { heatId: 9, name: "Heat 3", session: "Qualifying" },
    { heatId: 12, name: "Heat 4", session: "Qualifying" },
  ];
  const loose = evaluateFormat(championship(), { runs: {}, unslotted }).checks.filter((c) => c.code === "unassigned");
  assert.strictEqual(loose.length, 1);
  assert.strictEqual(loose[0].heatId, 9);
  assert.match(loose[0].text, /^2 races/);
});

test("checks: a slot's races, and a dismissal that holds only while they stay as they were", () => {
  const graph = championship();
  const race = (heatId, finish, more = {}) => ({ heatId, typedIn: false, counts: false, countsByHand: false, finish, ...more });
  const found = (slotRaces, dismissals = {}) =>
    evaluateFormat(graph, { runs: {}, slotRaces, dismissals })
      .checks.filter((c) => c.subject)
      .map((c) => c.code);
  const slot = (races) => ({ "qualifying:1:0": races });

  assert.deepStrictEqual(found(slot([race(1, [1, 2]), race(2, [2, 1], { counts: true })])), ["rerun"], "an attempt and its re-run may differ");
  assert.deepStrictEqual(found(slot([race(1, [1, 2]), race(3, [2, 1], { typedIn: true, counts: true })])), ["typed-and-timed-differ"]);
  assert.deepStrictEqual(found(slot([race(1, [2, 1]), race(3, [2, 1], { typedIn: true, counts: true })])), [], "typed in as the timed race finished");

  const picked = slot([race(1, [1, 2], { counts: true, countsByHand: true }), race(2, [1, 2], { typedIn: true })]);
  assert.deepStrictEqual(found(picked), ["newer-race"]);
  assert.deepStrictEqual(found(picked, { "newer-race|qualifying:1:0": "1,2>1" }), [], "dismissed with the slot as it is");
  const another = slot([race(1, [1, 2], { counts: true, countsByHand: true }), race(2, [1, 2], { typedIn: true }), race(4, [1, 2], { typedIn: true })]);
  assert.deepStrictEqual(found(another, { "newer-race|qualifying:1:0": "1,2>1" }), ["newer-race"], "another race brings it back");
});

test("checks: a slot flown again, and a race numbered like one in another slot", () => {
  const graph = championship();
  const race = (heatId, numbers = {}) => ({ heatId, typedIn: false, counts: false, countsByHand: false, finish: [], label: null, ...numbers });
  const checksOf = (slotRaces, dismissals = {}) => evaluateFormat(graph, { runs: {}, slotRaces, dismissals }).checks.filter((c) => c.subject);

  const flownAgain = { "qualifying:1:0": [race(1), race(2)] };
  const rerun = checksOf(flownAgain);
  assert.deepStrictEqual(rerun.map((c) => [c.code, c.subject, c.text]), [["rerun", "qualifying:1:0", "R1 H1 was flown again: check it was a re-run and not the next race."]]);
  assert.deepStrictEqual(checksOf(flownAgain, { "rerun|qualifying:1:0": "1,2>" }), [], "dismissed with the slot as it is");
  assert.deepStrictEqual(checksOf({ "qualifying:1:0": [race(1), race(2, { typedIn: true })] }), [], "a typed-in race beside a timed one is no re-run");

  // Heat 3/6 flown again after R1 H4, taken by its pilots for the race next.
  const r1h3 = { sessionId: 1, roundNumber: 1, heatInRound: 3 };
  const later = { "qualifying:1:2": [race(1, r1h3)], "qualifying:1:3": [race(2, { sessionId: 1, roundNumber: 1, heatInRound: 4 })], "qualifying:1:4": [race(3, { ...r1h3, label: "Heat 3/6" })] };
  const [like] = checksOf(later);
  assert.deepStrictEqual(
    [like.code, like.subject, like.countAs, like.text],
    ["numbered-like", "qualifying:1:4", { slot: "qualifying:1:2", name: "R1 H3", heatId: 3 }, "Heat 3/6 is numbered like R1 H3, which has run. Count it as a re-run of R1 H3?"]
  );
  const numberedLike = (slotRaces) => checksOf(slotRaces).filter((c) => c.code === "numbered-like");
  assert.deepStrictEqual(numberedLike({ ...later, "qualifying:1:4": [race(3, { ...r1h3, sessionId: 2 })] }), [], "another session's numbers are its own");
  assert.deepStrictEqual(checksOf({ ...later, "qualifying:1:4": [race(3, { sessionId: 1 })] }), [], "a race without numbers is numbered like nothing");
});

test("checks: races the order moved past, each about the race that moved it, dismissed until more are skipped", () => {
  const graph = championship();
  const skips = (runs, dismissals = {}) =>
    evaluateFormat(graph, { runs, dismissals })
      .checks.filter((c) => c.code === "races-skipped")
      .map((c) => [c.subject, c.skipped, c.text]);
  // H3 run out of turn, then R2 H1 when R1 H4 was due.
  const runs = { "qualifying:1:2": qualifyingRun(HAND.H3, 1), "qualifying:2:0": qualifyingRun(HAND.H1, 2) };
  assert.deepStrictEqual(skips(runs), [
    ["qualifying:1:2", ["qualifying:1:0", "qualifying:1:1"], "R1 H3 ran when R1 H1 was due: 2 races are now skipped."],
    ["qualifying:2:0", ["qualifying:1:3", "qualifying:1:4"], "R2 H1 ran when R1 H4 was due: 2 races are now skipped."],
  ]);

  const dismissed = { "races-skipped|qualifying:1:2": "qualifying:1:0,qualifying:1:1" };
  assert.deepStrictEqual(skips(runs, dismissed).map(([subject]) => subject), ["qualifying:2:0"]);
  const typedIn = { ...runs, "qualifying:1:0": qualifyingRun(HAND.H1, null) };
  assert.deepStrictEqual(skips(typedIn, dismissed).map(([subject]) => subject), ["qualifying:2:0"], "a skipped race typed in keeps it away");
  assert.deepStrictEqual(
    skips(runs, { "races-skipped|qualifying:1:2": "qualifying:1:1" }).map(([subject]) => subject),
    ["qualifying:1:2", "qualifying:2:0"],
    "skipping more than when it was dismissed brings it back"
  );
});

test("checks: a clean championship passes; one final at a time warns about back-to-back races", () => {
  const graph = championship();
  let { checks } = evaluateFormat(graph, { runs: {} });
  assert.deepStrictEqual(checks.filter((c) => c.level === "bad" || c.level === "warn"), []);

  graph.frames[1].running.order = "linear";
  ({ checks } = evaluateFormat(graph, { runs: {} }));
  const pairs = checks.filter((c) => c.code === "back-to-back" && c.level === "warn");
  assert.strictEqual(pairs.length, 8);
  assert.match(pairs[0].text, /D Final runs twice in a row \(D1, then D2\)/);
});

test("checks: an unwired output, a fork, too many pilots and a loop are all caught", () => {
  let graph = championship();
  graph.nodes["event-result"].ins.t0 = [];
  let { checks } = evaluateFormat(graph, { runs: {} });
  assert.match(checks.find((c) => c.code === "conservation").text, /17 of 23/);
  assert.ok(checks.some((c) => c.code === "leak" && c.node === "final-A"));

  graph = championship();
  graph.nodes["final-B"].ins.lu0.push({ node: "finals-seeding", out: "A" });
  ({ checks } = evaluateFormat(graph, { runs: {} }));
  assert.ok(checks.some((c) => c.code === "fork" && c.level === "bad"));
  assert.ok(checks.some((c) => c.code === "overflow" && c.node === "final-B"));

  graph = championship();
  graph.nodes["finals-seeding"].ins.in = [{ node: "final-A", out: "rank" }];
  ({ checks } = evaluateFormat(graph, { runs: {} }));
  assert.ok(checks.some((c) => c.code === "loop" && c.level === "bad"));
});

test("validateGraph accepts the template and names what is wrong with a broken graph", () => {
  const graph = championship();
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1, 2] }), []);

  const broken = JSON.parse(JSON.stringify(graph));
  broken.nodes["final-A"].ins.lu0 = [{ node: "finals-seeding", out: "Z" }];
  broken.nodes["final-B"].repeats = "open";
  broken.nodes["bad:id"] = { id: "bad:id", type: "board", name: "x", ins: {} };
  broken.nodes["finals-seeding"].pins = { 8: "E" };
  broken.nodes["finals-seeding"].withdrawn = ["2"];
  broken.nodes.entrants.pilots = [1];
  broken.nodes.again = { id: "again", type: "entrants", ins: {} };
  const errors = validateGraph(broken, { sessionIds: [1] });
  const text = errors.join("\n");
  assert.match(text, /malformed hand edits/);
  assert.match(text, /malformed withdrawn list/);
  assert.match(text, /wired to "Z", which Finals seeding doesn't have/);
  assert.match(text, /mixes open rounds with a set number of repeats/);
  assert.match(text, /ids may only use letters/);
  assert.match(text, /names a session this event doesn't have/);
  assert.match(text, /names pilots, which belong to the event/);
  assert.match(text, /has one Entrants node/);
});

test("a group not scored on its race result may limit the laps flown, but not below the laps it counts", () => {
  const graph = championship();
  const [id] = Object.entries(graph.nodes).find(([, n]) => n.type === "rankingGroup" && n.rankingMode !== "race_result");
  const withDistance = (raceDistance, scoringLaps) => {
    const changed = JSON.parse(JSON.stringify(graph));
    Object.assign(changed.nodes[id], { raceDistance, scoringLaps });
    return validateGraph(changed, { sessionIds: [1, 2] });
  };
  assert.deepStrictEqual(withDistance(null, 3), [], "no limit: as many as the time allows");
  assert.deepStrictEqual(withDistance(5, 3), [], "fastest 3 from at most 5 flown");
  assert.match(withDistance(2, 3).join("\n"), /a race of 2 laps can't count 3/);
});

// Two races of four seeded in order (1-4, 5-8); the top two of each go on, and the 3rds and
// 4th go out at the same stage, into one Standings tier placed by `rule`.
function knockoutPlaces(rule, qualifying = [{ node: "entrants", out: "out" }]) {
  const race = (id, key) => ({
    id,
    type: "rankingGroup",
    ...newRaceRules(),
    title: id,
    rankingMode: "race_result",
    raceDistance: 3,
    repeats: 1,
    combine: "position",
    points: [],
    lineups: [{ label: id, seats: 4 }],
    outs: [{ key: "top", label: "Top 2", from: 0, to: 2 }, { key: "out", label: "Out", from: 2, to: null }],
    ins: { lu0: [{ node: "seed", out: key }] },
  });
  const graph = {
    entered: enteredOf([1, 2, 3, 4, 5, 6, 7, 8]),
    nodes: {
      entrants: { id: "entrants", type: "entrants" },
      seed: { id: "seed", type: "draw", seeding: "inorder", lineups: [{ key: "A", seats: 4 }, { key: "B", seats: 4 }], ins: { in: [{ node: "entrants", out: "out" }] } },
      r1: race("r1", "A"),
      r2: race("r2", "B"),
      places: {
        id: "places",
        type: "standings",
        rule,
        tiers: [{ label: "On", elim: false }, { label: "Out", elim: true }],
        ins: { t0: [{ node: "r1", out: "top" }, { node: "r2", out: "top" }], t1: [{ node: "r1", out: "out" }, { node: "r2", out: "out" }], ...(qualifying ? { qualifying } : {}) },
      },
    },
    results: ["places"],
  };
  // Race 1 finishes 4 3 2 1, race 2 finishes 5 6 7 8: 2 and 7 are 3rd, 1 and 8 are 4th.
  const runs = { "r1:1:0": raceRun([4, 3, 2, 1], 1), "r2:1:0": raceRun([5, 6, 7, 8], 2) };
  const items = evaluateFormat(graph, { runs }).ev.info.places.tiers[1].items;
  return items.map((i) => `${i.place}${i.tied ? "=" : ""}:${i.p}`);
}

test("knockout places: tied, by qualifying ranking, or by race position then qualifying ranking", () => {
  assert.deepStrictEqual(knockoutPlaces("tie"), ["5=:2", "5=:1", "5=:7", "5=:8"]);
  assert.deepStrictEqual(knockoutPlaces("seed"), ["5:1", "6:2", "7:7", "8:8"], "FAI: by the ranking after qualifying");
  assert.deepStrictEqual(knockoutPlaces("position"), ["5:2", "6:7", "7:1", "8:8"], "MultiGP: 3rds above 4ths, then seed");
  assert.deepStrictEqual(knockoutPlaces("position", null), ["5=:2", "5=:7", "7=:1", "7=:8"], "nothing to split equal positions, so they share");
});

// A final of four run until someone has won twice, in a session of its own.
function winsFinal(extra = {}) {
  return {
    entered: enteredOf([1, 2, 3, 4]),
    nodes: {
      entrants: { id: "entrants", type: "entrants" },
      seat: { id: "seat", type: "draw", seeding: "inorder", lineups: [{ key: "F", seats: 4 }], ins: { in: [{ node: "entrants", out: "out" }] } },
      final: {
        id: "final",
        type: "rankingGroup",
        ...newRaceRules(),
        title: "Final",
        code: "F",
        rankingMode: "race_result",
        raceDistance: 3,
        repeats: "untilWon",
        combine: "wins",
        wins: 2,
        points: [],
        lineups: [{ label: "Final", seats: 4 }],
        outs: [{ key: "rank", label: "Result", from: 0, to: null }],
        ins: { lu0: [{ node: "seat", out: "F" }] },
        ...extra,
      },
    },
    frames: [{ id: "finals", sessionId: 1, nodes: ["final"], running: { order: "linear", sequence: ["final"] } }],
  };
}

test("a final run until someone has won twice: the winner first, the rest on summed positions, then the last race", () => {
  const graph = winsFinal();
  let runs = { "final:1:0": raceRun([3, 1, 2, 4], 1), "final:2:0": raceRun([1, 3, 4, 2], 2) };
  let result = evaluateFormat(graph, { runs });
  assert.strictEqual(result.ev.info.final.status, "prov", "one win each so far");
  assert.deepStrictEqual(result.order.slots.map((s) => [s.code, s.state]), [["F1", "done"], ["F2", "done"], ["F3", "next"]]);

  runs = { ...runs, "final:3:0": raceRun([3, 2, 4, 1], 3) };
  result = evaluateFormat(graph, { runs });
  assert.strictEqual(result.ev.info.final.status, "final");
  // 3 has two wins. 1: 2+1+4 = 7, 2: 3+4+2 = 9, 4: 4+3+3 = 10.
  assert.deepStrictEqual(result.ev.info.final.ranking.map((r) => [r.p, r.wins, r.positionSum]), [["3", 2, 4], ["1", 1, 7], ["2", 0, 9], ["4", 0, 10]]);
  assert.deepStrictEqual(result.order.slots.map((s) => s.code), ["F1", "F2", "F3"], "decided, so no fourth race");

  // Level on summed positions: the latest race decides (motocross scoring).
  runs = { "final:1:0": raceRun([1, 2, 3, 4], 1), "final:2:0": raceRun([1, 3, 2, 4], 2) };
  assert.deepStrictEqual(evaluateFormat(graph, { runs }).ev.info.final.ranking.map((r) => r.p), ["1", "3", "2", "4"]);

  // A MultiGP Ace: a win only counts if the winner finished the race.
  const aces = winsFinal({ winNeedsDistance: true });
  runs = { "final:1:0": raceRun([1, 2, 3, 4], 1, { 1: { laps: 2 } }), "final:2:0": raceRun([1, 2, 3, 4], 2) };
  assert.deepStrictEqual(evaluateFormat(aces, { runs }).ev.info.final.ranking.map((r) => [r.p, r.wins]).slice(0, 1), [["1", 1]]);
});

test("a race nobody finishes scores nothing in a MultiGP Ace final: no win, and its positions don't count", () => {
  const aces = winsFinal({ winNeedsDistance: true });
  const short = { 1: { laps: 2 }, 2: { laps: 2 }, 3: { laps: 1 }, 4: { laps: 0 } };
  const runs = { "final:1:0": raceRun([1, 2, 3, 4], 1, short), "final:2:0": raceRun([2, 4, 3, 1], 2) };
  const result = evaluateFormat(aces, { runs });
  // Only race 2 counts: 2 won it; 4 second, 3 third, 1 fourth.
  assert.deepStrictEqual(
    result.ev.info.final.ranking.map((r) => [r.p, r.wins, r.positionSum]),
    [["2", 1, 1], ["4", 0, 2], ["3", 0, 3], ["1", 0, 4]]
  );
  assert.strictEqual(result.ev.info.final.status, "prov", "nobody has two wins, so the final runs on");

  // FAI's successive finals count a win as placing first, and a race nobody finishes still counts.
  // 1 and 2 have a win each; summed positions 2: 2+1, 1: 1+4, then 3 and 4 level on 6, the
  // last race deciding.
  assert.deepStrictEqual(
    evaluateFormat(winsFinal(), { runs }).ev.info.final.ranking.map((r) => [r.p, r.wins, r.positionSum]),
    [["2", 1, 3], ["1", 1, 5], ["4", 0, 6], ["3", 0, 6]]
  );
});

// Two pilots in a grand final: 1 came through the winners bracket, 2 through the losers. A
// reset runs only if 2 wins, and a Switch passes on whichever race decided it.
function grandFinal() {
  const race = (id, extra) => ({
    id,
    type: "rankingGroup",
    ...newRaceRules(),
    title: id,
    code: id.toUpperCase(),
    rankingMode: "race_result",
    raceDistance: 3,
    repeats: 1,
    combine: "position",
    points: [],
    lineups: [{ label: id, seats: 2 }],
    outs: [{ key: "rank", label: "Result", from: 0, to: null }],
    ins: { lu0: [{ node: "seat", out: "W" }, { node: "seat", out: "L" }] },
    ...extra,
  });
  return {
    entered: enteredOf([1, 2]),
    nodes: {
      entrants: { id: "entrants", type: "entrants" },
      seat: { id: "seat", type: "draw", seeding: "inorder", lineups: [{ key: "W", seats: 1 }, { key: "L", seats: 1 }], ins: { in: [{ node: "entrants", out: "out" }] } },
      gf: race("gf"),
      gf2: race("gf2", { runsIf: { winnerOf: "gf", cameFrom: { node: "seat", out: "L" } } }),
      result: { id: "result", type: "switch", decidedBy: "gf2", ins: { a: [{ node: "gf2", out: "rank" }], b: [{ node: "gf", out: "rank" }] } },
    },
    frames: [{ id: "bracket", sessionId: 1, nodes: ["gf", "gf2"], running: { order: "linear", sequence: ["gf", "gf2"] } }],
  };
}

test("a grand-final reset runs only if needed, and the Switch passes on the race that decided it", () => {
  const graph = grandFinal();
  assert.deepStrictEqual(validateGraph(graph, { sessionIds: [1] }), []);
  let result = evaluateFormat(graph, {});
  assert.deepStrictEqual(result.order.slots.map((s) => [s.code, s.state]), [["GF", "next"], ["GF2", "if-needed"]]);

  result = evaluateFormat(graph, { runs: { "gf:1:0": raceRun([1, 2], 1) } });
  assert.deepStrictEqual(result.order.slots.map((s) => s.state), ["done", "not-needed"], "the winners-bracket pilot won");
  assert.strictEqual(result.order.next, null);
  assert.deepStrictEqual(ids(result.ev.out({ node: "result", out: "out" }).items), ["1", "2"]);
  assert.ok(!result.checks.some((c) => c.code === "back-to-back" && c.level === "warn"));

  result = evaluateFormat(graph, { runs: { "gf:1:0": raceRun([2, 1], 1) } });
  assert.deepStrictEqual(result.order.slots.map((s) => s.state), ["done", "next"], "the losers-bracket pilot won, so it resets");
  assert.strictEqual(result.ev.out({ node: "result", out: "out" }).status, "none", "the result waits for the reset");
  result = evaluateFormat(graph, { runs: { "gf:1:0": raceRun([2, 1], 1), "gf2:1:0": raceRun([1, 2], 2) } });
  assert.deepStrictEqual(ids(result.ev.out({ node: "result", out: "out" }).items), ["1", "2"], "the reset decides it");
});

const DRY_FORMATS = {
  qualifying: { rankingMode: "consecutive", scoringLaps: 3 },
  ...Object.fromEntries(["A", "B", "C", "D"].map((name) => [`final-${name}`, { rankingMode: "race_result", raceDistance: 3 }])),
};

test("dry run: plays the championship to the end with made-up results, the same each time for a seed", () => {
  const graph = championship();
  const full = dryRun(graph, {}, { formats: DRY_FORMATS, then: "end", rounds: 2, seed: 7 });
  assert.strictEqual(full.races, 2 * 5 + 3 * 4, "two qualifying rounds of five heats, then three runs of four finals");
  assert.ok(full.done);
  const { ev, checks } = evaluateFormat(graph, full.state);
  assert.ok(checks.some((c) => c.code === "conservation" && c.level === "ok"));
  const result = ev.out({ node: "event-result", out: "out" });
  assert.strictEqual(result.status, "final");
  assert.strictEqual(new Set(result.items.map((i) => i.p)).size, ENTRANTS.length);
  const aFinal = full.results["final-A:1:0"];
  assert.deepStrictEqual(aFinal.map((e) => e.position), [1, 2, 3, 4, 5, 6]);
  assert.ok(aFinal.every((e) => Number.isInteger(e.pilotId)));

  assert.deepStrictEqual(dryRun(graph, {}, { formats: DRY_FORMATS, then: "end", rounds: 2, seed: 7 }).results, full.results);
  assert.notDeepStrictEqual(dryRun(graph, {}, { formats: DRY_FORMATS, then: "end", rounds: 2, seed: 8 }).results, full.results);
});

test("dry run: steps race by race or to the end of a round, from where the event really is", () => {
  const graph = championship();
  const three = dryRun(graph, {}, { formats: DRY_FORMATS, races: 3, rounds: 2, seed: 7 });
  assert.deepStrictEqual(Object.keys(three.results), ["qualifying:1:0", "qualifying:1:1", "qualifying:1:2"]);
  const round = dryRun(graph, {}, { formats: DRY_FORMATS, races: 3, then: "round", rounds: 2, seed: 7 });
  assert.strictEqual(round.races, 5, "the rest of round 1");
  assert.ok(!round.done);

  // Mid-event: round 1 really ran, so the dry run starts at round 2 and plays only what's left.
  const state = { runs: roundOne() };
  const rest = dryRun(graph, state, { formats: DRY_FORMATS, then: "end", rounds: 1, seed: 7 });
  assert.strictEqual(rest.races, 3 * 4, "qualifying stops after the round already run");
  assert.ok(Object.keys(rest.results).every((key) => key.startsWith("final-")));
  assert.deepStrictEqual(Object.keys(state.runs).length, 5, "the state it was given is left alone");
});
