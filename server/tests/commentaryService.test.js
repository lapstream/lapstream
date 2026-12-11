const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, resultRoute } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");

// The commentary service on the real server and store (AGENTS.md: the store merges, so a stub
// would hide a key nobody publishes). Races are finished by typing their results in, which
// republishes the boards and the last race as a real result change does.

const server = bootServer();
const raceStore = require("../services/raceStore");
const { run } = require("../db/db");
const { createStore } = require("../services/normalizedStore");
const { createCommentaryService } = require("../services/commentary/commentaryService");

const store = () => server.normalizedStore.getState();
let event;
let session;
let hawk;
let spark;
let ziggy;

// The event's log, kind by kind.
const kinds = () => raceStore.listCommentaryLines(event.id).map((line) => line.kind);
const linesOf = (kind) => raceStore.listCommentaryLines(event.id).filter((line) => line.kind === kind);

// A race of the event's advisory group, run `n`-th, not yet finished.
function startHeat(n) {
  const heat = raceStore.createHeat({ sessionId: session.id, source: "feed", roundNumber: n, heatInRound: 1, label: `Heat ${n}`, startedAt: `2026-10-27T10:0${n}:00.000Z` });
  raceStore.fillSlot(event.id, `group:${n}:0`, heat.id);
  return heat;
}

// Finishes a race in `order`, by typing its result in: three laps each, a second a lap apart.
async function finish(heat, order, n = heat.roundNumber) {
  run("UPDATE heats SET finishedAt = @at WHERE id = @id", { id: heat.id, at: `2026-10-27T10:0${n}:59.000Z` });
  return retype(heat, order);
}
const retype = (heat, order) =>
  request(server)
    .put(resultRoute(heat.id))
    .send({ results: order.map((pilot, i) => ({ pilotId: pilot.id, laps: [30 + i, 30 + i, 30 + i] })) });

test("set up: an event judged in advisory mode, with three pilots", async () => {
  const created = await request(server).post("/api/events").send({ name: "Commentary Event", isActive: true });
  event = created.body.data;
  session = raceStore.getActiveSession(event.id);
  [hawk, spark, ziggy] = ["Hawk", "Spark", "Ziggy"].map((name) => raceStore.createPilot({ name }));
  formatWithRaces(raceStore, event.id, session.id, [], { judging: "advisory" });
  assert.deepStrictEqual(kinds(), [], "switching to it said nothing");
});

test("a result goes into the log and onto the feed, once", async () => {
  const heat = startHeat(1);
  await finish(heat, [spark, hawk, ziggy]);
  const [result] = linesOf("result-provisional");
  assert.match(result.text, /Heat 1.*: Spark with 3 laps in 1:30\.0; /, "the group's only race: no place on its board");
  assert.match(result.spoken, /Heat 1.*: Spark with 3 laps in 1 minute 30; /, "and as it is said");
  assert.deepStrictEqual([result.heatId, result.values.orderIds], [heat.id, [spark.id, hawk.id, ziggy.id].map(String)]);
  assert.deepStrictEqual(
    store().derived.commentary.lines.map((line) => line.id),
    raceStore.latestCommentaryLines(event.id, 20).map((line) => line.id),
    "the feed carries the latest lines, newest first"
  );

  const count = kinds().length;
  server.normalizedStore.setState({ status: { lastUpdateMs: Date.now() } });
  assert.strictEqual(kinds().length, count, "its own update, and a heartbeat, say nothing more");
});

test("a result changed after the next race has finished is corrected, naming the heat", async () => {
  await finish(startHeat(2), [hawk, ziggy, spark]);
  const heat1 = raceStore.listHeats(event.id).find((h) => h.label === "Heat 1");
  await retype(heat1, [hawk, spark, ziggy]);
  const [changed, ...more] = linesOf("result-changed");
  assert.strictEqual(more.length, 0);
  assert.strictEqual(changed.heatId, heat1.id);
  assert.match(changed.text, /^.*Heat 1.*Hawk, Spark and Ziggy$/);
  assert.doesNotMatch(changed.text, /wins/, "a qualifying heat has no winner");

  await retype(heat1, [hawk, spark, ziggy]);
  assert.strictEqual(linesOf("result-changed").length, 1, "nothing when the check runs again");
});

test("a result stated under review stands once its flag is dismissed", async () => {
  const heat = startHeat(3);
  const flag = raceStore.createJudgingEvent({ eventId: event.id, heatId: heat.id, pilotId: hawk.id });
  // The race on the feed, as at its green flag: its flagged pilot is under review.
  server.normalizedStore.setState({ session: { heatDbId: heat.id } });
  await finish(heat, [ziggy, hawk, spark]);
  const [stated] = linesOf("result-under-review");
  assert.match(stated.text, /Heat 3.*: Ziggy with 3 laps in 1:30\.0, .*\. Under review: Hawk$/);

  const dismissed = await request(server).patch(`/api/judging/flags/${flag.id}`).send({ status: "rejected" });
  assert.strictEqual(dismissed.status, 200);
  const [stands, ...again] = linesOf("result-stands");
  assert.deepStrictEqual([stands.heatId, again.length], [heat.id, 0]);
  assert.match(stands.text, /Heat 3/);
  assert.doesNotMatch(stands.text, /wins/, "a qualifying heat has no winner");
  await request(server).patch(`/api/judging/flags/${flag.id}`).send({ note: "seen" });
  assert.strictEqual(linesOf("result-stands").length, 1, "said once");
});

test("nothing is said across an event switch, and each event's lines follow it onto the feed", async () => {
  const count = kinds().length;
  const other = (await request(server).post("/api/events").send({ name: "Other Event" })).body.data;
  await request(server).post(`/api/events/${other.id}/activate`);
  assert.deepStrictEqual(store().derived.commentary.lines, []);
  await request(server).post(`/api/events/${event.id}/activate`);
  assert.strictEqual(kinds().length, count);
  assert.deepStrictEqual(raceStore.listCommentaryLines(other.id), []);
  assert.strictEqual(store().derived.commentary.lines.length, Math.min(count, 20));
});

test("nothing is said across a source starting or stopping, and the lines survive the reset", async () => {
  const count = kinds().length;
  await request(server).post("/api/settings").send({ sourceEnabled: true, source: "rotorhazard" });
  await request(server).post("/api/settings").send({ sourceEnabled: false });
  assert.strictEqual(kinds().length, count);
  assert.strictEqual(store().derived.commentary.lines.length, Math.min(count, 20));
});

test("a service starts from the store as it is, so nothing is said for what was already there", () => {
  const count = kinds().length;
  const fresh = createStore();
  fresh.setState(server.normalizedStore.getState());
  createCommentaryService({ raceStore, normalizedStore: fresh });
  fresh.setState({ status: { lastUpdateMs: Date.now() } });
  assert.strictEqual(kinds().length, count);
});

test("the event's whole log, oldest first, for an admin only", async () => {
  const res = await request(server).get(`/api/events/${event.id}/commentary`);
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.data.map((line) => line.kind), kinds());
  assert.ok(res.body.data[0].values, "with the values each line was written from");

  const { token } = require("../services/auth").createSession("judge", "Test judge");
  const judge = await request(server).get(`/api/events/${event.id}/commentary`).set("Authorization", `Bearer ${token}`);
  assert.strictEqual(judge.status, 403);
});

test("a result reads on from the winner its race called, and names one nobody called", async () => {
  const headsUp = (await request(server).post("/api/events").send({ name: "Heads-up Event", isActive: true })).body.data;
  const racing = raceStore.getActiveSession(headsUp.id);
  formatWithRaces(raceStore, headsUp.id, racing.id, [], { rankingMode: "race_result", raceDistance: 3 });
  const race = (n) => {
    const heat = raceStore.createHeat({ sessionId: racing.id, source: "feed", roundNumber: n, heatInRound: 1, label: `Race ${n}`, startedAt: `2026-10-27T11:0${n}:00.000Z` });
    raceStore.fillSlot(headsUp.id, `group:${n}:0`, heat.id);
    return heat;
  };
  const called = (heat, pilot) =>
    raceStore.addCommentaryLines(headsUp.id, [{ heatId: heat.id, atMs: 0, kind: "winner", text: `${pilot.name} wins it`, spoken: `${pilot.name} wins it`, values: { pilot: pilot.name, pilotId: String(pilot.id) } }]);
  const resultOf = (heat) => raceStore.listCommentaryLines(headsUp.id).find((line) => line.kind === "result" && line.heatId === heat.id);

  const race1 = race(1);
  called(race1, spark);
  await finish(race1, [spark, hawk, ziggy]);
  assert.strictEqual(resultOf(race1).values.winner, null);
  assert.match(resultOf(race1).text, /Hawk.*Ziggy/);
  assert.doesNotMatch(resultOf(race1).text, /Spark/);

  const race2 = race(2);
  called(race2, ziggy);
  await finish(race2, [hawk, spark, ziggy]);
  assert.strictEqual(resultOf(race2).values.winner, "Hawk", "the result has another winner");

  const race3 = race(3);
  await finish(race3, [ziggy, hawk, spark]);
  assert.strictEqual(resultOf(race3).values.winner, "Ziggy", "nobody called it");

  // The winner and the result in one update, as at a checkered that settles first place.
  const fresh = createStore();
  fresh.setState(server.normalizedStore.getState());
  createCommentaryService({ raceStore, normalizedStore: fresh });
  const race4 = race(4);
  fresh.setState({ session: { heatDbId: race4.id, startType: "heads_up" } });
  const recap = { heatId: race4.id, name: "Race 4", fullName: "Race 4", nameInRound: "Race 4", rankingMode: "race_result", judging: "off", pilots: [hawk, spark].map((p) => ({ pilotId: String(p.id), name: p.name })) };
  fresh.setState({ derived: { finishByPilot: { [hawk.id]: { place: 1, ms: 90000, dnf: false } }, lastRace: recap } });
  const race4Lines = raceStore.listCommentaryLines(headsUp.id).filter((line) => line.heatId === race4.id);
  assert.deepStrictEqual(race4Lines.map((line) => [line.kind, line.values.winner ?? null]), [["winner", null], ["result", null]]);
});

test("the best consecutive laps read on from the win when they are the race time it said", () => {
  const fresh = createStore();
  fresh.setState(server.normalizedStore.getState());
  createCommentaryService({ raceStore, normalizedStore: fresh });
  const heat = startHeat(9);
  const pilots = [hawk, spark].map((p) => ({ id: p.id, name: p.name }));
  const consec = (pilot, ms) => ({ fastestConsec: { pilotId: String(pilot.id), ms, count: 3 } });
  fresh.setState({ session: { heatDbId: heat.id, startType: "heads_up" }, pilots, derived: { eventRecords: consec(spark, 99000) } });
  fresh.setState({ derived: { finishByPilot: { [hawk.id]: { place: 1, ms: 90040, dnf: false } }, eventRecords: consec(hawk, 90010) } });
  // Into the event active now: an earlier test switched to another.
  const said = raceStore.listCommentaryLines(raceStore.resolveEventId()).filter((line) => line.heatId === heat.id);
  assert.deepStrictEqual(said.map((line) => [line.kind, line.values.time]), [["winner", 90040], ["consec-record", null]]);
  assert.match(said[1].text, /Hawk/);
  assert.doesNotMatch(said[1].text, /1:30/);

  const next = startHeat(8);
  fresh.setState({ session: { heatDbId: next.id }, derived: { finishByPilot: {} } });
  fresh.setState({ derived: { finishByPilot: { [spark.id]: { place: 1, ms: 95000, dnf: false } }, eventRecords: consec(spark, 89000) } });
  const record = raceStore.listCommentaryLines(raceStore.resolveEventId()).find((line) => line.heatId === next.id && line.kind === "consec-record");
  assert.match(record.text, /1:29\.0/, "another time than the race's: said");
});

test("a pilot's \"say it as\" is how the voice names them, matched by the name the timing system gives", () => {
  const fresh = createStore();
  fresh.setState(server.normalizedStore.getState());
  createCommentaryService({ raceStore, normalizedStore: fresh });
  raceStore.updatePilot(hawk.id, { spokenName: "Hawk the Bird" });
  const heat = startHeat(7);
  // The feed names Hawk by their callsign in the timing system, not as the database does.
  fresh.setState({ session: { heatDbId: heat.id, startType: "heads_up" }, pilots: [{ id: hawk.id, name: "HAWK_FPV" }] });
  fresh.setState({ derived: { finishByPilot: { [hawk.id]: { place: 1, ms: 90000, dnf: false } } } });
  const [won] = raceStore.listCommentaryLines(raceStore.resolveEventId()).filter((line) => line.heatId === heat.id);
  assert.match(won.text, /HAWK_FPV/);
  assert.match(won.spoken, /Hawk the Bird/);
  raceStore.updatePilot(hawk.id, { spokenName: null });
});

test("the welcome: on the day's first staging, repeated after 90 minutes, not after a call-back, and as the voice says it", async () => {
  const created = await request(server).post("/api/events").send({ name: "BDRA Champs", spokenName: "B D R A Champs", location: "Buckminster", isActive: true });
  const id = created.body.data.id;
  const welcomes = () => raceStore.listCommentaryLines(id).filter((line) => line.kind.startsWith("welcome"));
  const fresh = createStore();
  fresh.setState(server.normalizedStore.getState());
  let clock = new Date(2026, 9, 31, 9, 0).getTime();
  createCommentaryService({ raceStore, normalizedStore: fresh, now: () => clock });
  const flag = (state) => fresh.setState({ raceFlags: { state } });

  flag("staging");
  assert.deepStrictEqual(welcomes().map((line) => line.kind), ["welcome"]);
  assert.match(welcomes()[0].text, /This is BDRA Champs, .*from Buckminster/);
  assert.match(welcomes()[0].spoken, /This is B D R A Champs/);

  flag("racing");
  clock += 91 * 60 * 1000;
  flag("staging");
  assert.strictEqual(welcomes().length, 1, "a start called back is the same race");
  flag("finished");
  clock += 60 * 1000;
  flag("staging");
  assert.deepStrictEqual(welcomes().map((line) => line.kind), ["welcome", "welcome-back"]);
  assert.match(welcomes()[1].text, /just joined us/);

  flag("finished");
  clock += 60 * 60 * 1000;
  flag("staging");
  assert.strictEqual(welcomes().length, 2, "too soon for another");

  flag("finished");
  clock = new Date(2026, 10, 1, 9, 0).getTime();
  flag("staging");
  assert.deepStrictEqual(welcomes().map((line) => line.kind), ["welcome", "welcome-back", "welcome"], "a new day");

  const restarted = createStore();
  restarted.setState({ ...fresh.getState(), raceFlags: { state: "finished" } });
  createCommentaryService({ raceStore, normalizedStore: restarted, now: () => clock + 1000 });
  restarted.setState({ raceFlags: { state: "staging" } });
  assert.strictEqual(welcomes().length, 3, "from the log, so a restart doesn't repeat it");
  await request(server).put(`/api/events/${event.id}`).send({ isActive: true });
});
