const test = require("node:test");
const assert = require("node:assert");
const { createStore, defaultState } = require("../services/normalizedStore");

test("subscriber receives merged state updates", () => {
  const store = createStore();
  let calls = 0;
  let lastState = null;

  const unsubscribe = store.subscribe((state) => {
    calls += 1;
    lastState = state;
  });

  store.setState({
    source: { id: "race-frame-file", type: "race-frame-file" },
    status: { state: "connected", lastUpdateMs: 1000 },
    session: { id: "sess-1", type: "qual", round: 1, heat: 2 },
  });

  unsubscribe();

  assert.strictEqual(calls, 1, "subscriber should be notified once");
  assert.deepStrictEqual(lastState.source, { id: "race-frame-file", type: "race-frame-file" });
  // Whole-shape comparison on purpose: the patch supplies only id/type/round/heat, so
  // every other key here is a default the merge must have preserved. Add new session
  // defaults to this object when defaultState gains them.
  assert.deepStrictEqual(lastState.session, { id: "sess-1", dbId: null, heatDbId: null, programName: null, raceType: "individual", rankingMode: "consecutive", startType: "lap_only", scoringLaps: 3, raceDistance: null, distanceOpen: true, judging: "off", trackLaps: 3, trackAxis: "race", type: "qual", round: 1, heat: 2, inProgress: false, finished: false, lapCount: null, scoringProblems: [] });
  assert.strictEqual(lastState.status.state, "connected");
});

test("setStatus merges into status and updates clock", () => {
  const store = createStore({
    ...defaultState,
    status: { state: "connecting", lastUpdateMs: null, lastError: null },
  });

  store.setStatus({ state: "stale", lastError: "timeout" });
  const state = store.getState();

  assert.strictEqual(state.status.state, "stale");
  assert.strictEqual(state.status.lastError, "timeout");
  assert.ok(typeof state.clock.now === "number");
});

// --- Snapshot paths: heat-to-heat carry-over ------------------------------------
//
// These cover the class of bug where a value from a previous heat survives into the
// next one because the patch simply stopped mentioning it. See SNAPSHOT_PATHS in
// normalizedStore.js for the reasoning.

const normalizeRace = require("../services/normalizeRace");
const { unmatchedRace } = require("./unmatchedRace");

// A race frame's entrant that has flown `lapTimes`; `heatOf` wraps entrants into a race.
// Built inline rather than from a fixture so the two heats can differ in exactly one way.
function boardEntry(ref, position, lapTimes = []) {
  const total = lapTimes.reduce((a, b) => a + b, 0);
  return {
    ref,
    callsign: `Pilot ${ref}`,
    position,
    scoredLaps: lapTimes.length,
    totalSeconds: lapTimes.length ? total : null,
    laps: lapTimes.map((seconds, i) => ({ number: i + 1, seconds, counts: true, sectors: [] })),
  };
}

function heatOf(heat, entrants) {
  return unmatchedRace({
    source: { kind: "race-frame" },
    race: { ref: { round: 1, heat }, label: null, className: null, state: "racing", startedAtMs: null },
    entrants,
  });
}

test("pilots from the previous heat do not linger once a new heat starts", () => {
  const store = createStore();

  store.setState(
    normalizeRace(
      heatOf(1, [boardEntry(1, 1, [30.1, 30.5]), boardEntry(2, 2, [31.2, 31.9])]),
      { lastUpdateMs: 1, statusState: "connected" },
    ),
  );
  assert.deepStrictEqual(Object.keys(store.getState().totalsByPilot).sort(), ["1", "2"]);

  store.setState(
    normalizeRace(
      heatOf(2, [boardEntry(4, 1, [32.0]), boardEntry(5, 2, [32.4])]),
      { lastUpdateMs: 2, statusState: "connected" },
    ),
  );

  const state = store.getState();
  // pilot-grid renders a tile for every key in totalsByPilot, so a stale key here is
  // a ghost pilot on screen, not just dead weight in the store.
  assert.deepStrictEqual(
    Object.keys(state.totalsByPilot).sort(),
    ["4", "5"],
    "heat 1's pilots must not survive into heat 2",
  );
  assert.deepStrictEqual(Object.keys(state.derived.gapsByPilot).sort(), ["4", "5"]);
  assert.deepStrictEqual(Object.keys(state.derived.hasProgressByPilot).sort(), ["4", "5"]);
});

test("a pilot advancing to the next heat does not inherit their previous heat's data", () => {
  const store = createStore();

  // Pilot 3 posts a 29.4 best in heat 1...
  store.setState(
    normalizeRace(
      heatOf(1, [boardEntry(1, 1, [30.1, 30.5]), boardEntry(3, 2, [29.4, 29.8])]),
      { lastUpdateMs: 1, statusState: "connected" },
    ),
  );
  assert.strictEqual(store.getState().lastLapsByPilot["3"].lapTimeMs, 29800);

  // ...then advances to heat 2 and has not yet flown a lap.
  store.setState(
    normalizeRace(
      heatOf(2, [boardEntry(3, 1, []), boardEntry(4, 2, [])]),
      { lastUpdateMs: 2, statusState: "connected" },
    ),
  );

  const state = store.getState();
  assert.strictEqual(
    state.lastLapsByPilot["3"],
    undefined,
    "the mapper emits lastLapsByPilot only `if (last)`, so heat 1's lap must not persist",
  );
  assert.strictEqual(state.derived.pilotBest["3"], undefined, "heat 1 best must not persist");
  assert.strictEqual(
    state.derived.pilotDelta["3"],
    undefined,
    "a stale delta of 0 renders as an event-best lap for a pilot who has not flown",
  );
  assert.strictEqual(state.derived.hasProgressByPilot["3"], false);
  assert.strictEqual(
    state.laps.filter((lap) => String(lap.pilotId) === "3").length,
    0,
    "sanity check: no laps recorded for pilot 3 in the new heat",
  );
});

test("partial derived patches still merge, so snapshot replacement stays scoped", () => {
  const store = createStore();

  store.setState({
    derived: {
      hasProgressByPilot: { 1: true },
      gapsByPilot: { 1: { leader: { display: "0.000" } } },
    },
  });

  // The judging sync sends only its own derived keys and must not wipe the rest.
  store.setState({ derived: { judgingQueueAll: [{ id: "j1" }] } });

  const derived = store.getState().derived;
  assert.deepStrictEqual(derived.hasProgressByPilot, { 1: true });
  assert.deepStrictEqual(derived.gapsByPilot, { 1: { leader: { display: "0.000" } } });
  assert.deepStrictEqual(derived.judgingQueueAll, [{ id: "j1" }]);
});

// The database republish is built in parts that share keys (`derived`); they must merge as
// if applied one after another, but reach listeners as one change.
test("several patches merge in turn and tell listeners once", () => {
  const store = createStore();
  const seen = [];
  store.subscribe((state) => seen.push(state));

  store.setState(
    { event: { name: "Club round" }, derived: { judgingQueueAll: [{ id: "j1" }] } },
    { session: { programName: "Qualifying" }, derived: { nextHeat: { slot: "g:1:0" } } }
  );

  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].event.name, "Club round");
  assert.strictEqual(seen[0].session.programName, "Qualifying");
  assert.deepStrictEqual(seen[0].derived.judgingQueueAll, [{ id: "j1" }]);
  assert.deepStrictEqual(seen[0].derived.nextHeat, { slot: "g:1:0" });
});

test("a reset puts its patches over the defaults in the same change", () => {
  const store = createStore();
  store.setState({ event: { name: "Old" }, totalsByPilot: { 1: { laps: 3 } }, raceFlags: { state: "racing" } });
  const seen = [];
  store.subscribe((state) => seen.push(state));

  store.reset({ event: { name: "From the database" } }, { source: { id: "mock", type: "mock" } });

  assert.strictEqual(seen.length, 1, "never the empty store on its own");
  assert.strictEqual(seen[0].event.name, "From the database");
  assert.strictEqual(seen[0].event.judgingEnabled, false, "unpatched keys keep their defaults");
  assert.strictEqual(seen[0].source.id, "mock");
  assert.deepStrictEqual(seen[0].totalsByPilot, {});
  assert.strictEqual(seen[0].raceFlags.state, "idle");
});

// A listener that changed the store while being told of a change started a nested round, and
// the listeners after it were then handed the older state after the newer one.
test("a change made by a listener reaches every listener after the current round", () => {
  const store = createStore();
  store.subscribe((state) => {
    if (state.flag === "go" && !state.marker) store.setState({ marker: "set" });
  });
  const seen = [];
  store.subscribe((state) => seen.push(state.marker ?? null));

  store.setState({ flag: "go" });

  assert.deepStrictEqual(seen, [null, "set"], "in order, never the older state last");
});

test("changes made in one round share the next, and setState returns after it", () => {
  const store = createStore();
  store.subscribe((state) => {
    if (state.flag === "go" && !state.a) store.setState({ a: 1 });
  });
  store.subscribe((state) => {
    if (state.flag === "go" && !state.b) store.setState({ b: 2 });
  });
  const seen = [];
  store.subscribe((state) => seen.push([state.a ?? null, state.b ?? null]));

  store.setState({ flag: "go" });

  assert.deepStrictEqual(seen, [[null, null], [1, 2]]);
});

test("a listener that throws does not stop later changes being announced", () => {
  const store = createStore();
  let failing = true;
  store.subscribe(() => {
    if (failing) throw new Error("listener failed");
  });
  const seen = [];
  store.subscribe((state) => seen.push(state.n));

  assert.throws(() => store.setState({ n: 1 }));
  failing = false;
  store.setState({ n: 2 });

  assert.deepStrictEqual(seen, [2]);
});

test("the last race is replaced whole, so a field one heat leaves out is not the last heat's", () => {
  const store = createStore();
  store.setState({ derived: { lastRace: { heatId: 1, fastestLap: { pilotId: 7 } } } });
  store.setState({ derived: { lastRace: { heatId: 2 } } });
  assert.deepStrictEqual(store.getState().derived.lastRace, { heatId: 2 });
});
