const test = require("node:test");
const assert = require("node:assert");

const { evaluate, dryRun } = require("../services/formatEngine");
const { getPreset } = require("../services/formatEngine/presets");
const { seedingOf } = require("../services/seeding");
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
