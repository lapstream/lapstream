const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// An event's track map: the traced points and timing points, the layout image they were traced
// over, and the active event's track on the feed (docs/track-map-calculations.md, "The graphics").

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const LOOP = [
  [0.1, 0.8],
  [0.1, 0.2],
  [0.9, 0.2],
  [0.9, 0.8],
];

async function createEvent(name, isActive = false) {
  const res = await request(server).post("/api/events").send({ name, isActive });
  return res.body.data.id;
}

async function feedTrack() {
  const res = await request(server).get("/api/feed");
  return res.body.data.event.track;
}

const layoutFile = (id) => path.join(path.dirname(process.env.DB_PATH), "track-layouts", `${id}.png`);

test("an event has no track until one is traced, then keeps its points and aspect", async () => {
  const id = await createEvent("Track Round Trip");
  let res = await request(server).get(`/api/events/${id}/track`);
  assert.deepStrictEqual(res.body.data, { points: [], timingPoints: [], aspect: null, layout: false, timedPoints: [] });

  res = await request(server)
    .put(`/api/events/${id}/track`)
    .send({ points: [...LOOP, [0.123456789, 0.5]], timingPoints: [{ id: "a", at: [0.1, 0.5] }], aspect: 16 / 9 });
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.data.points.at(-1), [0.12346, 0.5], "kept to five places");
  assert.deepStrictEqual(res.body.data.timingPoints, [{ id: "a", at: [0.1, 0.5] }]);
  assert.strictEqual(res.body.data.aspect, 16 / 9);

  const listed = (await request(server).get("/api/events")).body.data.find((e) => e.id === id);
  assert.strictEqual(listed.trackPoints, 5);
});

test("a track refuses points or timing points off the drawing area, too many points and a nonsense aspect", async () => {
  const id = await createEvent("Track Refusals");
  const put = (body) => request(server).put(`/api/events/${id}/track`).send(body);
  for (const body of [
    { points: [[1.2, 0.5]], timingPoints: [], aspect: 1 },
    { points: [[0.5]], timingPoints: [], aspect: 1 },
    { points: "nope", timingPoints: [], aspect: 1 },
    { points: Array.from({ length: 501 }, () => [0.5, 0.5]), timingPoints: [], aspect: 1 },
    { points: LOOP, timingPoints: [{ id: "a", at: [0.5, -0.1] }], aspect: 1 },
    { points: LOOP, timingPoints: [{ id: "a > b", at: [0.5, 0.2] }], aspect: 1 },
    { points: LOOP, timingPoints: [{ id: "a", at: [0.5, 0.2] }, { id: "a", at: [0.1, 0.5] }], aspect: 1 },
    { points: LOOP, aspect: 1 },
    { points: LOOP, timingPoints: [], aspect: 0 },
    { points: LOOP, timingPoints: [] },
  ]) {
    const res = await put(body);
    assert.strictEqual(res.status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.strictEqual((await request(server).put("/api/events/999999/track").send({ points: LOOP, timingPoints: [], aspect: 1 })).status, 400);
  assert.strictEqual((await request(server).get("/api/events/999999/track")).status, 404);
});

test("a layout image is stored with its aspect, and a bad aspect leaves the stored one alone", async () => {
  const id = await createEvent("Track Layout");
  let res = await request(server).post(`/api/events/${id}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: 1.5 });
  assert.strictEqual(res.status, 200);
  res = await request(server).get(`/api/events/${id}/track`);
  assert.deepStrictEqual(res.body.data, { points: [], timingPoints: [], aspect: 1.5, layout: true, timedPoints: [] });

  const image = await request(server).get(`/api/events/${id}/track/layout`);
  assert.strictEqual(image.status, 200);
  assert.strictEqual(image.headers["content-type"], "image/png");

  const before = fs.statSync(layoutFile(id)).mtimeMs;
  res = await request(server).post(`/api/events/${id}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: "wide" });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(fs.statSync(layoutFile(id)).mtimeMs, before);
  assert.strictEqual((await request(server).get(`/api/events/${id}/track`)).body.data.aspect, 1.5);
});

test("the active event's track reaches the feed once it is a loop, and follows its edits", async () => {
  const id = await createEvent("Track On Air", true);
  assert.strictEqual(await feedTrack(), null);

  await request(server).put(`/api/events/${id}/track`).send({ points: LOOP.slice(0, 2), timingPoints: [], aspect: 2 });
  assert.strictEqual(await feedTrack(), null, "two points are not a loop");

  await request(server).put(`/api/events/${id}/track`).send({ points: LOOP, timingPoints: [{ id: "a", at: [0.5, 0.2] }], aspect: 2 });
  assert.deepStrictEqual(await feedTrack(), { points: LOOP, timingPoints: [{ id: "a", at: [0.5, 0.2] }], aspect: 2 });

  // Another event's track stays off the feed.
  const other = await createEvent("Track Off Air");
  await request(server).put(`/api/events/${other}/track`).send({ points: LOOP.slice(1), timingPoints: [], aspect: 1 });
  assert.deepStrictEqual(await feedTrack(), { points: LOOP, timingPoints: [{ id: "a", at: [0.5, 0.2] }], aspect: 2 });

  await request(server).post(`/api/events/${other}/activate`);
  assert.deepStrictEqual(await feedTrack(), { points: LOOP.slice(1), timingPoints: [], aspect: 1 });
  await request(server).post(`/api/events/${id}/activate`);
});

test("deleting an event takes its track and layout image with it", async () => {
  const id = await createEvent("Track Deleted");
  await request(server).put(`/api/events/${id}/track`).send({ points: LOOP, timingPoints: [], aspect: 1 });
  await request(server).post(`/api/events/${id}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: 1 });
  assert.ok(fs.existsSync(layoutFile(id)));

  assert.strictEqual((await request(server).delete(`/api/events/${id}`)).status, 200);
  assert.ok(!fs.existsSync(layoutFile(id)));
  assert.strictEqual(raceStore.getEventTrack(id), null);
});
