const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, testEvent } = require("./testHarness");
const { startWledStandIn } = require("./wledStandIn");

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
  assert.deepStrictEqual(listed, { id: light.id, name: "Tunnel", address: light.address, leds: 240, place: "course" });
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
  assert.deepStrictEqual(saved.find(({ name }) => name === look.name).moments, look.moments, "the starter is one of those saved");
  saved.forEach(({ moments }) => assert.deepStrictEqual(Object.keys(moments), MOMENTS));

  const racing = { effect: "chase", colour: "#ff0000", to: "#0000ff", speed: 80 };
  look = { ...look, moments: { ...look.moments, racing } };
  assert.deepStrictEqual((await api("put", `/api/events/${id}/look`, look)).body.data, look);
  assert.notDeepStrictEqual(raceStore.listSavedLooks().find(({ name }) => name === look.name).moments, look.moments);

  assert.strictEqual((await api("post", "/api/saved-looks", { eventId: id, name: "club NIGHT" })).body.error.code, "DUPLICATE");
  const res = await api("post", "/api/saved-looks", { eventId: id, name: "Finals" });
  assert.deepStrictEqual(res.body.data.looks.find((each) => each.id === res.body.data.id).moments, look.moments);
  assert.strictEqual(raceStore.getEventLook(id).name, "Finals");
  assert.deepStrictEqual(raceStore.getEventLook(raceStore.duplicateEvent(id).id), { ...look, name: "Finals" });

  assert.strictEqual((await api("put", `/api/saved-looks/${res.body.data.id}`, { name: "Final" })).status, 200);
  assert.strictEqual((await api("delete", `/api/saved-looks/${res.body.data.id}`)).status, 200);
  assert.strictEqual((await api("delete", `/api/saved-looks/${res.body.data.id}`)).status, 404);
  assert.strictEqual(raceStore.getEventLook(id).name, "Finals", "the event's own is untouched");
});

test("a look refuses what no light can play", async () => {
  const { id } = testEvent(raceStore);
  const put = (changes, over = {}) => api("put", `/api/events/${id}/look`, { ...STARTER_LOOK, ...over, moments: { ...STARTER_LOOK.moments, racing: { ...STARTER_LOOK.moments.racing, ...changes } } });
  const refused = { "an effect there isn't": { effect: "strobe" }, "a colour by name": { colour: "red" }, "a speed past the end": { speed: 101 }, "half a speed": { speed: 1.5 } };
  for (const [what, changes] of Object.entries(refused)) assert.strictEqual((await put(changes)).status, 400, what);
  assert.strictEqual((await put({}, { name: " " })).status, 400);
  assert.strictEqual((await api("put", `/api/events/${id}/look`, { name: "Short", moments: {} })).status, 400);
  assert.strictEqual((await put({})).status, 200);
  assert.strictEqual((await api("put", "/api/events/999999/look", STARTER_LOOK)).status, 404);
  assert.strictEqual((await api("post", "/api/lights/show", { eventId: id, moment: "lunch" })).status, 400);
});

test("the lights are the admin's", async () => {
  const open = (method, path) => request(server)[method](path).set("Cookie", "rd_session=nobody");
  for (const [method, path] of [["get", "/api/lights"], ["post", "/api/lights/search"], ["put", "/api/events/1/look"], ["get", "/api/saved-looks"]]) assert.strictEqual((await open(method, path)).status, 401, path);
});
