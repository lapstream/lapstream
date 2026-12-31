const test = require("node:test");
const assert = require("node:assert");
const { createFrameIngest } = require("../services/adapters/frameIngest");
const { createStore } = require("../services/normalizedStore");
const { raceFrame, entrant } = require("./raceFrameFixture");

// A judged race on a timing feed (docs/design/judging-penalties.md), driven into a real
// normalized store: the feed's figures with the race's penalties applied, and a penalty decided
// after the feed has gone quiet picked up by `refresh`.

const RACE_ID = 42;

// The ingest for a judged heads-up race over three laps, whose penalties are `penalties.list`.
function judgedIngest(penalties) {
  const normalizedStore = createStore();
  let latest = {};
  const raceStore = {
    syncLivePilots: () => null,
    startHeatRun: () => null,
    resolveHeatForLive: () => ({ id: RACE_ID, sessionId: 1 }),
    slotForFeedRace: () => null,
    recordRaceProgress: () => {},
    recordRaceFinish: () => null,
    getPilot: () => null,
    getSession: () => ({ id: 1, name: "Finals" }),
    getActiveEvent: () => null,
    getActiveSession: () => null,
    activeSessionIds: () => [1],
    getStandings: () => ({
      pilots: [],
      rankingMode: "race_result",
      startType: "heads_up",
      scoringLaps: 3,
      raceDistance: 3,
      distanceOpen: false,
      judging: "judged",
    }),
    getBoardInputs: () => null,
    getMovementHeatId: (liveHeatId) => liveHeatId ?? null,
    getLastRaceRecap: () => null,
    getNextHeat: () => null,
    listPenalties: (heatId) => (heatId === RACE_ID ? penalties.list : []),
  };
  const ingest = createFrameIngest({
    normalizedStore,
    raceStore,
    ws: { broadcast: () => {} },
    state: { getLatest: () => latest, setLatest: (message) => (latest = message) },
  });
  return { ingest, state: () => normalizedStore.getState() };
}

const driver = (ref, position, laps) => entrant(ref, `P${ref}`, laps, { name: `P${ref}`, position, totalSeconds: null });
const frame = raceFrame({ state: "racing" }, [driver(1, 1, [20, 19, 20]), driver(2, 2, [21, 21, 21])]);
const send = (ingest) => ingest.frame(frame, { contentKey: "one", lastUpdateMs: Date.now(), isActive: true, adapterMeta: {} });

test("a judged race's lap penalty moves the live figures, alongside the feed's own", () => {
  const penalties = { list: [{ id: 1, pilotId: 1, name: "Cut", kind: "lap", amount: null, lapNumber: 2, lapTimeMs: 19000, withdrawnAt: null }] };
  const { ingest, state } = judgedIngest(penalties);
  send(ingest);

  const { totalsByPilot, derived, laps } = state();
  assert.deepStrictEqual(
    { laps: totalsByPilot["1"].laps, position: totalsByPilot["1"].position, bestLapMs: totalsByPilot["1"].bestLapMs },
    { laps: 2, position: 2, bestLapMs: 20000 }
  );
  assert.strictEqual(totalsByPilot["2"].position, 1, "finished the distance; P1 is a lap short of it now");
  assert.deepStrictEqual(
    [derived.positionByPilot["1"].trackPosition, derived.positionByPilot["1"].racePosition],
    [1, 2],
    "first on the circuit, second in the race: the badge states the race"
  );
  assert.strictEqual(derived.lapProgressByPilot["1"].display, "3/3");
  assert.strictEqual(derived.adjustmentsByPilot["1"].lapsOff, 1);
  assert.strictEqual(derived.adjustmentsByPilot["1"].timing.laps, 3);
  const { place, laps: finishedLaps } = derived.finishByPilot["2"];
  assert.deepStrictEqual({ place, finishedLaps }, { place: 1, finishedLaps: 3 }, "the judged place");
  assert.deepStrictEqual(
    laps.filter((lap) => lap.pilotId === "1").map(({ struck, status }) => ({ struck, status })),
    [
      { struck: false, status: "event-record" },
      { struck: true, status: "regular" },
      { struck: false, status: "event-record" },
    ]
  );
});

test("a penalty decided or withdrawn while the feed is quiet is picked up by a refresh", () => {
  const penalties = { list: [] };
  const { ingest, state } = judgedIngest(penalties);
  send(ingest);
  assert.strictEqual(state().totalsByPilot["1"].position, 1);

  penalties.list = [{ id: 1, pilotId: 1, name: "Jump start", kind: "dq", amount: null, lapNumber: null, lapTimeMs: null, withdrawnAt: null }];
  ingest.refresh();
  assert.strictEqual(state().totalsByPilot["1"].position, 2);
  assert.strictEqual(state().derived.adjustmentsByPilot["1"].disqualified, true);
  assert.deepStrictEqual(
    state().derived.finishByPilot["1"],
    { place: null, dnf: false, laps: 3, ms: null, display: null, disqualified: true },
    "settled at once, with the laps flown"
  );

  penalties.list = [{ ...penalties.list[0], withdrawnAt: "2026-10-11T12:00:00Z" }];
  ingest.refresh();
  assert.strictEqual(state().totalsByPilot["1"].position, 1);
  assert.deepStrictEqual(state().derived.adjustmentsByPilot, {}, "replaced, not merged: the withdrawn one is gone");
});
