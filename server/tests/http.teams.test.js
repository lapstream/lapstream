const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();

// 1x1 transparent PNG, used to exercise the base64 data-URL upload path without needing
// a real image file on disk.
const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("teams CRUD round-trip", async () => {
  const create = await request(server).post("/api/teams").send({ name: "Team Alpha", color: "#ff0000" });
  assert.strictEqual(create.status, 200);
  const id = create.body.data.id;
  assert.ok(id);
  assert.strictEqual(create.body.data.color, "#ff0000");

  const list = await request(server).get("/api/teams");
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.some((t) => t.id === id));

  const getOne = await request(server).get(`/api/teams/${id}`);
  assert.strictEqual(getOne.status, 200);
  assert.strictEqual(getOne.body.data.name, "Team Alpha");

  const update = await request(server).put(`/api/teams/${id}`).send({ color: "#00ff00" });
  assert.strictEqual(update.status, 200);
  assert.strictEqual(update.body.data.color, "#00ff00");
});

test("POST /api/teams without a name is a 500 (raceStore throws, route has no validation)", async () => {
  // Documents current behavior: createTeam() throws "Team name is required" and the route
  // catches it into a generic 500/INTERNAL_ERROR rather than a 400 — not something this
  // migration should silently change.
  const res = await request(server).post("/api/teams").send({});
  assert.strictEqual(res.status, 500);
  assert.strictEqual(res.body.error.code, "INTERNAL_ERROR");
});

test("team logo upload decodes the data URL and updates logoExt", async () => {
  const create = await request(server).post("/api/teams").send({ name: "Team Logo Test" });
  const id = create.body.data.id;

  const upload = await request(server)
    .post(`/api/teams/${id}/logo`)
    .send({ imageData: TINY_PNG_DATA_URL });
  assert.strictEqual(upload.status, 200);
  assert.strictEqual(upload.body.data.success, true);

  const getOne = await request(server).get(`/api/teams/${id}`);
  assert.strictEqual(getOne.body.data.logoExt, "png");
});

test("GET /api/teams/:id for an unknown team id returns 404", async () => {
  const res = await request(server).get("/api/teams/999999");
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.body.data, null);
  assert.strictEqual(res.body.error.code, "NOT_FOUND");
});

test("team logo upload for an unknown team id returns 404", async () => {
  const res = await request(server)
    .post("/api/teams/999999/logo")
    .send({ imageData: TINY_PNG_DATA_URL });
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.body.error.code, "NOT_FOUND");
});

test("team logo upload with a malformed data URL returns 400", async () => {
  const create = await request(server).post("/api/teams").send({ name: "Team Bad Logo" });
  const id = create.body.data.id;
  const res = await request(server).post(`/api/teams/${id}/logo`).send({ imageData: "not-a-data-url" });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.error.code, "BAD_REQUEST");
});
