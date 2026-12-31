const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, makePilots, testEvent } = require("./testHarness");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Profiles over HTTP (docs/design/timing-page.md, "Profiles"): made, chosen, renamed and deleted, with race control running on
// the virtual LapRF, whose levels they hold.

const event = testEvent(raceStore);
const profiles = async () => (await request(server).get("/api/timer-profiles")).body.data;
const make = (name) => request(server).post("/api/timer-profiles").send({ name });
const use = (id) => request(server).post(`/api/timer-profiles/${id}/use`);
const race = async () => (await request(server).get("/api/race-control")).body.data;
const listed = async () => (await request(server).get("/api/race-control/timers")).body.data;
const levelNow = async () => (await listed()).timers[0].setup.timerSlots[0].threshold;
const command = (kind) => request(server).post("/api/race-control/commands").send({ kind });
// Timer slot 1's default threshold saved, and timer slot 8 in use or not.
async function setLevel(threshold, eighthInUse = true) {
  const { setup } = (await listed()).timers[0];
  const timerSlots = setup.timerSlots.map((timerSlot, idx) => ({ ...timerSlot, ...(idx === 0 && { threshold }), ...(idx === 7 && { inUse: eighthInUse }) }));
  return request(server).put("/api/race-control/timer").send({ key: "virtual", timerSlots, receivers: setup.receivers });
}
const named = async (name) => (await profiles()).find((profile) => profile.name === name);

test("there is one profile to start with, and a new one is a copy of it that the event then uses", async () => {
  assert.deepStrictEqual((await profiles()).map(({ name, inUse, otherEvents }) => [name, inUse, otherEvents]), [["Default", true, []]]);
  const pilots = (await makePilots(server, ["Ace", "Bee"])).map(({ id }) => id);
  saveFormat(raceStore, event.id, handDrawnFormat(raceStore.listSessions(event.id)[0].id, [pilots], { rankingMode: "race_result", raceDistance: 3, countdown: "beeps" }));
  await request(server).post("/api/settings").send({ sourceEnabled: true, source: "race-control", raceControlTimers: [{ type: "virtual" }] });
  await setLevel(900, false);

  const made = await make(" Sports hall ");
  assert.deepStrictEqual(made.body.data.map(({ name, inUse }) => [name, inUse]), [["Default", false], ["Sports hall", true]]);
  assert.strictEqual(await levelNow(), 900, "a copy of the one in use");
  await setLevel(650, false);
  await use((await named("Default")).id);
  const { profile, timers } = await listed();
  assert.deepStrictEqual([profile, timers[0].setup.timerSlots[0].threshold], [(await named("Default")).id, 900], "a change to the copy isn't one to Default");
  assert.deepStrictEqual([timers[0].setup.timerSlots[7].inUse, timers[0].setup.timerSlots[0].background], [false, 843], "which timer slots are in use, and their backgrounds, stay with the event");
});

test("a race staged is staged again on the profile chosen, and says which it is, by its name now", async () => {
  await use((await named("Sports hall")).id);
  const staged = await race();
  assert.deepStrictEqual([staged.state, staged.thresholds[1].at(-1).value, staged.race.profile], ["staged", 650, "Sports hall"]);
  const { id } = await named("Sports hall");
  assert.strictEqual((await request(server).patch(`/api/timer-profiles/${id}`).send({ name: "Big hall" })).status, 200);
  assert.strictEqual((await race()).race.profile, "Big hall");
  const taken = await make("big HALL");
  assert.deepStrictEqual([taken.status, taken.body.error.code], [400, "DUPLICATE"]);
  assert.strictEqual((await use(9999)).status, 404);
});

test("the profile can't change while a race is counting down, and nothing is left of one that was to be made", async () => {
  await command("start");
  const refused = await use((await named("Default")).id);
  assert.deepStrictEqual([refused.status, refused.body.error.message], [409, "You can't change the profile while a race is counting down or being flown"]);
  assert.strictEqual((await make("Too late")).status, 409);
  assert.deepStrictEqual((await profiles()).map(({ name, inUse }) => [name, inUse]), [["Default", false], ["Big hall", true]]);
  await command("end");
  await request(server).post("/api/settings").send({ sourceEnabled: false });
});

test("a change to a profile's levels is one for every event on it; a copy of an event, and one using its timers, are on its profile, and a new event is on Default", async () => {
  const [copy, fresh] = [(await request(server).post(`/api/events/${event.id}/duplicate`)).body.data, raceStore.createEvent({ name: "Fresh" })];
  assert.deepStrictEqual((await named("Big hall")).otherEvents, [copy.name]);
  raceStore.setActiveEvent(copy.id);
  assert.strictEqual(await levelNow(), 650);
  await request(server).post("/api/settings").send({ sourceEnabled: true });
  await setLevel(700);
  await request(server).post("/api/settings").send({ sourceEnabled: false });
  raceStore.setActiveEvent(event.id);
  assert.strictEqual(await levelNow(), 700);

  raceStore.setActiveEvent(fresh.id);
  assert.strictEqual((await named("Default")).inUse, true);
  assert.deepStrictEqual((await named("Big hall")).otherEvents, [copy.name, event.name]);
  const laprf = raceStore.addTimer({ type: "laprf", address: "10.0.0.1" });
  raceStore.setEventTiming(copy.id, { ...raceStore.getEventTiming(copy.id), raceControlTimers: [{ id: laprf }] });
  await request(server).post("/api/race-control/timers/from-event").send({ eventId: copy.id });
  assert.strictEqual((await named("Big hall")).inUse, true);
});

test("deleting a profile asks which the events on it should use instead, and the one in use stays", async () => {
  const { id } = await named("Big hall");
  const inUse = await request(server).delete(`/api/timer-profiles/${id}`);
  assert.deepStrictEqual([inUse.status, inUse.body.error.code], [409, "IN_USE"]);
  const { id: other } = await named("Default");
  await use(other);
  const unsaid = await request(server).delete(`/api/timer-profiles/${id}`);
  assert.deepStrictEqual([unsaid.status, unsaid.body.error.code], [409, "IN_USE"]);
  assert.strictEqual((await request(server).delete(`/api/timer-profiles/${id}?instead=${id}`)).status, 400);
  const left = (await request(server).delete(`/api/timer-profiles/${id}?instead=${other}`)).body.data;
  assert.deepStrictEqual(left.map(({ name, inUse: used, otherEvents }) => [name, used, otherEvents.length]), [["Default", true, 2]]);
  assert.strictEqual(raceStore.getEventTiming(event.id).raceControlProfile, other);
});

test("a timer deleted from the list leaves no levels behind in any profile", async () => {
  const { id } = await named("Default");
  const timer = raceStore.addTimer({ type: "laprf", address: "10.0.0.2" });
  raceStore.saveLevels(id, `timer ${timer}`, { timerSlots: [], receivers: [] });
  raceStore.deleteTimer(timer);
  assert.ok(!(`timer ${timer}` in raceStore.getProfile(id).levels));
});
