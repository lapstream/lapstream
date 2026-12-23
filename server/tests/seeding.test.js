const test = require("node:test");
const assert = require("node:assert");

const { evaluate, dryRun } = require("../services/formatEngine");
const { getPreset } = require("../services/formatEngine/presets");
const { seedingOf, seededInto } = require("../services/seeding");
const { championship } = require("./formatFixture");

// `derived.seeding`: where each ranking seeds its pilots, which commentary's run-down reads
// when qualifying completes. Played out with the dry run's made-up results.

const formatsOf = (graph) =>
  Object.fromEntries(
    Object.values(graph.nodes)
      .filter((n) => n.type === "rankingGroup")
      .map((n) => [n.id, { rankingMode: n.rankingMode || "consecutive", scoringLaps: 3, raceDistance: n.raceDistance }])
  );
const played = (graph, races) => evaluate(graph, races ? dryRun(graph, {}, { formats: formatsOf(graph), races, seed: 3 }).state : {});

// Thirty pilots qualifying for four finals of six, so six of them go no further.
const thirty = championship({ entrants: [...Array(30).keys()].map((i) => i + 1), qualifyingSessionId: 1, finalsSessionId: 2 });

test("qualifying seeds the finals: nobody is settled until it is complete", () => {
  const [entry] = seedingOf(thirty, played(thirty, 0));
  assert.deepStrictEqual([entry.ranking, entry.complete], ["qualifying", false]);
  assert.deepStrictEqual(entry.races.map((r) => r.title), ["A Final", "B Final", "C Final", "D Final"]);
  assert.ok(entry.races.every((r) => r.pilotIds.every((p) => p === null)), "seats wait on qualifying");
  assert.deepStrictEqual(entry.out, [], "nobody's event has ended yet");
});

test("complete qualifying names each final's pilots in ranking order, and the six who go no further", () => {
  const ev = played(thirty, 15);
  const [entry] = seedingOf(thirty, ev);
  const ranking = ev.info.qualifying.ranking.map((r) => Number(r.p));
  assert.strictEqual(entry.complete, true);
  assert.deepStrictEqual(entry.races[0].pilotIds, ranking.slice(0, 6), "the A final is the top six");
  assert.deepStrictEqual(
    entry.out,
    ranking.slice(24).map((pilotId, i) => ({ pilotId, place: 25 + i }))
  );
});

test("qualifying seeds a bracket by naming its first races, and a bracket race seeding the next is not seeding", () => {
  const fai = JSON.parse(JSON.stringify(getPreset("fai").graph));
  fai.nodes.entrants.pilots = [...Array(32).keys()].map((i) => i + 1);
  fai.frames[0].sessionId = 1;
  fai.frames[1].sessionId = 2;

  const before = seedingOf(fai, played(fai, 0));
  assert.deepStrictEqual(before.map((e) => e.ranking), ["qualifying"], "only qualifying seeds anything from outside");
  const firstRound = before[0].races.map((r) => r.race);
  assert.strictEqual(firstRound.length, 8);
  assert.ok(before[0].races.every((r) => r.pilotIds === null), "the bracket's own seats say who is in them");

  // Still described once the bracket's first races have run and locked their line-ups.
  const [after] = seedingOf(fai, played(fai, 40));
  assert.strictEqual(after.complete, true);
  assert.deepStrictEqual(after.races.map((r) => r.race), firstRound);
});

// What the leaderboard groups `rankingId`'s own board by.
function groupsOn(graph, ev, rankingId) {
  const pilotIds = ev.info[rankingId].ranking.map((row) => row.p);
  return seededInto(graph, ev, rankingId, pilotIds);
}
const sizes = (groups) => groups.map(({ code, pilotIds }) => `${code} ${pilotIds.length}`);

// Preset `id` with `pilots` entered and each part a session.
function preset(id, pilots) {
  const graph = JSON.parse(JSON.stringify(getPreset(id).graph));
  graph.nodes.entrants.pilots = [...Array(pilots).keys()].map((i) => i + 1);
  graph.frames.forEach((frame, i) => (frame.sessionId = i + 1));
  return graph;
}

// The tiered finals preset with `pilots` entered, its finals seeding changed by `draw`.
function tiered(pilots, draw = {}) {
  const graph = preset("tiered-finals", pilots);
  Object.assign(graph.nodes["finals-seeding"], draw);
  return graph;
}

test("a ranking's pilots are grouped by the finals they are heading for, at the finals' own sizes", () => {
  const lineups = [{ key: "A", label: "A Final", seats: 4 }, { key: "B", label: "B Final", seats: 4 }];
  const graph = tiered(10, { lineups });
  assert.deepStrictEqual(groupsOn(graph, played(graph, 0), "qualifying"), [], "nobody is heading anywhere before a race");
  const ev = played(graph, 1);
  const ranking = ev.info.qualifying.ranking.map((row) => row.p);
  assert.deepStrictEqual(groupsOn(graph, ev, "qualifying"), [
    { code: "A", pilotIds: ranking.slice(0, 4) },
    { code: "B", pilotIds: ranking.slice(4, 8) },
  ]);
});

test("a final's own ranking seeds nothing, even when its winner moves up, and the final above is still qualifying's", () => {
  const graph = tiered(12);
  const ev = played(graph, 99);
  assert.deepStrictEqual(sizes(groupsOn(graph, ev, "qualifying")), ["A 6", "B 6"], "still, once they have run");
  assert.deepStrictEqual(groupsOn(graph, ev, "finals"), []);

  // The B final's winner takes the A final's last seat.
  const bump = championship({ entrants: [...Array(12).keys()].map((i) => i + 1), qualifyingSessionId: 1, finalsSessionId: 2 });
  bump.nodes["finals-seeding"].lineups[0].seats = 5;
  bump.nodes["final-B"].outs.push({ key: "winner", label: "Winner", role: "flow", from: 0, to: 1 });
  bump.nodes["final-A"].ins.lu0.push({ node: "final-B", out: "winner" });
  const bumped = played(bump, 99);
  assert.deepStrictEqual(sizes(groupsOn(bump, bumped, "qualifying")).slice(0, 2), ["A 6", "B 6"]);
  assert.deepStrictEqual(groupsOn(bump, bumped, "final-B"), []);
});

test("a pilot withdrawn or moved by hand is where they really are, and the rest keep their groups", () => {
  const plain = tiered(12);
  const ranking = played(plain, 4).info.qualifying.ranking.map((row) => row.p);
  const graph = tiered(12, { withdrawn: [Number(ranking[1])], pins: { [ranking[8]]: "A" } });
  const [a, b] = groupsOn(graph, played(graph, 4), "qualifying");
  assert.deepStrictEqual([a.code, a.pilotIds], ["A", [0, 2, 3, 4, 5, 8].map((i) => ranking[i])], "in the ranking's order");
  assert.deepStrictEqual([b.code, b.pilotIds], ["B", [6, 7, 9, 10, 11].map((i) => ranking[i])]);
});

test("races that mix the ranking, and a bracket, give no groups", () => {
  const snaked = tiered(12, { seeding: "snake" });
  assert.deepStrictEqual(groupsOn(snaked, played(snaked, 4), "qualifying"), []);
  const multigp = preset("multigp", 16);
  const ev = played(multigp, 4);
  assert.ok(ev.info["bracket.R1"].lus[0].seats.every((seat) => seat.p), "the bracket has its pilots");
  assert.deepStrictEqual(groupsOn(multigp, ev, "qualifying"), []);
});

test("each class's finals group its own board, and the board of every class has no groups", () => {
  const graph = preset("class-split", 16);
  const { entrants } = graph.nodes;
  entrants.classes = Object.fromEntries(entrants.pilots.filter((id) => id % 2).map((id) => [id, "Spec"]));
  const ev = played(graph, 4);
  const ranking = ev.info.qualifying.ranking.map((row) => row.p);
  assert.deepStrictEqual(seededInto(graph, ev, "qualifying", ranking), []);
  assert.deepStrictEqual(sizes(seededInto(graph, ev, "qualifying", ranking.filter((p) => Number(p) % 2))), ["SA 6", "SB 2"]);
});
