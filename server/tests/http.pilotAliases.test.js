const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();

test("pilot-aliases CRUD round-trip", async () => {
  const pilot = await request(server).post("/api/pilots").send({ name: "Alias Target Pilot" });
  const pilotId = pilot.body.data.id;

  const create = await request(server)
    .post("/api/pilot-aliases")
    .send({ pilotId, rawNickname: "AliasNick" });
  assert.strictEqual(create.status, 200);
  const aliasId = create.body.data.id;
  assert.ok(aliasId);
  assert.strictEqual(create.body.data.rawNickname, "AliasNick");

  const list = await request(server).get(`/api/pilot-aliases?pilotId=${pilotId}`);
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.some((a) => a.id === aliasId));

  const update = await request(server).put(`/api/pilot-aliases/${aliasId}`).send({ needsReview: true });
  assert.strictEqual(update.status, 200);
  assert.strictEqual(update.body.data.needsReview, 1);

  const del = await request(server).delete(`/api/pilot-aliases/${aliasId}`);
  assert.strictEqual(del.status, 200);
  assert.strictEqual(del.body.data.success, true);
});

const reviewing = async () => (await request(server).get("/api/pilot-aliases?needsReview=true")).body.data.map((a) => a.rawNickname);
const waiting = (rawNickname) => request(server).post("/api/pilot-aliases").send({ rawNickname, matchedBy: "unmatched", needsReview: true });

test("an alias waiting on review goes when a pilot is created or saved with its nickname", async () => {
  await waiting("Feed Name A");
  await waiting("Feed Name B");
  await waiting("Feed Name C");

  await request(server).post("/api/pilots").send({ name: "Pilot A", nickname: "feed name a" });
  assert.deepStrictEqual((await reviewing()).filter((n) => n.startsWith("Feed Name")).sort(), ["Feed Name B", "Feed Name C"], "created, however it is typed");

  const pilot = (await request(server).post("/api/pilots").send({ name: "Pilot B" })).body.data;
  await request(server).put(`/api/pilots/${pilot.id}`).send({ name: "Pilot B renamed" });
  assert.ok((await reviewing()).includes("Feed Name B"), "a save that leaves the nickname alone");
  await request(server).put(`/api/pilots/${pilot.id}`).send({ nickname: "Feed Name B" });
  assert.deepStrictEqual((await reviewing()).filter((n) => n.startsWith("Feed Name")), ["Feed Name C"], "saved");
});

test("an alias already assigned stays when a pilot takes its nickname", async () => {
  const owner = (await request(server).post("/api/pilots").send({ name: "Owner" })).body.data;
  const alias = (await request(server).post("/api/pilot-aliases").send({ pilotId: owner.id, rawNickname: "Kept Name", matchedBy: "manual" })).body.data;
  await request(server).post("/api/pilots").send({ name: "Other", nickname: "Kept Name" });
  const list = (await request(server).get(`/api/pilot-aliases?pilotId=${owner.id}`)).body.data;
  assert.deepStrictEqual(list.map((a) => a.id), [alias.id]);
});

test("assigning an alias a new pilot's nickname has just cleared still succeeds", async () => {
  const alias = (await waiting("Quick Create")).body.data;
  await request(server).post("/api/pilots").send({ name: "Quick", nickname: "Quick Create" });
  const res = await request(server).put(`/api/pilot-aliases/${alias.id}`).send({ pilotId: 1, needsReview: false, matchedBy: "manual" });
  assert.strictEqual(res.status, 200);
});

test("an alias says the event its name was first seen in", async () => {
  const raceStore = require("../services/raceStore");
  const event = raceStore.createEvent({ name: "Alias Cup" });
  raceStore.ensurePilot(event.id, { callsign: "New In Feed", ref: 7 });
  const list = (await request(server).get("/api/pilot-aliases?needsReview=true")).body.data;
  assert.strictEqual(list.find((a) => a.rawNickname === "New In Feed").eventName, "Alias Cup");
});

test("POST /api/pilot-aliases rejects rawName/rawCode/eventId fields", async () => {
  const res = await request(server)
    .post("/api/pilot-aliases")
    .send({ rawNickname: "x", rawName: "Not Allowed" });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.error.message, /Only rawNickname is supported/);
});

test("POST /api/pilot-aliases without rawNickname returns 400", async () => {
  const res = await request(server).post("/api/pilot-aliases").send({});
  assert.strictEqual(res.status, 400);
});
