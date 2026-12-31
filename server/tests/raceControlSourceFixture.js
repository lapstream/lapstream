const fs = require("fs");
const os = require("os");
const path = require("path");
const { createStore } = require("../services/normalizedStore");
const { manualClock } = require("../services/clock");
const { createRaceControlSource } = require("../services/timing/raceControlSource");
const { virtualInProcess } = require("../services/timing/timers");

// Race control as the source on a scratch store's `raceStore` (testHarness.scratchStore), as its
// tests run it: the virtual LapRF in process at random 0.5, a manual clock from `start`, a store
// of its own, no clients, and race logs in a folder of their own, removed once `test`'s file is
// done. The pilots' custom thresholds are kept in `customs`, by pilot, a list a test can give. `options` replace any of the
// source's own (createRaceControlSource).
function scratchRaceControl(test, { raceStore, start, customs = new Map(), ...options }) {
  const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "race-logs-"));
  test.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
  const store = createStore();
  const clock = manualClock(start);
  const source = createRaceControlSource({
    normalizedStore: store,
    raceStore,
    ws: { broadcast: () => {} },
    state: { getLatest: () => null, setLatest: () => {} },
    raceLogDir: () => logDir,
    clock,
    random: () => 0.5,
    makeTimer: virtualInProcess,
    customThresholds: {
      list: () => [...customs.values()],
      save: (pilotId, custom) => (custom ? customs.set(pilotId, { pilotId, ...custom }) : customs.delete(pilotId)),
    },
    ...options,
  });
  return { source, store, clock, logDir, customs };
}

module.exports = { scratchRaceControl };
