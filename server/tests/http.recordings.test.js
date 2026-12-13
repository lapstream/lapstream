const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, testEvent } = require("./testHarness");

const server = bootServer();
// Same module instance the booted server uses -- there is no POST endpoint for recordings
// (they're only ever created by the server-side recording lifecycle, not via the API), so
// seeding a row for these read-endpoint tests goes through raceStore directly.
const raceStore = require("../services/raceStore");

// The event the tests run at: a server starts with none.
testEvent(raceStore);

test("GET /api/recordings lists recordings for the active event, newest first", async () => {
  const active = await request(server).get("/api/events/active");
  const eventId = active.body.data.id;

  const first = raceStore.createRecording({ eventId, startedAtMs: 1000, fileName: "a.mp4" });
  const second = raceStore.createRecording({ eventId, startedAtMs: 2000, fileName: "b.mp4" });

  const res = await request(server).get(`/api/recordings?eventId=${eventId}`);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(
    res.body.data.map((r) => r.id),
    [second.id, first.id]
  );
});

test("GET /api/recordings/:id returns a single recording", async () => {
  const active = await request(server).get("/api/events/active");
  const eventId = active.body.data.id;
  const created = raceStore.createRecording({
    eventId,
    startedAtMs: 5000,
    fileName: "single.mp4",
    status: "complete",
    endedAtMs: 65000,
  });

  const res = await request(server).get(`/api/recordings/${created.id}`);
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.id, created.id);
  assert.strictEqual(res.body.data.fileName, "single.mp4");
  assert.strictEqual(res.body.data.status, "complete");
});

test("GET /api/recordings/:id returns 404 for an unknown id", async () => {
  const res = await request(server).get("/api/recordings/999999");
  assert.strictEqual(res.status, 404);
});
