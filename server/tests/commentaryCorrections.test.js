const test = require("node:test");
const assert = require("node:assert");
const { correctionsFor } = require("../services/commentary/corrections");

// Corrections to results already stated: what the log last said about a heat against its
// result in the database now.

const said = (kind, orderIds) => ({ heatId: 7, kind, values: { orderIds } });
// Heat 7 now, a race scored on its finishing order unless `rankingMode` says otherwise.
const now = (order, { waiting = false, upheld = false, rankingMode = "race_result" } = {}) =>
  new Map([[7, { fullName: "Round 1, Heat 7 of 8", rankingMode, pilots: order.map((pilotId) => ({ pilotId, name: `P${pilotId}` })), waiting, upheld }]]);
// What it is called, as the store's heat orders name it.
const HEAT_7 = "Round 1, Heat 7 of 8";
const kindsOf = (line, heat) => correctionsFor([line], heat).map((m) => m.kind);

test("a changed order is corrected, naming the heat and the new order", () => {
  assert.deepStrictEqual(correctionsFor([said("result", ["1", "2"])], now(["2", "1"])), [
    { kind: "result-changed", heatId: 7, values: { race: HEAT_7, winner: "P2", order: ["P2", "P1"], orderIds: ["2", "1"] } },
  ]);
  assert.deepStrictEqual(kindsOf(said("result", ["1", "2"]), now(["1", "2"])), [], "the order holds");
  const [behind] = correctionsFor([said("result", ["1", "2", "3"])], now(["1", "3", "2"]));
  assert.deepStrictEqual([behind.kind, behind.values.winner], ["result-changed", null], "first place held: no winner to name");
});

test("a heat scored on laps has no winner to name, in a correction or when it stands", () => {
  const laps = { rankingMode: "consecutive" };
  const [changed] = correctionsFor([said("result", ["1", "2"])], now(["2", "1"], laps));
  assert.deepStrictEqual(changed.values, { race: HEAT_7, winner: null, order: ["P2", "P1"], orderIds: ["2", "1"] });
  const [stands] = correctionsFor([said("result-under-review", ["1", "2"])], now(["1", "2"], laps));
  assert.deepStrictEqual(stands.values, { race: HEAT_7, winner: null, orderIds: ["1", "2"] });
});

test("a result stated under review stands only with no flag waiting, none upheld and the order held", () => {
  const underReview = said("result-under-review", ["1", "2"]);
  assert.deepStrictEqual(kindsOf(underReview, now(["1", "2"])), ["result-stands"]);
  assert.deepStrictEqual(kindsOf(underReview, now(["1", "2"], { waiting: true })), [], "a flag still waiting");
  assert.deepStrictEqual(kindsOf(underReview, now(["1", "2"], { upheld: true })), [], "upheld, not yet in the order");
  assert.deepStrictEqual(kindsOf(underReview, now(["2", "1"], { upheld: true })), ["result-changed"]);
  assert.deepStrictEqual(kindsOf(said("result-stands", ["1", "2"]), now(["1", "2"])), [], "said once");
});

test("a heat with no result now says nothing", () => {
  assert.deepStrictEqual(kindsOf(said("result", ["1"]), new Map()), []);
  assert.deepStrictEqual(kindsOf(said("result", ["1"]), now([])), []);
});
