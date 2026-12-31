const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("race-control-turns-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { saveFormat, sessionsFormat } = require("./formatFixture");

// Race control stages the races of sessions taking turns in one mixed order, with nobody changing the active session
// between them, and names them together when there is nothing left (docs/ideas/entrants.md, "Taking turns").

const event = testEvent(raceStore);
run("DELETE FROM sessions");
const PILOTS = { pro: [601, 602], sport: [603, 604], finals: [605, 606] };
const NAMES = { pro: "Pro Qualifying", sport: "Sport Qualifying", finals: "Finals" };
Object.values(PILOTS).flat().forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
const sessions = Object.keys(PILOTS).map((id, i) => {
  const { id: sessionId } = raceStore.createSession(event.id, { name: NAMES[id], orderNumber: i + 1, isActive: i === 0 });
  return { id, sessionId, heats: [PILOTS[id]], repeats: 2 };
});
saveFormat(raceStore, event.id, sessionsFormat(sessions, [{ sessions: ["pro", "sport"], by: "round" }]));

const START = Date.parse("2026-11-28T10:00:00Z");
const { source, store, clock } = scratchRaceControl(test, { raceStore, start: START });
const seated = () => source.raceControl().race?.seats.map((seat) => seat.pilotId) ?? null;

let flown = 0;
// The race of `id` in `round` run, by its result put in its slot.
function runRace(id, round) {
  flown += 1;
  const { sessionId } = sessions.find((s) => s.id === id);
  run("INSERT INTO heats (id, eventId, sessionId, heatNumber, label, finishedAt) VALUES (@heat, @eventId, @sessionId, @heat, 'run', CURRENT_TIMESTAMP)", { heat: 900 + flown, eventId: event.id, sessionId });
  raceStore.fillSlot(event.id, `${id}-group:${round}:0`, 900 + flown);
  clock.runUntil(START + flown * 1000);
  source.databaseChanged();
}

test("the next race is staged from whichever session's turn it is", () => {
  source.start();
  assert.deepStrictEqual(seated(), PILOTS.pro);
  assert.strictEqual(source.raceControl().upNext.sessionName, "Sport Qualifying", "and the one after it says whose it is");
  runRace("pro", 1);
  assert.deepStrictEqual(seated(), PILOTS.sport);
  runRace("sport", 1);
  assert.deepStrictEqual(seated(), PILOTS.pro);
});

test("both finished, they are named together and the next session is offered", () => {
  runRace("pro", 2);
  runRace("sport", 2);
  const { problem, nextSession } = store.getState().raceControl;
  assert.deepStrictEqual([problem, nextSession?.name], ["Pro and Sport Qualifying have no races left to run.", "Finals"]);
});

test("the race bar offers sessions that take turns under one name", () => {
  raceStore.setActiveSession(sessions[2].sessionId);
  run("DELETE FROM slot_races");
  source.databaseChanged();
  assert.strictEqual(store.getState().raceControl.nextSession.name, "Pro and Sport Qualifying");
});
