const test = require("node:test");
const assert = require("node:assert");
const express = require("express");
const request = require("supertest");
const createHealthRouter = require("../routes/health");
const { bootServer, testEvent } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// The event the tests run at: a server starts with none.
testEvent(raceStore);
const { formatWithRaces } = require("./formatFixture");

test("POST /api/ffmpeg/devices refuses at an event without judging", async () => {
  const res = await request(server).post("/api/ffmpeg/devices").send({});
  assert.strictEqual(res.status, 409);
  assert.strictEqual(res.body.error.code, "CONFLICT");
});

test("POST /api/ffmpeg/devices responds without hanging at a judging event (200 if ffmpeg is on PATH, 400 otherwise)", async () => {
  // Judging is set on the format's groups; activating the event publishes it.
  const eventId = (await request(server).get("/api/events/active")).body.data.id;
  const sessionId = raceStore.listSessions(eventId)[0].id;
  formatWithRaces(raceStore, eventId, sessionId, [], { judging: "advisory" });
  await request(server).post(`/api/events/${eventId}/activate`).expect(200);

  // Doesn't assert on the actual device list — that's environment-dependent (whether
  // ffmpeg is installed/on PATH on the machine running the tests). Just confirms the
  // route doesn't hang and returns a well-formed envelope either way.
  const res = await request(server).post("/api/ffmpeg/devices").send({}).timeout({ deadline: 15000 });
  assert.ok(res.status === 200 || res.status === 400, `unexpected status ${res.status}`);
  if (res.status === 200) {
    assert.ok(Array.isArray(res.body.data.devices));
  } else {
    assert.strictEqual(res.body.error.code, "BAD_REQUEST");
  }
});

test("POST /api/ffmpeg/devices runs the settings' ffmpeg, never a program the request names", async () => {
  const ran = [];
  const app = express().use(
    createHealthRouter({
      recordingService: { getStatus: () => ({ judgingEvent: true }) },
      settingsBox: { current: { recordingFfmpegPath: "the-settings-ffmpeg" } },
      detectFfmpegDevices: async (program) => ran.push(program),
    })
  );
  await request(app).post("/api/ffmpeg/devices").send({ ffmpegPath: "C:/Windows/System32/whoami.exe" }).expect(200);
  assert.deepStrictEqual(ran, ["the-settings-ffmpeg"]);
});
