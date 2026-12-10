const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");

// Whether the last race's result can still change (`derived.lastRace.resultStatus`). A result
// is final once the next race starts; in advisory mode also once judging is done with it; a
// judged race waits for the head judge's sign-off, which is not built yet.

// The real server, for the republishes; its raceStore for the races.
const server = bootServer();
const raceStore = require("../services/raceStore");

// An event whose one group judges in `judging` mode, with a finished race in its first slot.
function eventWithFinishedRace(judging) {
  const event = raceStore.createEvent({ name: `Result status ${judging}`, isActive: true });
  const session = raceStore.getActiveSession(event.id);
  const heat = raceStore.createHeat({
    sessionId: session.id,
    source: "feed",
    roundNumber: 1,
    heatInRound: 1,
    startedAt: "2026-10-27T10:00:00.000Z",
    finishedAt: "2026-10-27T10:03:00.000Z",
  });
  formatWithRaces(raceStore, event.id, session.id, [heat.id], judging === "off" ? {} : { judging });
  const pilot = raceStore.createPilot({ name: `Pilot ${judging}` });
  return { event, session, heat, pilot };
}

// The next race going green: its row is made with the timing system's start time.
function nextRaceGoesGreen({ session }) {
  return raceStore.createHeat({ sessionId: session.id, source: "feed", roundNumber: 2, heatInRound: 1, startedAt: "2026-10-27T10:06:00.000Z" });
}

const statusOf = ({ event }) => raceStore.getLastRaceRecap(event.id).resultStatus;

test("judging off: provisional until the next race starts", () => {
  const race = eventWithFinishedRace("off");
  assert.strictEqual(statusOf(race), "provisional");
  nextRaceGoesGreen(race);
  assert.strictEqual(statusOf(race), "final");
});

test("a later race set up in advance, not yet started, does not make it final", () => {
  const race = eventWithFinishedRace("off");
  raceStore.createHeat({ sessionId: race.session.id, roundNumber: 2, heatInRound: 1 });
  assert.strictEqual(statusOf(race), "provisional");
});

test("advisory: final once the next race starts and every flag is decided", () => {
  const race = eventWithFinishedRace("advisory");
  const flag = raceStore.createJudgingEvent({ eventId: race.event.id, heatId: race.heat.id, pilotId: race.pilot.id });
  nextRaceGoesGreen(race);
  assert.strictEqual(statusOf(race), "provisional", "a flag is waiting");
  raceStore.updateJudgingEvent(flag.id, { status: "rejected" });
  assert.strictEqual(statusOf(race), "final");
});

test("advisory: a confirmed penalty holds it provisional until it is entered in the timing system", () => {
  const race = eventWithFinishedRace("advisory");
  const flag = raceStore.createJudgingEvent({ eventId: race.event.id, heatId: race.heat.id, pilotId: race.pilot.id });
  const type = raceStore.createPenaltyType(race.event.id, { name: "Two seconds", kind: "seconds", amount: 2 });
  const penalty = raceStore.confirmFlag(flag.id, { typeId: type.id });
  nextRaceGoesGreen(race);
  assert.strictEqual(statusOf(race), "provisional");
  raceStore.setPenaltyEntered(penalty.id);
  assert.strictEqual(statusOf(race), "final");
});

test("judged: provisional until the head judge signs it off", () => {
  const race = eventWithFinishedRace("judged");
  nextRaceGoesGreen(race);
  assert.strictEqual(statusOf(race), "provisional");
});

// Neither change rebuilt the last race before: it was rebuilt at a finish, a penalty and a
// database republish only, so a result became final on the feed only when something else
// happened to republish it.
const publishedStatus = () => server.normalizedStore.getState().derived.lastRace?.resultStatus;

test("the feed moving to the next race republishes the last race", () => {
  const race = eventWithFinishedRace("off");
  const next = nextRaceGoesGreen(race);
  server.normalizedStore.setState({ session: { heatDbId: next.id } });
  assert.strictEqual(server.normalizedStore.getState().derived.lastRace.heatId, race.heat.id);
  assert.strictEqual(publishedStatus(), "final");
});

test("deciding a flag republishes the last race", async () => {
  const race = eventWithFinishedRace("advisory");
  const flag = raceStore.createJudgingEvent({ eventId: race.event.id, heatId: race.heat.id, pilotId: race.pilot.id });
  const next = nextRaceGoesGreen(race);
  server.normalizedStore.setState({ session: { heatDbId: next.id } });
  assert.strictEqual(publishedStatus(), "provisional");

  const res = await request(server).patch(`/api/judging/flags/${flag.id}`).send({ status: "rejected" });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(publishedStatus(), "final");
});
