const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, testEvent } = require("./testHarness");
const { keptByEvent, levelsIn } = require("../services/timing/timerSetup");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Your timers over HTTP: added with the settings that choose one, then named, moved and deleted.

const event = testEvent(raceStore);
const choose = async (raceControlTimers, fields = {}) => request(server).post("/api/settings").send({ source: "race-control", raceControlTimers, ...fields });
const yours = async () => (await request(server).get("/api/timers")).body.data;
const change = (id, fields) => request(server).patch(`/api/timers/${id}`).send(fields);
const listed = async () => (await request(server).get("/api/race-control/timers")).body.data.timers;

test("a new timer has its type and the next number until it is given a name, and every event has it to choose", async () => {
  assert.deepStrictEqual((await yours()).types.fpvgate, { nextName: "FPVGate 1", givesId: true });
  const chosen = (await choose([{ type: "fpvgate", address: "192.168.7.1" }, { type: "laprf", address: "192.168.1.10", name: " Club LapRF " }])).body.data.raceControlTimers;
  assert.deepStrictEqual(chosen.map(({ name, nameTyped }) => [name, nameTyped]), [["FPVGate 1", false], ["Club LapRF", true]]);
  assert.strictEqual((await yours()).types.fpvgate.nextName, "FPVGate 2");

  const other = raceStore.createEvent({ name: "Away", isActive: true });
  const [, laprf] = chosen;
  assert.strictEqual((await choose([{ id: laprf.id }])).status, 200);
  assert.deepStrictEqual((await yours()).timers.map(({ name, events }) => [name, events]), [["Club LapRF", ["Away", event.name]], ["FPVGate 1", [event.name]]]);

  const refused = await choose([{ type: "laprf", address: "10.0.0.8", name: "club laprf" }]);
  assert.deepStrictEqual([refused.status, refused.body.error.message], [400, "There's already a timer called club laprf."]);
  raceStore.setActiveEvent(event.id);
  raceStore.deleteEvent(other.id);
});

test("a timer keeps its setup when its address or its name changes", async () => {
  const [fpvgate] = (await listed());
  raceStore.setEventTiming(event.id, { ...raceStore.getEventTiming(event.id), raceControlTimerSetups: { [fpvgate.key]: keptByEvent(fpvgate.setup) } });
  raceStore.saveLevels(raceStore.listProfiles()[0].id, fpvgate.key, { ...levelsIn(fpvgate.setup), exitBelowPercent: 17 });
  assert.strictEqual((await change(fpvgate.id, { address: "http://192.168.1.44/" })).body.data.address, "192.168.1.44");
  assert.strictEqual((await change(fpvgate.id, { name: "Start gate" })).status, 200);
  const [now] = await listed();
  assert.deepStrictEqual([now.key, now.name, now.address, now.setup.exitBelowPercent], [fpvgate.key, "Start gate", "192.168.1.44", 17]);

  const twice = await change(fpvgate.id, { name: "Club LapRF" });
  assert.deepStrictEqual([twice.status, twice.body.error.code], [400, "DUPLICATE"]);
  assert.strictEqual((await change(fpvgate.id, { address: " " })).status, 400);
  assert.strictEqual((await change(9999, { name: "Nobody's" })).status, 404);
});

test("while the timing runs a timer can be named, which the race bar shows at once, but not moved", async () => {
  const [laprf] = (await yours()).timers;
  assert.strictEqual((await choose([{ id: laprf.id }], { sourceEnabled: true })).status, 200);
  try {
    const bar = async () => (await request(server).get("/api/feed")).body.data.raceControl.timer;
    assert.strictEqual((await bar()).name, "Club LapRF");
    assert.strictEqual((await change(laprf.id, { name: "Old faithful" })).status, 200);
    assert.strictEqual((await bar()).name, "Old faithful");
    const moved = await change(laprf.id, { address: "10.0.0.2" });
    assert.deepStrictEqual([moved.status, moved.body.error.code], [409, "SOURCE_RUNNING"]);
  } finally {
    await request(server).post("/api/settings").send({ sourceEnabled: false });
  }
});

test("a timer at an event can't be deleted; one at none goes, with the setups events kept of it", async () => {
  const [laprf, fpvgate] = ["Old faithful", "Start gate"].map((name) => raceStore.listTimers().find((timer) => timer.name === name));
  const remove = (id) => request(server).delete(`/api/timers/${id}`);
  const refused = await remove(laprf.id);
  assert.deepStrictEqual([refused.status, refused.body.error.message], [409, `Old faithful is used at ${event.name}. Remove it there before deleting it.`]);
  assert.ok(`timer ${fpvgate.id}` in raceStore.getEventTiming(event.id).raceControlTimerSetups);
  assert.strictEqual((await remove(fpvgate.id)).status, 200);
  assert.deepStrictEqual((await yours()).timers.map(({ name }) => name), ["Old faithful"]);
  assert.ok(!(`timer ${fpvgate.id}` in raceStore.getEventTiming(event.id).raceControlTimerSetups));
});
