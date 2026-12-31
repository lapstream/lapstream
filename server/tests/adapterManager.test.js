const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");

const { raceStore } = scratchStore("adapter-manager-");
const createAdapterManager = require("../services/adapterManager");
const { createStore } = require("../services/normalizedStore");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

// A race for the mock to run: an event whose format draws one line-up of two pilots.
function seedRace() {
  const event = raceStore.createEvent({ name: "Adapter manager", isActive: true });
  raceStore.setActiveEvent(event.id);
  const session = raceStore.createSession(event.id, { name: "Qualifying" });
  raceStore.setActiveSession(session.id);
  const pilots = ["Alpha", "Bravo"].map((nickname) => raceStore.createPilot({ name: nickname, nickname }).id);
  saveFormat(raceStore, event.id, handDrawnFormat(session.id, [pilots]));
}

function createMocks() {
  return {
    normalizedStore: createStore(),
    raceStore: {},
    ws: { broadcast: () => {} },
    state: { setLatest: () => {}, getLatest: () => null },
  };
}

test("adapter manager returns error status for unknown adapters", async () => {
  const mgr = createAdapterManager({ ...createMocks() });
  await mgr.start("unknown-adapter");
  const current = mgr.getCurrent();
  assert.strictEqual(current.type, "unknown-adapter");
  assert.strictEqual(current.status.state, "error");
});

test("adapter manager can stop current adapter", async () => {
  const mgr = createAdapterManager({ ...createMocks() });
  await mgr.start("unknown-adapter");
  await mgr.stop();
  const current = mgr.getCurrent();
  assert.strictEqual(current.type, null);
  assert.strictEqual(current.status.state, "idle");
});

// The reset inside start()/stop() wipes the source's state and puts back what the server owns
// (`baseState`) in the same change. Put back as a later update, it failed twice: a recording
// missed its first race because event.judgingEnabled read false (11 Sep 2026), and flagged
// incidents vanished from the judge panel (12 Sep). Listeners also saw the store empty.
const fromDatabase = () => [{ event: { judgingEnabled: true, name: "From the database" } }];

// Every state the store hands its listeners, in order.
function recordChanges(store) {
  const seen = [];
  store.subscribe((state) => seen.push(state));
  return seen;
}

test("start() resets to the base state, tagged with the source, in one change", async () => {
  const mocks = createMocks();
  mocks.normalizedStore.setState({ event: { name: "Before" }, raceFlags: { state: "racing" } });
  const seen = recordChanges(mocks.normalizedStore);
  const mgr = createAdapterManager({ ...mocks, baseState: fromDatabase });
  await mgr.start("unknown-adapter");
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].event.name, "From the database");
  assert.strictEqual(seen[0].event.judgingEnabled, true);
  assert.strictEqual(seen[0].source.id, "unknown-adapter");
  assert.strictEqual(seen[0].raceFlags.state, "idle", "the source's state is wiped");
});

test("stop() resets to the base state in one change", async () => {
  const mocks = createMocks();
  const mgr = createAdapterManager({ ...mocks, baseState: fromDatabase });
  await mgr.start("unknown-adapter");
  const seen = recordChanges(mocks.normalizedStore);
  await mgr.stop();
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].event.name, "From the database");
  assert.strictEqual(seen[0].source.id, null);
});

test("the base state is in place before the adapter's first tick", async () => {
  seedRace();
  const mocks = createMocks();
  const seen = recordChanges(mocks.normalizedStore);
  const mgr = createAdapterManager({ ...mocks, raceStore, baseState: fromDatabase });
  // The mock ticks synchronously as it starts, as a race-frame source can.
  await mgr.start("mock", { mockUpdateMs: 60000 });
  assert.strictEqual(mocks.normalizedStore.getState().raceFlags.state, "racing", "the mock is racing");
  await mgr.stop();
  assert.ok(seen.length > 2, "the reset, then the mock's frames");
  seen.forEach((state, i) => assert.strictEqual(state.event.judgingEnabled, true, `change ${i}`));
});

test("pause() does not reset the store", async () => {
  const mocks = createMocks();
  let builds = 0;
  const baseState = () => {
    builds += 1;
    return fromDatabase();
  };
  const mgr = createAdapterManager({ ...mocks, baseState });
  await mgr.start("unknown-adapter");
  await mgr.pause();
  assert.strictEqual(builds, 1, "only start() reset");
  assert.strictEqual(mocks.normalizedStore.getState().source.id, "unknown-adapter");
});

// Every settings save applies the source. Race control holds the race it is running, so a save
// that changes nothing about the source (a recording setting, say) mustn't restart it.
test("apply() leaves a source running as the settings say alone, and restarts one that changed", async () => {
  const mocks = createMocks();
  let builds = 0;
  const baseState = () => {
    builds += 1;
    return fromDatabase();
  };
  const mgr = createAdapterManager({ ...mocks, baseState });
  await mgr.apply("unknown-adapter", { mockSeed: 1 });
  await mgr.apply("unknown-adapter", { mockSeed: 1 });
  assert.strictEqual(builds, 1, "the second save changed nothing");
  await mgr.apply("unknown-adapter", { mockSeed: 2 });
  assert.strictEqual(builds, 2, "a changed option restarts it");
  await mgr.pause();
  await mgr.apply("unknown-adapter", { mockSeed: 2 });
  assert.strictEqual(builds, 3, "a paused source starts again");
});
