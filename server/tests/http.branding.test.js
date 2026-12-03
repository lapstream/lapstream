const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const { requiredLevel } = require("../routes/access");
const { giveDemoLogos } = require("../routes/demo");

const server = bootServer();
const raceStore = require("../services/raceStore");

// An event's logo, sponsors and scene picture for the overlays (routes/branding.js): each logo's
// natural size read from the file, the sponsors' order, the active event's on the feed, and the
// files following the event when it is duplicated or deleted.

// A PNG's signature and header chunk, giving it a natural size; all the server reads of it.
function pngDataUrl(width, height) {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12, "ascii");
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return `data:image/png;base64,${header.toString("base64")}`;
}

const mediaFile = (folder, id, ext = "png") => path.join(path.dirname(process.env.DB_PATH), folder, `${id}.${ext}`);

// The start of a JPEG, all the server checks of a scene picture.
const JPEG_DATA_URL = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64")}`;

async function createEvent(name, isActive = false) {
  return (await request(server).post("/api/events").send({ name, isActive })).body.data.id;
}

async function addSponsor(eventId, name, width = 400, height = 100) {
  const res = await request(server).post(`/api/events/${eventId}/sponsors`).send({ name, imageData: pngDataUrl(width, height) });
  assert.strictEqual(res.status, 200, res.body.error?.message);
  return res.body.data;
}

const feedEvent = async () => (await request(server).get("/api/feed")).body.data.event;

test("an event's logo keeps its natural size from the file, and the active event's is on the feed", async () => {
  const id = await createEvent("Logo Event", true);
  assert.strictEqual((await feedEvent()).logo, null);

  const res = await request(server).put(`/api/events/${id}/logo`).send({ imageData: pngDataUrl(600, 240) });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual([res.body.data.width, res.body.data.height], [600, 240]);
  assert.ok(fs.existsSync(mediaFile("event-logos", id)));

  const { logo } = await feedEvent();
  assert.deepStrictEqual({ ...logo, src: logo.src.split("&")[0] }, { src: `/media/eventLogo?id=${id}`, alt: "Logo Event", w: 600, h: 240 });
  assert.match(logo.src, /&v=/, "versioned, so a replaced logo loads afresh");

  assert.strictEqual((await request(server).get(logo.src)).status, 200);
  // OBS, which never signs in, reads the images; editing them needs an admin.
  assert.strictEqual(requiredLevel("GET", "/media/eventLogo"), "open");
  assert.strictEqual(requiredLevel("GET", "/media/sponsorLogo"), "open");
  assert.strictEqual(requiredLevel("PUT", `/api/events/${id}/logo`), "admin");
  assert.strictEqual(requiredLevel("POST", `/api/events/${id}/sponsors`), "admin");

  await request(server).delete(`/api/events/${id}/logo`).expect(200);
  assert.strictEqual((await feedEvent()).logo, null);
  assert.ok(!fs.existsSync(mediaFile("event-logos", id)));
});

test("a logo must be a PNG, as the page sends it", async () => {
  const id = await createEvent("Refused Logos");
  for (const imageData of ["data:image/jpeg;base64,/9j/4AAQ", "data:image/png;base64,bm90IGEgcG5n", "nonsense", undefined]) {
    const res = await request(server).put(`/api/events/${id}/logo`).send({ imageData });
    assert.strictEqual(res.status, 400, String(imageData));
  }
  const sponsor = await request(server).post(`/api/events/${id}/sponsors`).send({ name: "No logo", imageData: "data:image/png;base64,bm90IGEgcG5n" });
  assert.strictEqual(sponsor.status, 400);
  assert.deepStrictEqual((await request(server).get(`/api/events/${id}/branding`)).body.data.sponsors, [], "no row without a logo");
});

test("sponsors are drawn in their order, which can be changed, and can be renamed, given a new logo or removed", async () => {
  const id = await createEvent("Sponsored Event", true);
  const first = await addSponsor(id, "First");
  const second = await addSponsor(id, "Second", 300, 300);
  const third = await addSponsor(id, "Third");
  assert.deepStrictEqual((await feedEvent()).sponsors.map((s) => s.alt), ["First", "Second", "Third"]);

  await request(server).put(`/api/events/${id}/sponsors/order`).send({ ids: [third.id, first.id, second.id] }).expect(200);
  assert.deepStrictEqual((await feedEvent()).sponsors.map((s) => s.alt), ["Third", "First", "Second"]);
  const refused = await request(server).put(`/api/events/${id}/sponsors/order`).send({ ids: [third.id, first.id] });
  assert.strictEqual(refused.status, 400, "an order missing a sponsor");

  await request(server).put(`/api/sponsors/${second.id}`).send({ name: "  Renamed  ", imageData: pngDataUrl(500, 125) }).expect(200);
  const renamed = (await feedEvent()).sponsors.find((s) => s.alt === "Renamed");
  assert.deepStrictEqual([renamed.w, renamed.h], [500, 125]);
  assert.strictEqual((await request(server).put(`/api/sponsors/${second.id}`).send({ name: " " })).status, 400, "a sponsor needs a name");

  await request(server).delete(`/api/sponsors/${first.id}`).expect(200);
  assert.deepStrictEqual((await feedEvent()).sponsors.map((s) => s.alt), ["Third", "Renamed"]);
  assert.ok(!fs.existsSync(mediaFile("sponsor-logos", first.id)));
  assert.strictEqual((await request(server).delete(`/api/sponsors/${first.id}`)).status, 404);
});

test("duplicating an event copies its logo, sponsors and scene picture with their files; deleting one removes them", async () => {
  const id = await createEvent("Branded Original");
  await request(server).put(`/api/events/${id}/logo`).send({ imageData: pngDataUrl(200, 200) }).expect(200);
  await addSponsor(id, "Alpha");
  await addSponsor(id, "Beta");
  await request(server).put(`/api/events/${id}/scene-image`).send({ imageData: JPEG_DATA_URL }).expect(200);

  const copyId = (await request(server).post(`/api/events/${id}/duplicate`)).body.data.id;
  const copy = (await request(server).get(`/api/events/${copyId}/branding`)).body.data;
  assert.deepStrictEqual([copy.logo.width, copy.logo.height], [200, 200]);
  assert.deepStrictEqual(copy.sponsors.map((s) => s.name), ["Alpha", "Beta"]);
  assert.ok(fs.existsSync(mediaFile("event-logos", copyId)));
  copy.sponsors.forEach((s) => assert.ok(fs.existsSync(mediaFile("sponsor-logos", s.id)), s.name));
  assert.ok(copy.sceneImage && fs.existsSync(mediaFile("event-scenes", copyId, "jpg")), "the scene picture too");

  await request(server).delete(`/api/events/${copyId}`).expect(200);
  assert.ok(!fs.existsSync(mediaFile("event-logos", copyId)));
  assert.ok(!fs.existsSync(mediaFile("event-scenes", copyId, "jpg")));
  copy.sponsors.forEach((s) => assert.ok(!fs.existsSync(mediaFile("sponsor-logos", s.id)), s.name));
  assert.ok(fs.existsSync(mediaFile("event-logos", id)), "the original keeps its own");
});

test("an event's scene picture is a JPEG on the feed, in place of the theme's, until it is removed", async () => {
  const id = await createEvent("Scene Event", true);
  assert.strictEqual((await feedEvent()).sceneImage, null, "none: the overlays draw the theme's");

  const res = await request(server).put(`/api/events/${id}/scene-image`).send({ imageData: JPEG_DATA_URL });
  assert.strictEqual(res.status, 200, res.body.error?.message);
  assert.ok(fs.existsSync(mediaFile("event-scenes", id, "jpg")));
  const { sceneImage } = await feedEvent();
  assert.ok(sceneImage.src.startsWith(`/media/eventScene?id=${id}&v=`), "versioned, so a replaced picture loads afresh");
  const served = await request(server).get(sceneImage.src);
  assert.deepStrictEqual([served.status, served.headers["content-type"]], [200, "image/jpeg"]);
  assert.deepStrictEqual((await request(server).get(`/api/events/${id}/branding`)).body.data.sceneImage, { updatedAt: res.body.data.updatedAt });
  assert.strictEqual(requiredLevel("GET", "/media/eventScene"), "open");
  assert.strictEqual(requiredLevel("PUT", `/api/events/${id}/scene-image`), "admin");

  await request(server).delete(`/api/events/${id}/scene-image`).expect(200);
  assert.strictEqual((await feedEvent()).sceneImage, null);
  assert.ok(!fs.existsSync(mediaFile("event-scenes", id, "jpg")));
});

test("a scene picture must be a JPEG, as the page sends it", async () => {
  const id = await createEvent("Refused Scenes");
  for (const imageData of [pngDataUrl(1920, 1080), "data:image/jpeg;base64,bm90IGEganBlZw==", "nonsense", undefined]) {
    const res = await request(server).put(`/api/events/${id}/scene-image`).send({ imageData });
    assert.strictEqual(res.status, 400, String(imageData).slice(0, 40));
  }
  assert.strictEqual((await request(server).get(`/api/events/${id}/branding`)).body.data.sceneImage, null);
});

// Through the helper rather than POST /api/demo, which also starts race control's made-up timer.
test("the demo event gets the demo's logo and sponsors", async () => {
  const id = await createEvent("Demo Logos");
  // Made on first use, as the server's own are (index.js).
  const dataDir = (folder) => () => {
    const dir = path.join(path.dirname(process.env.DB_PATH), folder);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  };
  giveDemoLogos({ raceStore, eventLogoDir: dataDir("event-logos"), sponsorLogoDir: dataDir("sponsor-logos") }, id);
  const { logo, sponsors } = (await request(server).get(`/api/events/${id}/branding`)).body.data;
  assert.ok(logo.width > 0 && logo.height > 0);
  // Every sponsor the demo's manifest names, in its order.
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "../assets/demo-logos/logos.json"), "utf8"));
  assert.deepStrictEqual(sponsors.map((s) => s.name), manifest.sponsors.map((s) => s.name));
  assert.ok(fs.existsSync(mediaFile("event-logos", id)));
  sponsors.forEach((s) => assert.ok(fs.existsSync(mediaFile("sponsor-logos", s.id)), s.name));
});
