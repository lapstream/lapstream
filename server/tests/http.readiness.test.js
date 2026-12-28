const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, testEvent } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// The event the tests run at: a server starts with none.
testEvent(raceStore);
const auth = require("../services/auth");
const { oneGroupFormat } = require("./formatFixture");
const { tracedTrack } = require("./tracedTrack");

test("GET /api/readiness lists the active event's areas, from what the server holds", async () => {
  const eventId = raceStore.resolveEventId(null);
  const sessionId = raceStore.listSessions(eventId)[0].id;
  raceStore.saveFormatVersion(eventId, oneGroupFormat(sessionId));
  raceStore.saveEventTrack(eventId, tracedTrack([[0.1, 0.1], [0.9, 0.1], [0.5, 0.9]]));

  const res = await request(server).get("/api/readiness");
  assert.strictEqual(res.status, 200);
  const { event, ready, attention } = res.body.data;
  assert.strictEqual(event.id, eventId);
  // A fresh install has nothing chosen to time the races, so no timer line.
  assert.deepStrictEqual(
    ready.map((l) => l.key),
    ["format", "pilots", "track", "timing", "judging", "commentary"]
  );
  assert.deepStrictEqual(ready.find((l) => l.key === "timing").text, "Not chosen yet");
  assert.deepStrictEqual(ready.find((l) => l.key === "track").text, "Drawn");
  assert.deepStrictEqual(ready.find((l) => l.key === "pilots").text, "None entered in the format yet");
  assert.ok(Array.isArray(attention));

  await request(server).post("/api/settings").send({ source: "race-control" });
  const own = (await request(server).get("/api/readiness")).body.data.ready;
  assert.ok(own.some((l) => l.key === "timer"), "race control chosen, its timer has a line");
});

test("only an admin reads the readiness summary", async () => {
  const { token } = auth.createSession("headJudge", "Head judge");
  const res = await request(server).get("/api/readiness").set("Authorization", `Bearer ${token}`);
  assert.strictEqual(res.status, 403);
});

test("GET /api/event-progress gives the running order before any race has run, to an admin only", async () => {
  const res = await request(server).get("/api/event-progress");
  assert.strictEqual(res.status, 200);
  const { phase, racesRun, sessions } = res.body.data;
  assert.deepStrictEqual([phase, racesRun], ["setup", 0]);
  assert.strictEqual(sessions.length, 1);
  assert.strictEqual(sessions[0].open, true);
  assert.match(sessions[0].shape, /a round, until it is stopped$/);

  const { token } = auth.createSession("headJudge", "Head judge");
  const refused = await request(server).get("/api/event-progress").set("Authorization", `Bearer ${token}`);
  assert.strictEqual(refused.status, 403);
});
