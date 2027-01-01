const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, testEvent } = require("./testHarness");
const { startWledStandIn } = require("./wledStandIn");
const { drawFor } = require("./tracedTrack");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { MOMENTS, STARTER_LOOK } = require("../shared/looks.mjs");

const api = (method, path, body) => request(server)[method](path).send(body);

test("a light is added by its address, placed, and taken out again", async (t) => {
  const light = await startWledStandIn({ name: "Tunnel", leds: 240 });
  t.after(() => light.stop());
  let res = await api("post", "/api/lights", { address: light.address });
  assert.strictEqual(res.status, 200);
  const { heardAtMs: _, answering, ...listed } = res.body.data.lights[0];
  assert.deepStrictEqual(listed, { id: light.id, name: "Tunnel", address: light.address, leds: 240, place: "course", at: null });
  assert.notStrictEqual(answering, false);

  res = await api("put", `/api/lights/${light.id}`, { place: "stands" });
  assert.strictEqual(res.body.data.lights[0].place, "stands");
  assert.strictEqual((await api("put", `/api/lights/${light.id}`, { place: "roof" })).status, 400);
  assert.strictEqual((await api("put", "/api/lights/nobody", { place: null })).status, 404);

  testEvent(raceStore);
  const readyLine = async () => (await api("get", "/api/readiness")).body.data.ready.find(({ key }) => key === "lights");
  assert.strictEqual((await readyLine()).page, "lights");
  res = await api("delete", `/api/lights/${light.id}`);
  assert.deepStrictEqual(res.body.data.lights, []);
  assert.strictEqual(await readyLine(), undefined, "nothing about lights where there are none");
  assert.strictEqual((await api("post", "/api/lights", { address: "127.0.0.1:1" })).status, 400);
});

test("an event keeps its own look, a copy of a saved one", async () => {
  const { id } = testEvent(raceStore);
  let look = (await api("get", `/api/events/${id}/look`)).body.data;
  assert.deepStrictEqual(look, STARTER_LOOK);
  const saved = (await api("get", "/api/saved-looks")).body.data;
  const { id: _, ...starter } = saved.find(({ name }) => name === look.name);
  assert.deepStrictEqual(starter, look, "the starter is one of those saved");
  saved.forEach(({ moments }) => assert.deepStrictEqual(Object.keys(moments), MOMENTS));

  const racing = { effect: "chase", colour: "#ff0000", to: "#0000ff", speed: 80 };
  look = { ...look, leader: "off", moments: { ...look.moments, racing } };
  assert.deepStrictEqual((await api("put", `/api/events/${id}/look`, look)).body.data, look);
  assert.notDeepStrictEqual(raceStore.listSavedLooks().find(({ name }) => name === look.name).moments, look.moments);

  assert.strictEqual((await api("post", "/api/saved-looks", { eventId: id, name: "club NIGHT" })).body.error.code, "DUPLICATE");
  const res = await api("post", "/api/saved-looks", { eventId: id, name: "Finals" });
  assert.deepStrictEqual(res.body.data.looks.find((each) => each.id === res.body.data.id), { ...look, id: res.body.data.id, name: "Finals" });
  assert.strictEqual(raceStore.getEventLook(id).name, "Finals");
  assert.deepStrictEqual(raceStore.getEventLook(raceStore.duplicateEvent(id).id), { ...look, name: "Finals" });

  assert.strictEqual((await api("put", `/api/saved-looks/${res.body.data.id}`, { name: "Final" })).status, 200);
  assert.strictEqual((await api("delete", `/api/saved-looks/${res.body.data.id}`)).status, 200);
  assert.strictEqual((await api("delete", `/api/saved-looks/${res.body.data.id}`)).status, 404);
  assert.strictEqual(raceStore.getEventLook(id).name, "Finals", "the event's own is untouched");
});

// A course of a gate two high, a flag and a control point, saved for an event of its own.
function eventWithGates() {
  const { id } = raceStore.createEvent({ name: "Gated" });
  const obstacle = (key, over) => ({ id: key, kind: "gate", name: "", orientation: 0, high: 1, raised: 0, ...over });
  const obstacles = [obstacle("tower", { at: [0.2, 0.5], high: 2 }), obstacle("flag", { at: [0.8, 0.5], kind: "flag" })];
  const pass = (key, level = 1) => ({ obstacle: key, level, flown: "through" });
  drawFor(raceStore, id, { course: [pass("tower"), { controlPoint: [0.5, 0.1] }, { ...pass("flag"), flown: "clockwise" }, pass("tower", 2)], obstacles, loneTimingPoints: [], aspect: 1, size: null });
  return id;
}

test("each event has its own gates for the lights, one light on each, and a spare can take one over", async (t) => {
  const lights = await Promise.all(["a1", "a2", "a3"].map((end) => startWledStandIn({ mac: `0000000000${end}` })));
  t.after(() => Promise.all(lights.map((light) => light.stop())));
  const [first, second, spare] = lights;
  const id = eventWithGates();
  const other = raceStore.createEvent({ name: "Another" }).id;
  for (const { address } of [first, second]) await api("post", "/api/lights", { address });
  const put = (light, body, event = id) => api("put", `/api/lights/${light.id}?event=${event}`, body);
  const where = async (event = id) => Object.fromEntries((await api("get", `/api/lights?event=${event}`)).body.data.lights.map(({ id: light, place, at }) => [light.slice(-2), at ? `${at.obstacle} ${at.level}` : place]));

  await put(first, { place: "course", at: { obstacle: "tower", level: 2 } });
  await put(second, { place: "course", at: { obstacle: "tower", level: 2 } });
  assert.deepStrictEqual(await where(), { a1: "course", a2: "tower 2" }, "the latest one put there has it");
  assert.deepStrictEqual(await where(other), { a1: "course", a2: "course" });
  for (const body of [{ place: "course", at: { obstacle: "tower", level: 3 } }, { place: "course", at: { obstacle: "gone", level: 1 } }, { place: "floor", at: { obstacle: "flag", level: 1 } }]) {
    assert.strictEqual((await put(first, body)).status, 400, JSON.stringify(body));
  }
  assert.strictEqual((await put(first, { place: "course", at: { obstacle: "flag", level: 1 } }, other)).status, 400, "another event's gate");

  const replace = (body) => api("post", `/api/lights/${second.id}/replace?event=${id}`, body);
  assert.strictEqual((await replace({ by: second.id })).status, 400);
  assert.strictEqual((await replace({ by: "nobody" })).status, 404);
  assert.strictEqual((await replace({ address: spare.address })).status, 200);
  assert.deepStrictEqual(await where(), { a1: "course", a2: null, a3: "tower 2" });
  assert.deepStrictEqual(await where(raceStore.duplicateEvent(id).id), await where(), "a copy of the event has them on the same gates");

  await put(spare, { place: "stands" });
  assert.deepStrictEqual(await where(), { a1: "course", a2: null, a3: "stands" });
  for (const light of lights) await api("delete", `/api/lights/${light.id}`);
});

test("a dive gate has a second place for a light only with a side it has to be flown through", async (t) => {
  const light = await startWledStandIn({ mac: "0000000000d1" });
  t.after(() => light.stop());
  await api("post", "/api/lights", { address: light.address });
  const { id } = raceStore.createEvent({ name: "Diving" });
  const statusWith = async (over) => {
    const obstacles = [{ id: "dive", kind: "dive", name: "", at: [0.5, 0.5], orientation: 0, high: 1, raised: 0, ...over }];
    drawFor(raceStore, id, { course: [{ obstacle: "dive", level: 1, flown: "down" }, { controlPoint: [0.5, 0.1] }], obstacles, loneTimingPoints: [], aspect: 1, size: null });
    return (await api("put", `/api/lights/${light.id}?event=${id}`, { place: "course", at: { obstacle: "dive", level: 2 } })).status;
  };
  assert.deepStrictEqual([await statusWith({}), await statusWith({ side: 0 })], [400, 200]);
  await api("delete", `/api/lights/${light.id}`);
});

test("a look refuses what no light can play", async () => {
  const { id } = testEvent(raceStore);
  const put = (changes, over = {}) => api("put", `/api/events/${id}/look`, { ...STARTER_LOOK, ...over, moments: { ...STARTER_LOOK.moments, racing: { ...STARTER_LOOK.moments.racing, ...changes } } });
  const refused = { "an effect there isn't": { effect: "strobe" }, "a colour by name": { colour: "red" }, "a speed past the end": { speed: 101 }, "half a speed": { speed: 1.5 } };
  for (const [what, changes] of Object.entries(refused)) assert.strictEqual((await put(changes)).status, 400, what);
  assert.strictEqual((await put({}, { name: " " })).status, 400);
  assert.strictEqual((await put({}, { leader: "sometimes" })).status, 400);
  assert.strictEqual((await api("put", `/api/events/${id}/look`, { name: "Short", moments: {} })).status, 400);
  assert.strictEqual((await put({})).status, 200);
  assert.strictEqual((await api("put", "/api/events/999999/look", STARTER_LOOK)).status, 404);
  assert.strictEqual((await api("put", `/api/lights/preview?event=${id}`, { moment: "lunch" })).status, 400);
});

test("the lights are the admin's", async () => {
  const open = (method, path) => request(server)[method](path).set("Cookie", "rd_session=nobody");
  for (const [method, path] of [["get", "/api/lights"], ["post", "/api/lights/search"], ["put", "/api/events/1/look"], ["get", "/api/saved-looks"]]) assert.strictEqual((await open(method, path)).status, 401, path);
});
