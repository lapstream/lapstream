const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { raceFrame, entrant } = require("./raceFrameFixture");
const { finishFrame } = require("./frameRecorder");
const { formatWithRaces } = require("./formatFixture");

// Two pilots with no laps are level on every figure we store. The timing system has seen who
// crossed the start line and we haven't, so the feed's finishing position decides between them. That
// is the published order: British Championships 2026 D1 put the pilot who crossed the line
// ahead of the one who never started.

// A pilot at the checkered, with the lap times given.
const driverFor = (pilot, position, laps) => entrant(70000 + pilot.id, pilot.nickname, laps, { position });

test("pilots level on everything are ordered by the feed's finishing position, not by name", async () => {
  const eventId = (await request(server).post("/api/events").send({ name: "Tie Break Event" })).body.data.id;
  await request(server).post(`/api/events/${eventId}/activate`);
  const [winner, alpha, zulu] = await Promise.all(
    ["Winner", "Alpha", "Zulu"].map(async (name) => (await request(server).post("/api/pilots").send({ name, nickname: name })).body.data)
  );
  const race = { className: "FPV", label: "Heat 1/1" };
  raceStore.startHeatRun(raceFrame(race).race);
  const heat = finishFrame(raceStore, raceFrame(race, [driverFor(winner, 1, [30, 30, 30]), driverFor(zulu, 2, []), driverFor(alpha, 3, [])]));
  // In a slot, as only a race in one is ranked.
  formatWithRaces(raceStore, eventId, heat.sessionId, [heat.id]);

  const { results } = raceStore.getHeatResults(heat.id);
  assert.deepStrictEqual(
    results.map((r) => [r.name, r.position, r.sourcePosition]),
    [
      ["Winner", 1, 1],
      ["Zulu", 2, 2],
      ["Alpha", 3, 3],
    ]
  );
});
