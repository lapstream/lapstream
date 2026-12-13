const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { scratchRaceControl } = require("./raceControlSourceFixture");

// A fresh install has no events, and nothing makes one up behind the user's back: the Dashboard
// offers the demo, or making an event (docs/design/timing-page.md, "A fresh install has no events").
const { raceStore } = scratchStore("fresh-install-");

test("a new database has no events, and asking for the active one makes none", () => {
  assert.deepStrictEqual(raceStore.listEvents(), []);
  assert.strictEqual(raceStore.getActiveEvent(), null);
  assert.deepStrictEqual(raceStore.listEvents(), []);
});

test("race control with no event says so, rather than that the running order has run out", () => {
  const { source, store } = scratchRaceControl(test, { raceStore, start: Date.parse("2026-12-13T10:00:00Z") });
  source.start();
  assert.match(store.getState().raceControl.problem, /No event is active/);
  source.stop();
  assert.deepStrictEqual(raceStore.listEvents(), [], "starting race control makes no event either");
});
