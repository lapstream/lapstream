const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("pilots CRUD round-trip", async () => {
  const create = await request(server).post("/api/pilots").send({ name: "Pilot One", code: "P1" });
  assert.strictEqual(create.status, 200);
  const id = create.body.data.id;
  assert.ok(id);

  const list = await request(server).get("/api/pilots");
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.some((p) => p.id === id));

  const update = await request(server).put(`/api/pilots/${id}`).send({ nickname: "Ace" });
  assert.strictEqual(update.status, 200);
  assert.strictEqual(update.body.data.nickname, "Ace");

  const del = await request(server).delete(`/api/pilots/${id}`);
  assert.strictEqual(del.status, 200);
  assert.strictEqual(del.body.data.success, true);
});

test("a pilot's \"say it as\" is kept trimmed, and cleared when left empty", async () => {
  const create = await request(server).post("/api/pilots").send({ name: "SuPeRNoVa", spokenName: "  Super Nova " });
  assert.strictEqual(create.body.data.spokenName, "Super Nova");
  const id = create.body.data.id;
  const untouched = await request(server).put(`/api/pilots/${id}`).send({ nickname: "Devo" });
  assert.strictEqual(untouched.body.data.spokenName, "Super Nova", "an edit that doesn't send it leaves it");
  const cleared = await request(server).put(`/api/pilots/${id}`).send({ spokenName: "  " });
  assert.strictEqual(cleared.body.data.spokenName, null);
  assert.strictEqual((await request(server).post("/api/pilots").send({ name: "Plain" })).body.data.spokenName, null);
});

test("POST /api/pilots without a name returns 400", async () => {
  const res = await request(server).post("/api/pilots").send({});
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.error.code, "BAD_REQUEST");
});

test("pilot headshot upload decodes the data URL and writes a file", async () => {
  const create = await request(server).post("/api/pilots").send({ name: "Headshot Pilot" });
  const id = create.body.data.id;

  const upload = await request(server)
    .post(`/api/pilots/${id}/headshot`)
    .send({ imageData: TINY_PNG_DATA_URL });
  assert.strictEqual(upload.status, 200);
  assert.strictEqual(upload.body.data.success, true);

  const media = await request(server).get(`/media/headshot?id=${id}`);
  assert.strictEqual(media.status, 200);
  assert.strictEqual(media.headers["content-type"], "image/png");
});

test("pilot headshot upload for an unknown pilot id returns 404 and writes nothing", async () => {
  const res = await request(server)
    .post("/api/pilots/999999/headshot")
    .send({ imageData: TINY_PNG_DATA_URL });
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.body.error.code, "NOT_FOUND");
  assert.strictEqual((await request(server).get("/media/headshot?id=999999")).status, 404);
});

test("pilot headshot upload refuses an image type /media cannot serve", async () => {
  const create = await request(server).post("/api/pilots").send({ name: "Gif Pilot" });
  const res = await request(server)
    .post(`/api/pilots/${create.body.data.id}/headshot`)
    .send({ imageData: TINY_PNG_DATA_URL.replace("image/png", "image/gif") });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.error.code, "BAD_REQUEST");
});

test("a headshot of a new type replaces the old one rather than sitting behind it", async () => {
  // /media tries png first, so a png left beside a newer webp would still be the one shown.
  const create = await request(server).post("/api/pilots").send({ name: "Swap Pilot" });
  const id = create.body.data.id;
  await request(server).post(`/api/pilots/${id}/headshot`).send({ imageData: TINY_PNG_DATA_URL });
  await request(server)
    .post(`/api/pilots/${id}/headshot`)
    .send({ imageData: TINY_PNG_DATA_URL.replace("image/png", "image/webp") });

  const media = await request(server).get(`/media/headshot?id=${id}`);
  assert.strictEqual(media.headers["content-type"], "image/webp");
  const dir = path.join(path.dirname(process.env.DB_PATH), "headshots");
  assert.deepStrictEqual(fs.readdirSync(dir).filter((name) => name.startsWith(`${id}.`)), [`${id}.webp`]);
});

// Short codes label pilots on the overlays, and will label them on the live track
// graphic, where two identical labels would point at two different people.
// `getPilotByCode()` also looks up with `LOWER(code) = LOWER(?)` and returns a single row,
// so duplicates were always ambiguous.
test("pilot short codes must be unique, ignoring case and surrounding space", async () => {
  const first = await request(server).post("/api/pilots").send({ name: "Code Owner", code: "ZZQ" });
  assert.strictEqual(first.status, 200);
  const ownerId = first.body.data.id;

  const clash = await request(server).post("/api/pilots").send({ name: "Impostor", code: " zzq " });
  assert.notStrictEqual(clash.status, 200, "a differently-cased, padded duplicate must be refused");
  assert.match(String(clash.body?.error?.message || clash.body?.error || ""), /already used by Code Owner/);

  const other = await request(server).post("/api/pilots").send({ name: "Other Pilot", code: "YYQ" });
  const otherId = other.body.data.id;

  const clashOnUpdate = await request(server).put(`/api/pilots/${otherId}`).send({ code: "ZZQ" });
  assert.notStrictEqual(clashOnUpdate.status, 200, "renaming onto an existing code must be refused");

  // A pilot keeping its own code must not collide with itself.
  const selfUpdate = await request(server).put(`/api/pilots/${ownerId}`).send({ code: "ZZQ", name: "Code Owner II" });
  assert.strictEqual(selfUpdate.status, 200, "a pilot may keep its own code");

  // Codes are optional; many pilots may have none.
  const blankA = await request(server).post("/api/pilots").send({ name: "No Code A" });
  const blankB = await request(server).post("/api/pilots").send({ name: "No Code B" });
  assert.strictEqual(blankA.status, 200);
  assert.strictEqual(blankB.status, 200, "pilots without a code are unconstrained");

  for (const id of [ownerId, otherId, blankA.body.data.id, blankB.body.data.id]) {
    await request(server).delete(`/api/pilots/${id}`);
  }
});
