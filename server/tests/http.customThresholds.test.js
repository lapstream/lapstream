const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { handDrawnFormat, saveFormat } = require("./formatFixture");
const { bootServer, makePilots, testEvent } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Custom thresholds over HTTP (docs/design/timing-page.md, "Custom thresholds"): kept in the event's profile, listed on the Timing
// page, and turned on and off and removed there, with race control running and with it stopped.

const event = testEvent(raceStore);
const list = async () => (await request(server).get("/api/custom-thresholds")).body.data;
const race = async () => (await request(server).get("/api/race-control")).body.data;
const send = (pilotId, value) => request(server).post("/api/race-control/commands").send({ kind: "threshold", pilotId, value });
const run = (sourceEnabled) => request(server).post("/api/settings").send({ sourceEnabled, source: "race-control", raceControlTimers: [{ type: "virtual" }] });
const nowOn = async (timerSlot) => (await race()).thresholds[timerSlot].at(-1).value;
let pilots;

test("a threshold sent is listed in the profile, by the pilot's name and how far from the default it is", async () => {
  pilots = (await makePilots(server, ["Cee", "Ace", "Bee"])).map(({ id }) => id);
  saveFormat(raceStore, event.id, handDrawnFormat(raceStore.listSessions(event.id)[0].id, [pilots], { rankingMode: "race_result", raceDistance: 3 }));
  await run(true);
  assert.deepStrictEqual(await list(), { pilots: [], alike: null, approximateOn: [] });
  assert.strictEqual((await send(pilots[0], 640)).status, 200);
  await send(pilots[1], 1000);
  const { pilots: listed } = await list();
  assert.deepStrictEqual(listed.map(({ pilotId, percent, on }) => [pilotId, percent, on]), [[pilots[1], 25, true], [pilots[0], -20, true]]);
  const refused = await send(pilots[0], 399);
  assert.deepStrictEqual([refused.status, refused.body.error.message], [409, "This threshold has to be a whole number from 400 to 3000"]);
});

test("turned off and on it keeps its number, and the timer follows at once", async () => {
  const turn = (on) => request(server).patch(`/api/custom-thresholds/${pilots[0]}`).send({ on });
  assert.strictEqual((await turn(false)).body.data.pilots[1].on, false);
  assert.strictEqual(await nowOn(1), 800);
  await turn(true);
  assert.strictEqual(await nowOn(1), 640);
  assert.strictEqual((await turn("yes")).status, 400);
  assert.strictEqual((await request(server).patch(`/api/custom-thresholds/${pilots[2]}`).send({ on: true })).status, 404);
});

test("a new profile has a copy of them, and each profile keeps its own", async () => {
  const { body } = await request(server).post("/api/timer-profiles").send({ name: "Sports hall" });
  assert.deepStrictEqual(body.data.map(({ customThresholds }) => customThresholds), [2, 2]);
  await request(server).delete(`/api/custom-thresholds/${pilots[0]}`);
  assert.strictEqual(await nowOn(1), 800);
  await request(server).post(`/api/timer-profiles/${body.data[0].id}/use`);
  assert.strictEqual(await nowOn(1), 640, "back on the profile it was sent in");
});

test("three much the same say the default is probably wrong, and one off isn't among them", async () => {
  await send(pilots[1], 620);
  await send(pilots[2], 660);
  assert.strictEqual((await list()).alike, "below");
  await request(server).patch(`/api/custom-thresholds/${pilots[2]}`).send({ on: false });
  assert.strictEqual((await list()).alike, null);
});

test("with race control stopped they are still listed and changed, and say which timers' backgrounds they are guessing at", async () => {
  await run(false);
  const fpvgate = raceStore.addTimer({ type: "fpvgate", address: "192.168.7.1" });
  await request(server).post("/api/settings").send({ raceControlTimers: [{ type: "virtual" }, { id: fpvgate }] });
  assert.deepStrictEqual((await list()).approximateOn, [raceStore.getTimer(fpvgate).name]);
  const { body } = await request(server).delete(`/api/custom-thresholds/${pilots[1]}`);
  assert.deepStrictEqual(body.data.pilots.map(({ pilotId }) => pilotId).sort(), [pilots[0], pilots[2]].sort());

  const [{ id: gone }] = await makePilots(server, ["Dee"]);
  raceStore.saveCustomThreshold((await request(server).get("/api/timer-profiles")).body.data.find(({ inUse }) => inUse).id, gone, { ofDefault: 0.7, on: true });
  assert.strictEqual((await list()).pilots.length, 3);
  raceStore.deletePilot(gone);
  assert.strictEqual((await list()).pilots.length, 2, "a pilot deleted takes theirs with them");
});
