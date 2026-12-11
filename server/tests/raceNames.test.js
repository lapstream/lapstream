const test = require("node:test");
const assert = require("node:assert");
const { raceNameOf } = require("../services/raceNames");

// What a race is called (docs/design/slot-races.md, "What a race is called"): by the label its
// timing system sent, else by its slot, else by its start.

const SLOT = { name: "R1 H3", fullName: "Round 1, Heat 3 of 6", nameInRound: "Heat 3" };

test("a race is named by the label its timing sent before its slot, the label as sent in every form", () => {
  assert.deepStrictEqual(raceNameOf({ id: 1, label: "Heat 3/6" }, SLOT), { name: "Heat 3/6", fullName: "Heat 3/6", nameInRound: "Heat 3/6" });
  assert.deepStrictEqual(raceNameOf({ id: 1, label: null }, SLOT), { name: "R1 H3", fullName: "Round 1, Heat 3 of 6", nameInRound: "Heat 3" });
});

test("a race in no slot and with no label is named by its start, in the venue's time, else its id", () => {
  const startedAt = new Date(2026, 9, 27, 15, 42, 30).toISOString();
  assert.deepStrictEqual(raceNameOf({ id: 1, label: null, startedAt }), { name: "15:42 race", fullName: "the 15:42 race", nameInRound: "15:42 race" });
  assert.strictEqual(raceNameOf({ id: 7, label: "", startedAt: null }).name, "Race 7");
});
