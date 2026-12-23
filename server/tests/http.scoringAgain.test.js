const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const { flownRace } = require("./flownRaceFixture");
const { handDrawnFormat } = require("./formatFixture");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Scoring flown races again over HTTP: a save on the Events or the Format page names the groups
// whose flown races it leaves on other rules, and those are listed and scored again.
test("a new minimum lap names the group whose flown race it changes, which is then listed and scored again", async () => {
  const eventId = (await request(server).post("/api/events").send({ name: "Scored again" })).body.data.id;
  const sessionId = raceStore.listSessions(eventId)[0].id;
  const pilotId = (await request(server).post("/api/pilots").send({ name: "Fast Pilot", nickname: "Fast" })).body.data.id;
  raceStore.saveFormatVersion(eventId, handDrawnFormat(sessionId, [[pilotId]], { timeLimitSeconds: 60 }));
  const logDir = path.join(path.dirname(process.env.DB_PATH), "race-logs");
  fs.mkdirSync(logDir, { recursive: true });
  const rules = { laps: null, timeLimitMs: 60000, windowMs: 30000, minLapMs: 10000 };
  const heatId = flownRace({ raceStore, logDir, sessionId, round: 1, rules, passes: { [pilotId]: [2, 11.5, 21, 30.5, 40] } });
  const url = `/api/events/${eventId}/scoring-again`;

  const renamed = await request(server).put(`/api/events/${eventId}`).send({ name: "Scored once more" });
  assert.deepStrictEqual(renamed.body.data.rulesChanged, []);
  const saved = await request(server).put(`/api/events/${eventId}`).send({ minLapSeconds: 5 });
  assert.deepStrictEqual(saved.body.data.rulesChanged, ["group"]);
  const edited = await request(server).post(`/api/events/${eventId}/format/edits`).send({ op: "updateNode", node: "group", set: { minLapSeconds: 6 } });
  assert.deepStrictEqual(edited.body.data.rulesChanged, ["group"]);

  const listed = (await request(server).get(`${url}?groups=group`)).body.data;
  assert.deepStrictEqual(listed.races.map((race) => [race.heatId, race.pilots.map((pilot) => [pilot.before.laps, pilot.after.laps])]), [[heatId, [[2, 4]]]]);
  assert.strictEqual((await request(server).post(url).send({ races: [] })).status, 400);
  const { data: race } = (await request(server).get(`${url}/${heatId}`)).body;
  assert.deepStrictEqual([race.group.id, race.rules.minLapMs, race.now.minLapMs], ["group", 10000, 6000]);
  const scored = await request(server).post(url).send({ races: [heatId] });
  assert.deepStrictEqual(scored.body.data, { scored: 1 });
  assert.deepStrictEqual((await request(server).get(`${url}?groups=group`)).body.data.races, []);
  assert.strictEqual((await request(server).get(`${url}/${heatId}`)).body.data, null);
  assert.strictEqual((await request(server).get("/api/events/987654/scoring-again?groups=group")).status, 404);
});
