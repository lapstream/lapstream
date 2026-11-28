const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { createRaceFrameReplay, readCaptureLine } = require("../services/adapters/raceFrameReplay");
const { readRaceFrame } = require("../services/adapters/raceFrame");
const { createStore } = require("../services/normalizedStore");

const raceFrame = (entrants, race = {}) => ({
  source: { kind: "race-frame" },
  race: { ref: { round: 1, heat: 1 }, state: "racing", ...race },
  entrants,
});
const entrant = (ref, laps) => ({
  ref,
  callsign: `P${ref}`,
  scoredLaps: laps.length,
  laps: laps.map((seconds, i) => ({ number: i + 1, seconds })),
});

// --- Line shapes ------------------------------------------------------------------
//
// A line is a bare race frame, or a polling logger's record wrapping one under `body`. A wrong
// guess is invisible at runtime, an empty board rather than an error, so it is pinned here.

const frame = raceFrame([entrant(1, [])]);

test("a bare race frame is read, with no capture time", () => {
  assert.deepStrictEqual(readCaptureLine(JSON.stringify(frame)), { frame: readRaceFrame(frame), capturedAtMs: null });
});

test("a capture record is unwrapped, keeping its capture time", () => {
  const record = { index: 1, timestamp: "2025-12-22T11:38:59.122Z", status: 200, ok: true, body: frame };
  assert.deepStrictEqual(readCaptureLine(JSON.stringify(record)), {
    frame: readRaceFrame(frame),
    capturedAtMs: Date.parse("2025-12-22T11:38:59.122Z"),
  });
});

test("a recorded HTTP error, a body that isn't JSON and a truncated line are skipped", () => {
  assert.strictEqual(readCaptureLine(JSON.stringify({ index: 2, timestamp: "t", status: 502, ok: false, body: null })), null);
  assert.strictEqual(readCaptureLine(JSON.stringify({ ok: true, body: "<html>error</html>" })), null);
  // How a capture stopped with Ctrl+C normally ends.
  assert.strictEqual(readCaptureLine('{"index":3,"body":{"race":{'), null);
});

test("a line that isn't a race frame says what is wrong", () => {
  assert.throws(() => readCaptureLine(JSON.stringify({ race: {}, entrants: {} })), /`entrants` is a list/);
});

// --- Replay -----------------------------------------------------------------------

// The replay over a scratch file and stand-ins for the store: enough for its tick path.
function harness(lines, raceStoreOverrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "race-frame-replay-"));
  const file = path.join(dir, "capture.ndjson");
  fs.writeFileSync(file, lines.join("\n") + "\n");

  const normalizedStore = createStore();
  const raceStore = {
    syncLivePilots: () => null,
    startHeatRun: () => null,
    resolveHeatForLive: () => null,
    recordRaceProgress: () => {},
    // Null by default, which skips the checkered republish; a test that wants it returns a heat.
    recordRaceFinish: () => null,
    getPilot: () => null,
    getSession: () => null,
    ensureActiveEvent: () => null,
    getActiveSession: () => null,
    getStandings: () => ({ pilots: [] }),
    // No format, so the live board is the event-wide ranking.
    getBoardInputs: () => null,
    getMovementHeatId: (liveHeatId) => liveHeatId ?? null,
    getLastRaceRecap: () => null,
    getNextHeat: () => null,
    ...raceStoreOverrides,
  };
  const state = { getLatest: () => ({}), setLatest: () => {} };
  const adapter = createRaceFrameReplay({ replayPath: file, replayPollMs: 200, normalizedStore, raceStore, ws: { broadcast: () => {} }, state });
  return { adapter, normalizedStore, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

// Plays every line by taking the replay's interval callback, so a replay finishes synchronously.
function replay(lines, tickCount) {
  const realSetInterval = global.setInterval;
  const realClearInterval = global.clearInterval;
  let tickFn = null;
  global.setInterval = (fn) => {
    tickFn = fn;
    return 0;
  };
  global.clearInterval = () => {};
  const h = harness(lines);
  try {
    h.adapter.start(); // its first tick runs at once
    for (let i = 1; i < tickCount; i += 1) tickFn?.();
    return { state: h.normalizedStore.getState(), status: h.adapter.getStatus() };
  } finally {
    global.setInterval = realSetInterval;
    global.clearInterval = realClearInterval;
    h.cleanup();
  }
}

const pilotsOf = (state) => Object.keys(state.totalsByPilot).sort();

test("a capture-logger file replays without pre-processing", () => {
  const lines = [1, 2, 3].map((i) =>
    JSON.stringify({ index: i, timestamp: new Date(i * 1000).toISOString(), status: 200, ok: true, body: raceFrame([entrant(1, [30.0, 29.5].slice(0, i)), entrant(2, [31.0])]) })
  );
  assert.deepStrictEqual(pilotsOf(replay(lines, 4).state), ["1", "2"], "wrapped records make real pilots, not an empty board");
});

test("one unparseable line does not stall the whole replay", () => {
  const lines = [
    JSON.stringify({ ok: true, body: raceFrame([entrant(1, [30.0])]) }),
    '{"index":2,"body":{"race":{', // truncated, as a Ctrl+C'd capture ends
    JSON.stringify({ ok: true, body: raceFrame([entrant(1, [30.0]), entrant(2, [31.0])]) }),
  ];
  // Four ticks for three lines: enough to reach the end only if the bad line is passed over.
  assert.deepStrictEqual(pilotsOf(replay(lines, 4).state), ["1", "2"], "the line after the bad one is still reached");
});

test("a recorded HTTP error does not blank out the race", () => {
  const lines = [JSON.stringify({ ok: true, body: raceFrame([entrant(1, [30.0]), entrant(2, [31.0])]) }), JSON.stringify({ ok: false, status: 502, body: null })];
  assert.deepStrictEqual(pilotsOf(replay(lines, 3).state), ["1", "2"], "an error record is skipped, not a race with no pilots");
});

test("a file with nothing usable reports an error instead of going quietly stale", () => {
  const { status } = replay([JSON.stringify({ ok: false, status: 500, body: null }), "not json at all"], 3);
  assert.strictEqual(status.state, "error");
  assert.match(status.lastError, /No race frames in the replay file/);
});

test("the checkered flag republishes the next heat onto the normalized state", () => {
  // Driven into a real normalizedStore rather than a recording stub: `setState` merges, so a key
  // the replay never sends would keep its default and pass (docs/dev-notes.md).
  const nextHeat = { slot: "qualifying:6:2", label: "Heat 3", roundNumber: 6, pilots: [{ id: "11", name: "ALPHA" }], source: "order" };
  const h = harness([JSON.stringify(raceFrame([entrant(1, [])], { state: "finished" }))], {
    recordRaceFinish: () => ({ id: 9, sessionId: 4 }),
    getNextHeat: (sessionId) => (sessionId === 4 ? nextHeat : null),
  });
  try {
    h.adapter.start();
    assert.deepStrictEqual(h.normalizedStore.getState().derived.nextHeat, nextHeat);
  } finally {
    h.adapter.stop();
    h.cleanup();
  }
});

test("a finished heat with no session publishes no next heat rather than guessing", () => {
  const h = harness([JSON.stringify(raceFrame([entrant(1, [])], { state: "finished" }))], {
    recordRaceFinish: () => ({ id: 9, sessionId: null }),
    getNextHeat: () => ({ slot: "qualifying:1:0", label: "should not be read" }),
  });
  try {
    h.adapter.start();
    assert.strictEqual(h.normalizedStore.getState().derived.nextHeat, null);
  } finally {
    h.adapter.stop();
    h.cleanup();
  }
});

// --- A recorded event (skipped unless one is named) --------------------------------

// Recorded events live outside the repository: REPLAY_CAPTURE names one, an NDJSON file of race
// frames. Its assertions hold for any event: it replays, every pilot has totals, laps accumulate.
const CAPTURE = process.env.REPLAY_CAPTURE && fs.existsSync(process.env.REPLAY_CAPTURE) ? process.env.REPLAY_CAPTURE : null;

test("replays a recorded event end to end", { skip: !CAPTURE }, () => {
  const lines = fs.readFileSync(CAPTURE, "utf8").split(/\r?\n/).filter((l) => l.trim());
  const { state } = replay(lines, lines.length + 1);
  assert.ok(state.pilots.length > 0, `no pilots from ${CAPTURE}`);
  assert.strictEqual(Object.keys(state.totalsByPilot).length, state.pilots.length, "every pilot has totals, and none are left from earlier frames");
});
