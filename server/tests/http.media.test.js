const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const createMediaRouter = require("../routes/media");

const server = bootServer();

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("GET /media/headshot with no matching file returns 404, no auth required", async () => {
  const res = await request(server).get("/media/headshot?id=999999");
  assert.strictEqual(res.status, 404);
  // The same envelope as every /api route.
  assert.deepStrictEqual(res.body, { data: null, error: { message: "Not found", code: "NOT_FOUND" } });
});

test("GET /media/teamLogo with no matching file returns 404", async () => {
  const res = await request(server).get("/media/teamLogo?id=999999");
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.body.error.code, "NOT_FOUND");
});

test("GET /media/headshot serves an uploaded image with the right content type", async () => {
  const pilot = await request(server).post("/api/pilots").send({ name: "Media Pilot" });
  const id = pilot.body.data.id;
  await request(server).post(`/api/pilots/${id}/headshot`).send({ imageData: TINY_PNG_DATA_URL });

  const res = await request(server).get(`/media/headshot?id=${id}`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers["content-type"], "image/png");
  assert.strictEqual(res.headers["x-content-type-options"], "nosniff", "taken as the picture it says it is, whatever is in it");
  assert.strictEqual(res.headers["x-powered-by"], undefined);
});

test("GET /media/overlayCss with no override file returns 404", async () => {
  const res = await request(server).get("/media/overlayCss?key=nonexistent-event");
  assert.strictEqual(res.status, 404);
});

test("overlay CSS override round-trip via /api/events/:id/overlay-css then /media/overlayCss", async () => {
  const create = await request(server).post("/api/events").send({ name: "CSS Event" });
  const id = create.body.data.id;

  const put = await request(server)
    .put(`/api/events/${id}/overlay-css`)
    .send({ css: ".overlay { color: red; }" });
  assert.strictEqual(put.status, 200);
  assert.strictEqual(put.body.data.saved, true);

  const get = await request(server).get(`/api/events/${id}/overlay-css`);
  assert.strictEqual(get.status, 200);
  assert.strictEqual(get.body.data.css, ".overlay { color: red; }");

  const media = await request(server).get(`/media/overlayCss?key=${id}`);
  assert.strictEqual(media.status, 200);
  assert.strictEqual(media.headers["content-type"], "text/css");
  assert.match(media.text, /color: red/);
});

test("GET /media/overlayCss takes only an event's number", async () => {
  const create = await request(server).post("/api/events").send({ name: "CSS key event" });
  const id = create.body.data.id;
  await request(server).put(`/api/events/${id}/overlay-css`).send({ css: ".overlay { color: red; }" });

  for (const key of [`-${id}-`, `../${id}`, ""]) {
    const res = await request(server).get("/media/overlayCss").query({ key });
    assert.strictEqual(res.status, 404, `key "${key}"`);
  }
});

test("GET /media/race-recordings/:eventId/:fileName with no matching file returns 404", async () => {
  const res = await request(server).get("/media/race-recordings/1/does-not-exist.mp4");
  assert.strictEqual(res.status, 404);
});

test("GET /media/race-recordings/:eventId/:fileName with an invalid filename returns 404", async () => {
  // No traversal characters allowed -- see the sanitizer in raceRecording.js and the
  // matching regex in the route itself.
  const res = await request(server).get(
    `/media/race-recordings/1/${encodeURIComponent("../../secrets.mp4")}`
  );
  assert.strictEqual(res.status, 404);
});

test("GET /media/race-recordings/:eventId/:fileName serves a recording file, range-aware", async () => {
  const create = await request(server).post("/api/events").send({ name: "Recording Media Event" });
  const eventId = create.body.data.id;

  // Same layout raceRecordingDir()/raceRecording.js write to: <mediaRoot>/race-recordings/<eventId>/<fileName>.
  const mediaRoot = path.dirname(process.env.DB_PATH);
  const dir = path.join(mediaRoot, "race-recordings", String(eventId));
  fs.mkdirSync(dir, { recursive: true });
  const fileName = "2026-09-11_143205_test-event-heat1.mp4";
  fs.writeFileSync(path.join(dir, fileName), Buffer.from("not a real mp4, just bytes"));

  const res = await request(server).get(`/media/race-recordings/${eventId}/${fileName}`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers["accept-ranges"], "bytes");
});

test("a recording is served from inside a dot-folder, as the packaged app's data is on Linux", async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lapstream-media-")), ".config");
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, "heat1.mp4"), "not a real mp4, just bytes");
  const app = express().use(createMediaRouter({ raceRecordingDir: () => dir }));
  const res = await request(app).get("/media/race-recordings/1/heat1.mp4");
  assert.strictEqual(res.status, 200);
});

test("an image is never served from outside its folder", async () => {
  // Beside the database, as headshots/ is.
  fs.writeFileSync(path.join(path.dirname(process.env.DB_PATH), "private.png"), "not for anyone");
  for (const route of ["headshot", "teamLogo", "eventLogo", "sponsorLogo", "eventScene"]) {
    for (const up of ["../", "../../", "..\\"]) {
      const res = await request(server).get(`/media/${route}`).query({ id: `${up}private` });
      assert.strictEqual(res.status, 404, `${route} ${up}`);
    }
  }
});
