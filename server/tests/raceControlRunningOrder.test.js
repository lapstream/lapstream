const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("race-control-running-order-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { byHand, enteredOf, handDrawnFormat } = require("./formatFixture");

// A race staged and not yet run follows the running order: when its session is stopped, or
// another session is made active, it comes down, and whatever is next is staged in its place.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Qualifying', 1, 1)", { eventId: event.id });
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (2, @eventId, 'Finals', 2, 0)", { eventId: event.id });
const QUALIFIERS = [501, 502];
const FINALISTS = [503, 504];
[...QUALIFIERS, ...FINALISTS].forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));

// Each session's own hand-drawn group, open-ended, its node ids suffixed so the two can share one
// format.
const RULES = { rankingMode: "consecutive", raceDistance: null, scoringLaps: 3, repeats: "open", countdown: "beeps", channelsMhz: [5658, 5732] };
function sessionFormat(sessionId, pilots, suffix) {
  const format = handDrawnFormat(sessionId, [pilots], RULES);
  const id = (nodeId) => `${nodeId}${suffix}`;
  const nodes = Object.fromEntries(
    Object.values(format.nodes).map((node) => {
      const ins = Object.fromEntries(Object.entries(node.ins).map(([port, refs]) => [port, refs.map((ref) => ({ ...ref, node: id(ref.node) }))]));
      return [id(node.id), { ...node, id: id(node.id), ins }];
    })
  );
  const frames = format.frames.map((frame) => ({ ...frame, id: id(frame.id), nodes: frame.nodes.map(id), running: { ...frame.running, sequence: frame.running.sequence.map(id) } }));
  return { nodes, frames };
}
const qualifying = sessionFormat(1, QUALIFIERS, "Q");
const finals = sessionFormat(2, FINALISTS, "F");
finals.nodes.boardF.name = "finals";
raceStore.saveEntered(event.id, enteredOf([...QUALIFIERS, ...FINALISTS]));
raceStore.saveHandChanges(event.id, { drawQ: byHand({ L1: QUALIFIERS }), drawF: byHand({ L1: FINALISTS }) });
raceStore.saveFormatVersion(event.id, { version: 1, nodes: { ...qualifying.nodes, ...finals.nodes }, frames: [...qualifying.frames, ...finals.frames] });

const START = Date.parse("2026-11-28T10:00:00Z");
const { source, store, clock } = scratchRaceControl(test, { raceStore, start: START });
const status = () => source.raceControl();
const staged = () => [status().state, status().race?.seats.map((seat) => seat.pilotId) ?? null];

test("the active session's next race is staged", () => {
  source.start();
  assert.deepStrictEqual(staged(), ["staged", QUALIFIERS]);
});

test("its session stopped, the race staged comes down, and the race bar offers the session the next race is in", () => {
  clock.runUntil(START + 1000);
  raceStore.setSessionStop(1, { round: 0, mode: "round" });
  source.databaseChanged();
  assert.deepStrictEqual(staged(), ["idle", null]);
  const bar = store.getState().raceControl;
  assert.deepStrictEqual([bar.problem, bar.nextSession], ["Qualifying has no races left to run.", { id: 2, name: "Finals" }]);
  assert.deepStrictEqual([source.getStatus().state, source.getStatus().lastError], ["idle", null], "a session that has finished isn't a fault");
  assert.throws(() => source.command({ kind: "start" }), /only once staged/, "nothing is left to start");
});

test("another session made active, its next race is staged", () => {
  clock.runUntil(START + 2000);
  raceStore.setActiveSession(2);
  source.databaseChanged();
  assert.deepStrictEqual(staged(), ["staged", FINALISTS]);
  assert.deepStrictEqual([store.getState().raceControl.problem, store.getState().raceControl.nextSession], [null, null]);
});

test("a session made active while the one before still has races is told where the next race is", () => {
  clock.runUntil(START + 2500);
  raceStore.setSessionStop(1, null);
  source.databaseChanged();
  const bar = store.getState().raceControl;
  assert.deepStrictEqual([bar.problem, bar.nextSession], ["The next race, R1 L1, is in Qualifying.", { id: 1, name: "Qualifying" }]);
});

test("made active again with its race still to run, the first session's race takes the place of the one staged", () => {
  clock.runUntil(START + 3000);
  raceStore.setSessionStop(1, null);
  raceStore.setActiveSession(1);
  source.databaseChanged();
  assert.deepStrictEqual(staged(), ["staged", QUALIFIERS]);
  source.stop();
});
