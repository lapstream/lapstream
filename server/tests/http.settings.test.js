const fs = require("node:fs");
const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();

test("GET /api/settings returns the current settings, sourceEnabled forced false", async () => {
  const res = await request(server).get("/api/settings");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.sourceEnabled, false);
  assert.strictEqual(res.body.data.source, "race-control");
  assert.strictEqual(res.body.data.raceControlTimer, "made-up");
});

test("POST /api/settings merges a benign field change without enabling the source", async () => {
  // sourceEnabled intentionally left false/unset here — enabling it would start a real
  // adapter (file watcher/mock timer) that this test suite doesn't want running.
  const res = await request(server).post("/api/settings").send({ raceFramePollMs: 2500 });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.raceFramePollMs, 2500);
  assert.strictEqual(res.body.data.sourceEnabled, false);

  const getAfter = await request(server).get("/api/settings");
  assert.strictEqual(getAfter.body.data.raceFramePollMs, 2500);
});

test("race control's timer and the LapRF's address are kept; starting on a LapRF needs its address", async () => {
  const kept = await request(server).post("/api/settings").send({ raceControlTimer: "laprf", laprfAddress: " 192.168.1.10 " });
  assert.deepStrictEqual([kept.body.data.raceControlTimer, kept.body.data.laprfAddress], ["laprf", "192.168.1.10"]);
  const noAddress = await request(server).post("/api/settings").send({ source: "race-control", laprfAddress: "", sourceEnabled: true });
  assert.deepStrictEqual([noAddress.status, noAddress.body.error.message], [400, "Give the LapRF's address before starting race control on it"]);
  assert.strictEqual((await request(server).get("/api/settings")).body.data.sourceEnabled, false, "and nothing started");
  const unknown = await request(server).post("/api/settings").send({ raceControlTimer: "stopwatch" });
  assert.strictEqual(unknown.status, 400);
  await request(server).post("/api/settings").send({ source: "race-control", raceControlTimer: "made-up", laprfAddress: "" });
});

test("starting a race-frame source needs its file or URL, each empty by default", async () => {
  const settings = (await request(server).get("/api/settings")).body.data;
  assert.deepStrictEqual([settings.raceFramePath, settings.raceFrameUrl, settings.replayPath], ["", "", ""]);
  for (const [source, message] of [
    ["race-frame-file", "Give the race frame file's path before starting it"],
    ["race-frame-url", "Give the race frame's URL before starting it"],
    ["race-frame-replay", "Give the replay file's path before starting it"],
  ]) {
    const refused = await request(server).post("/api/settings").send({ source, sourceEnabled: true });
    assert.deepStrictEqual([refused.status, refused.body.error.message], [400, message]);
  }
  assert.strictEqual((await request(server).get("/api/settings")).body.data.sourceEnabled, false, "and nothing started");
  await request(server).post("/api/settings").send({ source: "race-control" });
});

test("POST /api/settings with an invalid source returns 400", async () => {
  const res = await request(server).post("/api/settings").send({ source: "not-a-real-source" });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.error.code, "BAD_REQUEST");
});

test("overlay-order GET/POST round-trip", async () => {
  const get = await request(server).get("/api/overlay-order");
  assert.strictEqual(get.status, 200);
  assert.ok(Array.isArray(get.body.data.overlayFrequencyOrder));

  const post = await request(server)
    .post("/api/overlay-order")
    .send({ overlayFrequencyOrder: [5658, 5695, 5732] });
  assert.strictEqual(post.status, 200);
  assert.deepStrictEqual(post.body.data.overlayFrequencyOrder, [5658, 5695, 5732]);

  const getAfter = await request(server).get("/api/overlay-order");
  assert.deepStrictEqual(getAfter.body.data.overlayFrequencyOrder, [5658, 5695, 5732]);
});

test("overlay-order video slots round-trip and derive the shared order", async () => {
  // Slot 3 empty, and 5658 repeated in slot 5 -- a channel holds one slot only.
  const slots = [5658, 5695, null, 5769, 5658, 5843];
  const post = await request(server).post("/api/overlay-order").send({ overlayVideoSlots: slots });
  assert.strictEqual(post.status, 200);
  const expectedSlots = [5658, 5695, null, 5769, null, 5843, null, null, null];
  assert.deepStrictEqual(post.body.data.overlayVideoSlots, expectedSlots);
  assert.deepStrictEqual(post.body.data.overlayFrequencyOrder.slice(0, 5), [5658, 5695, 5769, 5843, 5732]);

  const getAfter = await request(server).get("/api/overlay-order");
  assert.deepStrictEqual(getAfter.body.data.overlayVideoSlots, expectedSlots);
});

test("POST /api/settings leaves the saved video slots alone", async () => {
  const slots = [5880, null, 5917, null, null, null, null, null, null];
  await request(server).post("/api/overlay-order").send({ overlayVideoSlots: slots });
  const res = await request(server).post("/api/settings").send({ raceFramePollMs: 3000 });
  assert.strictEqual(res.status, 200);
  const getAfter = await request(server).get("/api/overlay-order");
  assert.deepStrictEqual(getAfter.body.data.overlayVideoSlots, slots);
  // The file, not only memory: the settings save rewrites it from scratch.
  const onDisk = JSON.parse(fs.readFileSync(process.env.SETTINGS_PATH, "utf8"));
  assert.deepStrictEqual(onDisk.overlayVideoSlots, slots);
});

test("GET /api/status reflects the same settings state", async () => {
  const res = await request(server).get("/api/status");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.config.configuredSource, "race-control");
  assert.ok(res.body.data.recording);
});
