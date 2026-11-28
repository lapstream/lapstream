const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, resultRoute } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { raceFrame, entrant } = require("./raceFrameFixture");
const { finishFrame } = require("./frameRecorder");

// A pilot who did not start scores nothing (decided 30 Sep 2026). The feed can't say so -- no
// race director set the timing system's flag in any capture we hold, and a pilot who never
// finished a lap looks the same whether or not they crossed the start line -- so the operator
// marks it, which saves a new version of the heat's result (10 Oct). The feed's flag counts too
// when it is set.

// A pilot at the checkered, with the lap times given.
const driverFor = (pilot, position, laps, extra = {}) => entrant(60000 + pilot.id, pilot.nickname, laps, { position, ...extra });

// A points final of four: two finish, two fly no lap. Scored 10-7-5-3.
async function finalOfFour(name, extra = {}) {
  const eventId = (await request(server).post("/api/events").send({ name })).body.data.id;
  await request(server).post(`/api/events/${eventId}/activate`);
  const sessionId = (await request(server).get(`/api/sessions?eventId=${eventId}`)).body.data[0].id;
  const pilots = {};
  for (const nick of ["Ace", "Bee", "Cee", "Dee"]) {
    pilots[nick] = (await request(server).post("/api/pilots").send({ name: `${name} ${nick}`, nickname: `${name}-${nick}` })).body.data;
  }
  const race = { className: "FPV", label: "A1" };
  raceStore.startHeatRun(raceFrame(race).race);
  const heat = finishFrame(
    raceStore,
    raceFrame(race, [
      driverFor(pilots.Ace, 1, [30, 30, 30]),
      driverFor(pilots.Bee, 2, [31, 31]),
      driverFor(pilots.Cee, 3, [], extra.Cee),
      driverFor(pilots.Dee, 4, []),
    ])
  );
  formatWithRaces(raceStore, eventId, sessionId, [heat.id], {
    rankingMode: "race_result",
    raceDistance: 3,
    combine: "points",
    points: [10, 7, 5, 3],
  });
  return { eventId, heat, pilots };
}

const order = (heatId) => raceStore.getHeatResults(heatId).results.map((r) => [r.nickname.split("-")[1], r.didNotStart]);
const points = (eventId) =>
  Object.fromEntries(raceStore.evaluateEventFormat(eventId).ev.info.group.ranking.map((r) => [raceStore.getPilot(Number(r.p)).nickname.split("-")[1], r.pts]));

test("a pilot marked as not starting drops below the pilots who did, and scores nothing", async () => {
  const { eventId, heat, pilots } = await finalOfFour("Dns Mark");
  assert.deepStrictEqual(points(eventId), { Ace: 10, Bee: 7, Cee: 5, Dee: 3 }, "before: the feed's order");

  const res = await request(server).post(`${resultRoute(heat.id)}/dns`).send({ pilotId: pilots.Cee.id, didNotStart: true });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(order(heat.id), [["Ace", false], ["Bee", false], ["Dee", false], ["Cee", true]]);
  assert.deepStrictEqual(points(eventId), { Ace: 10, Bee: 7, Dee: 5, Cee: 0 });
  const [marked] = raceStore.getHeatResults(heat.id).history;
  assert.deepStrictEqual(marked.changes, [{ name: pilots.Cee.nickname, kind: "dns", didNotStart: true }], "the history says what the mark changed");

  // Undone in the history: the timing feed is restored, and the mark stays on the record.
  await request(server).post(`${resultRoute(heat.id)}/use-feed`);
  assert.deepStrictEqual(points(eventId), { Ace: 10, Bee: 7, Cee: 5, Dee: 3 });
  assert.strictEqual(raceStore.getHeatResults(heat.id).history.length, 3);
});

test("a DNS names a pilot in the race who flew no lap, once", async () => {
  const { heat, pilots } = await finalOfFour("Dns Refuse");
  const mark = (body) => request(server).post(`${resultRoute(heat.id)}/dns`).send({ didNotStart: true, ...body });

  assert.match((await mark({ pilotId: pilots.Ace.id })).body.error.message, /flew a lap/);
  const stranger = (await request(server).post("/api/pilots").send({ name: "Dns Stranger", nickname: "Dns-Stranger" })).body.data;
  assert.match((await mark({ pilotId: stranger.id })).body.error.message, /isn't in this race/);
  assert.strictEqual((await mark({ pilotId: pilots.Dee.id })).status, 200);
  assert.match((await mark({ pilotId: pilots.Dee.id })).body.error.message, /already marked/);
});

test("the feed's own did-not-start flag counts as a DNS", async () => {
  const { eventId, heat } = await finalOfFour("Dns Feed", { Cee: { didNotStart: true } });
  assert.deepStrictEqual(order(heat.id).slice(2), [["Dee", false], ["Cee", true]]);
  assert.strictEqual(points(eventId).Cee, 0);
});
