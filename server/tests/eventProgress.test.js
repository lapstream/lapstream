const test = require("node:test");
const assert = require("node:assert");
const { createEventProgress } = require("../services/eventProgress");

// A slot of the running order as formatEngine/schedule.js makes it.
const slot = (frame, group, round, code, state, extra = {}) => ({ frame, group, round, code, state, roundName: `Round ${round}`, label: `R${round}`, open: false, ...extra });

// The progress summary over a stand-in store: `frames` and `slots` as the format's evaluation
// gives them, `stops` per frame, `groups` the format's ranking groups, and the pilots' totals.
function progressOf({ frames, slots, stops = {}, groups = {}, totals = {}, evaluation = true }) {
  const raceStore = {
    resolveEventId: () => 1,
    evaluateEventFormat: () => (evaluation ? { graph: { frames, nodes: groups }, order: { slots }, state: { stops } } : null),
    listSessions: () => frames.map((f) => ({ id: f.sessionId, name: f.name })),
  };
  const normalizedStore = { getState: () => ({ standings: { totalsByPilot: totals } }) };
  return createEventProgress({ raceStore, normalizedStore }).summary();
}

const QUALIFYING = { id: "q", sessionId: 1, name: "Qualifying" };
const FINALS = { id: "f", sessionId: 2, name: "Finals" };

test("an open session counts races a round, never a total, and its rounds so far are its rows", () => {
  const open = (round, code, state) => slot("q", "g", round, code, state, { open: true });
  const summary = progressOf({
    frames: [QUALIFYING],
    slots: [open(1, "H1", "done"), open(1, "H2", "done"), open(1, "H3", "done"), open(2, "H1", "done"), open(2, "H2", "next"), open(2, "H3", "ready")],
    totals: { 1: { laps: 12 }, 2: { laps: 9 }, 3: {} },
  });
  assert.deepStrictEqual(summary, {
    phase: "racing",
    racesRun: 4,
    lapsFlown: 21,
    sessions: [
      {
        name: "Qualifying",
        open: true,
        shape: "3 races a round, until it is stopped",
        run: 4,
        state: "now",
        rows: [
          { label: "Round 1", races: [{ code: "H1", state: "run" }, { code: "H2", state: "run" }, { code: "H3", state: "run" }] },
          { label: "Round 2", races: [{ code: "H1", state: "run" }, { code: "H2", state: "next" }, { code: "H3", state: "todo" }] },
        ],
      },
    ],
  });
});

test("a stopped session says where it stopped, and leaves out the races it won't run", () => {
  const open = (round, code, state) => slot("q", "g", round, code, state, { open: true });
  const [session] = progressOf({ frames: [QUALIFYING], slots: [open(1, "H1", "done"), open(1, "H2", "done"), open(2, "H1", "unused"), open(2, "H2", "unused")], stops: { q: { round: 1 } } }).sessions;
  assert.strictEqual(session.shape, "2 races a round, stopped after round 1");
  assert.strictEqual(session.state, "done");
  assert.strictEqual(session.rows.length, 1);
});

test("a fixed session counts its races, those only run if needed, and a final run until someone has won", () => {
  const bracket = [slot("f", "w", 1, "W1", "ready"), slot("f", "w", 1, "W2", "wait"), slot("f", "gf", 2, "GF2", "if-needed"), slot("f", "x", 1, "X1", "not-needed")];
  const [maybe] = progressOf({ frames: [FINALS], slots: bracket, groups: { w: { repeats: 1 }, gf: { repeats: 2 } } }).sessions;
  assert.strictEqual(maybe.shape, "2 races, and up to 1 more if needed");
  assert.strictEqual(maybe.state, "todo");
  assert.deepStrictEqual(maybe.rows.map((r) => r.races.map((race) => race.state)), [["todo", "todo"], ["maybe"]]);

  const [won] = progressOf({ frames: [FINALS], slots: [slot("f", "a", 1, "A1", "ready")], groups: { a: { repeats: "untilWon" } } }).sessions;
  assert.strictEqual(won.shape, "1 race or more: the final runs until someone has won");
});

test("racing starts once a race has run; with no format there is nothing to show", () => {
  const before = progressOf({ frames: [QUALIFYING, FINALS], slots: [slot("q", "g", 1, "H1", "next"), slot("f", "a", 1, "A", "wait")] });
  assert.deepStrictEqual([before.phase, before.racesRun, before.sessions.map((s) => s.state)], ["setup", 0, ["now", "todo"]]);
  assert.deepStrictEqual(progressOf({ frames: [], slots: [], evaluation: false }), { phase: "setup", sessions: [], racesRun: 0, lapsFlown: 0 });
});
