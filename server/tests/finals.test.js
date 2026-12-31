const test = require("node:test");
const assert = require("node:assert");
const { finalDecided, finalTiers } = require("../services/finals");
const { getPreset } = require("../services/formatEngine/presets");
const { championship, DRAWN_ENTRANTS, DRAWN_HEATS, drawnRoundOne, raceRun, dryRun, enteredOf, fitLineups, formatsOf } = require("./formatFixture");

// The finals of a format, and the race that decides one: the championship's A to D Finals, run
// three times each on points, and the built-in brackets' finals.

const graph = championship({ entrants: DRAWN_ENTRANTS, qualifyingSessionId: 1, finalsSessionId: 2, hand: DRAWN_HEATS });
const STOPPED = { qualifying: { round: 1, mode: "round" } };
const inputs = (runs, movementSlot) => ({ graph, state: { entered: graph.entered, handChanges: graph.handChanges, runs, locks: {}, acks: {}, stops: STOPPED, pinned: null, unslotted: [], seed: 0 }, movementSlot });

test("a final is a group whose whole result is a block of the event's places; the first decides the event", () => {
  const tiers = (g, id) => finalTiers(g, id)?.map((at) => at.tier) ?? null;
  assert.deepStrictEqual(["final-A", "final-B", "final-D", "qualifying"].map((id) => tiers(graph, id)), [[0], [1], [3], null]);
  const multigp = getPreset("multigp").graph;
  assert.deepStrictEqual(finalTiers(multigp, "bracket.final"), [
    { standings: "bracket.places", tier: 0 },
    { standings: "standings", tier: 0 },
  ], "the bracket's places, then the event's");
  assert.strictEqual(finalTiers(multigp, "bracket.R13"), null, "a bracket race sends single places, not its ranking");
  assert.deepStrictEqual(tiers(getPreset("heads-up-knockout").graph, "bracket.GF"), [0, 0]);
});

test("the race that decides a final names it, says whether it decides the event, and gives its result", () => {
  const runs = drawnRoundOne();
  runs["final-A:1:0"] = raceRun([1, 2, 3, 4, 5, 6], 10);
  runs["final-A:2:0"] = raceRun([2, 1, 3, 4, 5, 6], 11);
  assert.strictEqual(finalDecided(inputs(runs, "final-A:2:0")), null, "a race still to run");
  [1, 2, 3].forEach((round) => (runs[`final-B:${round}:0`] = raceRun([7, 8, 9, 10, 11, 12], 5 + round)));
  runs["final-A:3:0"] = raceRun([2, 3, 1, 4, 5, 6], 12);
  const decided = finalDecided(inputs(runs, "final-A:3:0"));
  assert.deepStrictEqual([decided.title, decided.decidesResult], ["A Final", true]);
  assert.deepStrictEqual(decided.pilots.slice(0, 3), [{ pilotId: "2" }, { pilotId: "1" }, { pilotId: "3" }], "on points over the three");
  assert.strictEqual(decided.pilots.length, 12, "the event's places, the B Final's under the A's");
  assert.strictEqual(finalDecided(inputs(runs, "qualifying:1:4")), null, "qualifying is no final");

  const lower = drawnRoundOne();
  [1, 2, 3].forEach((round) => (lower[`final-B:${round}:0`] = raceRun([7, 8, 9, 10, 11, 12], 10 + round)));
  assert.deepStrictEqual(
    [finalDecided(inputs(lower, "final-B:3:0")).title, finalDecided(inputs(lower, "final-B:3:0")).decidesResult],
    ["B Final", false]
  );
});

test("with a result for each class, each A Final decides its own, by name", () => {
  const split = JSON.parse(JSON.stringify(getPreset("class-split").graph));
  split.frames.forEach((frame, i) => (frame.sessionId = i + 1));
  const pilotIds = Array.from({ length: 12 }, (_, i) => i + 1);
  split.entered = enteredOf(pilotIds, Object.fromEntries(pilotIds.map((id) => [id, id % 2 ? "Pro" : "Sport"])));
  const { graph: fitted } = fitLineups(split);
  const { state } = dryRun(fitted, {}, { formats: formatsOf(fitted), then: "end", rounds: 1 });
  const wonIn = (movementSlot) => finalDecided({ graph: fitted, state: { ...state, entered: split.entered }, movementSlot });
  const [pro, sport] = [wonIn("pro-finals:3:0"), wonIn("sport-finals:3:0")];
  assert.deepStrictEqual([pro, sport].map((won) => [won.title, won.decidesResult, won.result]), [["Pro A Final", true, "Pro"], ["Sport A Final", true, "Sport"]]);
  assert.ok(pro.pilots.length === 6 && pro.pilots.every(({ pilotId }) => Number(pilotId) % 2), "the Pro result has the Pros alone");
});
