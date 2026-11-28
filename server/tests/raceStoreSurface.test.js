const test = require("node:test");
const assert = require("node:assert");

// Guards a whole class of bug: a test stub offering methods the real module does not.
//
// `mockAdapter.test.js` gives the mock a stand-in raceStore so nothing touches a DB. An
// earlier stub declared `recordLaps`, but the real `raceStore/heats.js` defined the function
// and then left it out of its export object -- so every test passed while the running app
// threw "raceStore.recordLaps is not a function" and silently skipped prior-heat
// seeding. Nothing compared the stub to reality.
//
// Composed from raceStore's own module list with a dummy context, because building the
// real store opens a database: factories wrap their writes in `transaction()` as they load.
const MODULES = require("../services/raceStore/modules");
const { createRaceStoreStub } = require("./mockRaceStore");

function realStoreSurface() {
  const noop = () => {};
  const ctx = {
    db: { getDb: noop, transaction: (fn) => fn, run: noop, get: noop, query: () => [] },
    state: {},
    store: {},
  };
  const names = new Set();
  MODULES.forEach((factory) => {
    Object.keys(factory(ctx)).forEach((key) => names.add(key));
  });
  return names;
}

test("raceStore exposes every method the mock adapter's stand-in store offers", () => {
  const surface = realStoreSurface();
  const missing = Object.keys(createRaceStoreStub({})).filter((name) => !surface.has(name));
  assert.deepStrictEqual(
    missing,
    [],
    `raceStore is missing ${missing.join(", ")} -- defined but not exported? ` +
      "The stand-in in mockRaceStore.js will hide this from mockAdapter.test.js."
  );
});

test("raceStore exposes the methods the server and adapters rely on", () => {
  const surface = realStoreSurface();
  // A deliberately small list of entry points used outside raceStore itself; extend it
  // when something new is called from an adapter or route rather than after it breaks.
  const required = [
    "ensureActiveEvent",
    "getStandings",
    "getPilot",
    "listHeats",
    "createHeat",
    "recordRaceFinish",
    "recordRaceProgress",
    "resolveHeatForLive",
    "slotForFinishedRace",
    "syncLivePilots",
    "startHeatRun",
    "getNextHeat",
    "getBoardInputs",
    "recordLaps",
    "matchPilot",
    "createPilotAlias",
  ];
  const missing = required.filter((name) => !surface.has(name));
  assert.deepStrictEqual(missing, [], `raceStore is missing: ${missing.join(", ")}`);
});
