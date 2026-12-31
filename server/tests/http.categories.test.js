const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const WebSocket = require("ws");
const { bootServer } = require("./testHarness");

const server = bootServer();
const sockets = [];
test.after(() => sockets.forEach((socket) => socket.terminate()));

const list = async () => (await request(server).get("/api/categories")).body.data;
const send = async (method, path, body) => (await request(server)[method](path).send(body)).body;
const newPilot = async (name, more = {}) => (await send("post", "/api/pilots", { name, ...more })).data.id;
const named = (categories, name) => categories.find((category) => category.name === name);

test("pilots are put in a category and taken out, and it can be renamed", async () => {
  const [a, b] = [await newPilot("Kestrel"), await newPilot("Volt")];
  const { id } = named((await send("post", "/api/categories", { name: " Club Members ", pilotIds: [a] })).data, "Club Members");
  const changed = await send("patch", `/api/categories/${id}`, { name: "Members", add: [b], remove: [a] });
  assert.deepStrictEqual(changed.data, [{ id, name: "Members", pilotIds: [b] }]);

  assert.match((await send("post", "/api/categories", { name: "MEMBERS" })).error.message, /already a category called MEMBERS/);
  assert.strictEqual((await send("patch", `/api/categories/${id}`, { add: [a, 9999] })).error.code, "NOT_FOUND");
  assert.deepStrictEqual((await list())[0].pilotIds, [b], "a change that is refused leaves everyone where they were");

  await request(server).delete(`/api/pilots/${b}`);
  assert.deepStrictEqual((await list())[0].pilotIds, [], "a deleted pilot leaves it");
});

test("a removed category can be put back as it was, and its id never means another one", async () => {
  const pilot = await newPilot("Mako");
  const { id } = named((await send("post", "/api/categories", { name: "Over 40", pilotIds: [pilot] })).data, "Over 40");
  await request(server).delete(`/api/categories/${id}`);
  const next = named((await send("post", "/api/categories", { name: "Junior" })).data, "Junior");
  assert.ok(next.id > id, "an overlay in OBS may still ask for the old id");
  await send("post", "/api/categories", { name: "Over 40", pilotIds: [pilot], id });
  assert.deepStrictEqual(named(await list(), "Over 40"), { id, name: "Over 40", pilotIds: [pilot] });
});

test("a pilot's details save which categories they are in, making new ones by name", async () => {
  const { id } = named((await send("post", "/api/categories", { name: "Marshal" })).data, "Marshal");
  const pilot = await newPilot("Hexed", { categories: [id, "Beginner"] });
  const isIn = async () => (await list()).filter(({ pilotIds }) => pilotIds.includes(pilot)).map(({ name }) => name);
  assert.deepStrictEqual(await isIn(), ["Marshal", "Beginner"]);
  await send("put", `/api/pilots/${pilot}`, { nickname: "Hex" });
  assert.deepStrictEqual(await isIn(), ["Marshal", "Beginner"], "an edit that doesn't send them leaves them");
  await send("put", `/api/pilots/${pilot}`, { categories: ["beginner"] });
  assert.deepStrictEqual(await isIn(), ["Beginner"]);

  assert.ok((await send("post", "/api/pilots", { name: "Nobody", categories: ["  "] })).error);
  const pilots = (await request(server).get("/api/pilots")).body.data;
  assert.ok(!pilots.some(({ name }) => name === "Nobody"), "a pilot whose categories are refused isn't added");
});

// The first message with a feed in it, on a connection to `path`.
async function feedAt(path) {
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}${path}`);
  sockets.push(socket);
  return new Promise((resolve, reject) => {
    socket.on("error", reject);
    socket.on("message", (raw) => {
      const derived = JSON.parse(raw).normalized?.derived;
      if (derived) resolve(derived);
    });
  });
}

test("an overlay gets the leaderboards of the category it asks for, and the Format page their places", async () => {
  const pilots = [];
  for (const name of ["Rook", "Blink", "Tango", "Drift"]) pilots.push(await newPilot(name));
  const event = (await send("post", "/api/events", { name: "Club night" })).data;
  await request(server).post(`/api/events/${event.id}/activate`);
  await send("patch", `/api/events/${event.id}/entrants`, { enter: pilots.map((pilotId) => ({ pilotId })) });
  await send("post", `/api/events/${event.id}/format/template`, { preset: "one-final" });
  const club = [pilots[1], pilots[3]];
  const { id } = named((await send("post", "/api/categories", { name: "Hosts", pilotIds: club })).data, "Hosts");

  const [first] = (await request(server).get(`/api/events/${event.id}/format`)).body.data.evaluation.runningOrder.slots;
  const results = pilots.map((pilotId, i) => ({ pilotId, laps: [30 + i, 30 + i, 30 + i] }));
  assert.strictEqual((await send("post", `/api/events/${event.id}/format/slots/${first.id}/races`, { results })).error, null);

  const everyone = await feedAt("/");
  assert.ok(everyone.categories.some((category) => category.name === "Hosts" && !("pilotIds" in category)), "the feed names the categories, not who is in them");
  const [name] = Object.entries(everyone.boards).find(([, { rows }]) => rows.length === 4);
  const hosts = await feedAt(`/?category=${id}`);
  assert.strictEqual(hosts.category.name, "Hosts");
  assert.deepStrictEqual(hosts.boards[name].rows.map((row) => [Number(row.pilotId), row.position]), [[club[0], 1], [club[1], 2]]);

  const view = (await request(server).get(`/api/events/${event.id}/format`)).body.data;
  const node = Object.values(view.graph.nodes).find((n) => n.type === "board" && n.name === name);
  assert.deepStrictEqual(named(view.categories, "Hosts").places[node.id], [
    { pilotId: club[0], place: 1, tied: false, overall: 2 },
    { pilotId: club[1], place: 2, tied: false, overall: 4 },
  ]);

  await request(server).delete(`/api/categories/${id}`);
  const gone = await feedAt(`/?category=${id}`);
  assert.deepStrictEqual([gone.boards, gone.liveBoard], [{}, null], "once it is removed the overlay shows nobody, not everyone");
});
