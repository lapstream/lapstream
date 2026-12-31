const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");

const { raceStore } = scratchStore("timer-identity-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { timerIdentity, virtualInProcess } = require("../services/timing/timers");
const { createFpvgateReader } = require("../services/fpvgate/driver");

// The ID an FPVGate gives itself in its hello: its name the first time, and how a different one is noticed.

testEvent(raceStore);

const add = (name) => raceStore.getTimer(raceStore.addTimer({ type: "fpvgate", address: "192.168.7.1", ...(name && { name }) }));

// Race control started on `timer`, one of your timers, with the FPVGate `gateId` answering at its address.
// Returns the race bar's timer.
function answeredBy(timer, gateId) {
  const makeTimer = (options) => {
    createFpvgateReader(options).message({ type: "hello", bootId: 1, us: 0, gateId });
    return virtualInProcess(options);
  };
  const { source, store } = scratchRaceControl(test, { raceStore, start: Date.parse("2026-12-26T10:00:00Z"), makeTimer, timerIdentity: timerIdentity(timer, raceStore) });
  source.start();
  const { timer: shown } = store.getState().raceControl;
  source.stop();
  return shown;
}

test("a timer nobody has named takes its own ID as its name when it first connects, and a typed name stays", () => {
  const [unnamed, named] = [add(), add("Club FPVGate")];
  assert.deepStrictEqual([answeredBy(unnamed, "gate-7a3c").name, raceStore.getTimer(unnamed.id).reportedId], ["gate-7a3c", "gate-7a3c"]);
  assert.deepStrictEqual([answeredBy(named, "gate-c08e").name, raceStore.getTimer(named.id).reportedId], ["Club FPVGate", "gate-c08e"]);

  raceStore.nameTimer(unnamed.id, "Spare FPVGate");
  const shown = answeredBy(raceStore.getTimer(unnamed.id), "gate-7a3c");
  assert.deepStrictEqual([shown.name, shown.other], ["Spare FPVGate", null], "the same one, whatever it is called");
});

test("another timer answering is named, if it is one of yours, and nothing is changed", () => {
  const club = raceStore.listTimers().find(({ name }) => name === "Club FPVGate");
  assert.deepStrictEqual(answeredBy(club, "gate-7a3c").other, { reportedId: "gate-7a3c", name: "Spare FPVGate" });
  assert.deepStrictEqual(answeredBy(club, "gate-ffff").other, { reportedId: "gate-ffff", name: null });
  assert.deepStrictEqual(raceStore.getTimer(club.id), club);

  const fresh = add();
  assert.deepStrictEqual(answeredBy(fresh, "gate-7a3c").other.name, "Spare FPVGate", "one never connected doesn't take another's ID");
  assert.deepStrictEqual(raceStore.getTimer(fresh.id), fresh);
});
