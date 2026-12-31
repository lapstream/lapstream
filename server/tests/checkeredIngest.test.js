const test = require("node:test");
const assert = require("node:assert");
const { createFrameIngest } = require("../services/adapters/frameIngest");
const { createStore } = require("../services/normalizedStore");
const { raceFrame, entrant } = require("./raceFrameFixture");

// The checkered flag on a timing feed, driven into a real store with the database stubbed.
// The result (the recap board's heat and the next heat) goes out in the same update as the
// finished frame. Published first on its own, a listener saw the new result beside the flag
// and boards from before it.

const HEAT = 42;

function ingestWithStore() {
  const normalizedStore = createStore();
  let latest = {};
  const raceStore = {
    syncLivePilots: () => null,
    startHeatRun: () => null,
    resolveHeatForLive: () => ({ id: HEAT, sessionId: 1 }),
    slotForFeedRace: () => null,
    recordRaceProgress: () => {},
    recordRaceFinish: () => ({ id: HEAT, sessionId: 1 }),
    getPilot: () => null,
    getSession: () => ({ id: 1, name: "Qualifying" }),
    getActiveEvent: () => null,
    getActiveSession: () => null,
    activeSessionIds: () => [1],
    getStandings: () => ({ pilots: [], rankingMode: "consecutive", startType: "lap_only", scoringLaps: 3, judging: "off" }),
    getBoardInputs: () => null,
    getMovementHeatId: (liveHeatId) => liveHeatId ?? null,
    getLastRaceRecap: () => ({ heatId: HEAT, pilots: [] }),
    getNextHeat: () => ({ slot: "group:2:0", label: "Heat 1", pilots: [] }),
    listPenalties: () => [],
  };
  const ingest = createFrameIngest({
    normalizedStore,
    raceStore,
    ws: { broadcast: () => {} },
    state: { getLatest: () => latest, setLatest: (message) => (latest = message) },
  });
  return { ingest, normalizedStore };
}

const frame = (state) => raceFrame({ state }, [entrant(1, "P1", [20], { name: "P1", position: 1, totalSeconds: null })]);
const send = (ingest, state) => ingest.frame(frame(state), { contentKey: state, lastUpdateMs: Date.now(), isActive: true, adapterMeta: {} });

test("the checkered's result reaches the store with the finished frame, in one change", () => {
  const { ingest, normalizedStore } = ingestWithStore();
  send(ingest, "racing");
  const seen = [];
  normalizedStore.subscribe((state) => seen.push(state));
  send(ingest, "finished");

  const withResult = seen.filter((state) => state.derived.lastRace?.heatId === HEAT);
  assert.ok(withResult.length > 0, "the result was published");
  withResult.forEach((state) => {
    assert.strictEqual(state.raceFlags.state, "finished", "never the new result under the old flag");
    assert.strictEqual(state.derived.nextHeat.slot, "group:2:0");
  });
});
