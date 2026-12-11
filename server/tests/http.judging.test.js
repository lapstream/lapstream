const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const { runningRace } = require("./liveRaceFixture");

const server = bootServer();
const raceStore = require("../services/raceStore");
const auth = require("../services/auth");
// The harness signs every request in as this, unless it brings its own sign-in.
const SIGNED_IN = "Test admin";

// A flag button, signed in as a judge the way one would be (`device: true` gives the same token).
const button = auth.createSession("judge", "Button R2").token;
const press = (body) => request(server).post("/api/judging/button-press").set("Authorization", `Bearer ${button}`).send(body);

// A new pilot's id.
async function newPilot(name) {
  return (await request(server).post("/api/pilots").send({ name })).body.data.id;
}

test("a flag or a button press needs a judged race to be about", async () => {
  const pilot = await request(server).post("/api/pilots").send({ name: "Unjudged Pilot" });
  const flagIt = () => request(server).post("/api/judging/flags").send({ pilotId: pilot.body.data.id, reason: "Cut", timestamp: Date.now() });

  const none = await flagIt();
  assert.strictEqual(none.status, 409);
  assert.strictEqual(none.body.error.code, "NO_RACE");
  assert.strictEqual((await press({ frequency: 5740 })).body.error.code, "NO_RACE");

  runningRace(server, raceStore, { judging: "off", pilots: [{ id: pilot.body.data.id, mhz: 5740 }] });
  const unjudged = await flagIt();
  assert.strictEqual(unjudged.status, 409);
  assert.strictEqual(unjudged.body.error.code, "NOT_JUDGED");
  const unjudgedPress = await press({ frequency: 5740 });
  assert.strictEqual(unjudgedPress.status, 409);
  assert.strictEqual(unjudgedPress.body.error.code, "NOT_JUDGED", "a press says why not, for the LED");
});

test("in the grace after the checkered a flag lands on the race that finished, with its pilots", async () => {
  const flown = (await request(server).post("/api/pilots").send({ name: "Finished Pilot" })).body.data.id;
  const next = (await request(server).post("/api/pilots").send({ name: "Next Race Pilot" })).body.data.id;
  const heat = runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: flown }] });
  const flagIt = (pilotId) => request(server).post("/api/judging/flags").send({ pilotId, reason: "Cut", timestamp: Date.now() });

  const elsewhere = await flagIt(next);
  assert.strictEqual(elsewhere.body.error.code, "NOT_IN_RACE", "a pilot not in the race");

  // The checkered, then the next race loaded straight away: the feed lists its pilots.
  server.normalizedStore.setState({ session: { inProgress: false, finished: true } });
  server.normalizedStore.setState({
    session: { heatDbId: null, inProgress: false, finished: false },
    pilots: [{ id: String(next), name: "Next Race Pilot" }],
  });
  const late = await flagIt(flown);
  assert.strictEqual(late.status, 200);
  assert.strictEqual(late.body.data.heatId, heat.id);
  assert.strictEqual((await flagIt(next)).body.error.code, "NOT_IN_RACE", "not the next race's pilot");
});

test("flag creation, relay stint, and the head judge rejecting the flag", async () => {
  const pilot = await request(server).post("/api/pilots").send({ name: "Judging Pilot" });
  const pilotId = pilot.body.data.id;
  const heat = runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: pilotId }] });
  const team = await request(server).post("/api/teams").send({ name: "Judging Team" });
  const teamId = team.body.data.id;
  const active = await request(server).get("/api/events/active");
  const eventId = active.body.data.id;

  const flag = await request(server).post("/api/judging/flags").send({
    pilotId,
    reason: "Missed Gate",
    timestamp: Date.now(),
    source: "Not me",
  });
  assert.strictEqual(flag.status, 200);
  const flagId = flag.body.data.id;
  assert.ok(flagId);
  assert.strictEqual(flag.body.data.status, "flagged");
  assert.strictEqual(flag.body.data.createdBy, SIGNED_IN, "raised by the sign-in, not a name in the request");
  assert.strictEqual(flag.body.data.heatId, heat.id, "on the race running");
  assert.strictEqual(flag.body.data.lapIdx, null, "no lap counter on the feed here");
  // No recording is running in this test environment (recordingEnabled defaults false),
  // so the flag should log with no recording association rather than erroring.
  assert.strictEqual(flag.body.data.recordingId, null);
  assert.strictEqual(flag.body.data.markerOffsetMs, null);

  const relayList = await request(server).get(`/api/judging/relay?eventId=${eventId}`);
  assert.strictEqual(relayList.status, 200);
  assert.deepStrictEqual(relayList.body.data, []);

  const relayCreate = await request(server)
    .post("/api/judging/relay")
    .send({ eventId, teamId, pilotId, effectiveAt: Date.now() });
  assert.strictEqual(relayCreate.status, 200);
  assert.ok(relayCreate.body.data.id);
  assert.strictEqual(relayCreate.body.data.createdBy, SIGNED_IN);

  const resolve = await request(server)
    .patch(`/api/judging/flags/${flagId}`)
    .send({ status: "rejected", resolvedBy: "Not me" });
  assert.strictEqual(resolve.status, 200);
  assert.strictEqual(resolve.body.data.status, "rejected");
  assert.strictEqual(resolve.body.data.resolvedBy, SIGNED_IN);

  const reopened = await request(server).patch(`/api/judging/flags/${flagId}`).send({ status: "flagged" });
  assert.strictEqual(reopened.body.data.status, "flagged");
  assert.strictEqual(reopened.body.data.resolvedBy, null, "reopening clears who decided it");

  const penalised = await request(server).patch(`/api/judging/flags/${flagId}`).send({ status: "penalised" });
  assert.strictEqual(penalised.status, 400, "a flag is penalised only by giving it a penalty");
});

test("a flag without a pilot, or a press without a frequency, is a bad request", async () => {
  const res = await request(server).post("/api/judging/flags").send({ reason: "x", timestamp: Date.now() });
  assert.strictEqual(res.status, 400);
  assert.strictEqual((await press({})).status, 400);
});

test("a flag is withdrawn on its own route, only by its sign-in, only while it waits", async () => {
  const pilot = await request(server).post("/api/pilots").send({ name: "Withdraw Pilot" });
  runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: pilot.body.data.id }] });
  const flag = await request(server)
    .post("/api/judging/flags")
    .send({ pilotId: pilot.body.data.id, reason: "Off-course", timestamp: Date.now() });
  const flagId = flag.body.data.id;

  const patched = await request(server).patch(`/api/judging/flags/${flagId}`).send({ status: "withdrawn" });
  assert.strictEqual(patched.status, 400, "the head judge's PATCH doesn't withdraw");

  // Another judge, even one sharing the judge password, is another sign-in.
  const other = auth.createSession("judge", "Other judge").token;
  const notTheirs = await request(server).post(`/api/judging/flags/${flagId}/withdraw`).set("Authorization", `Bearer ${other}`);
  assert.strictEqual(notTheirs.status, 403);
  assert.match(notTheirs.body.error.message, /only a flag you raised/);

  const withdraw = await request(server).post(`/api/judging/flags/${flagId}/withdraw`);
  assert.strictEqual(withdraw.status, 200);
  assert.strictEqual(withdraw.body.data.status, "withdrawn");
  assert.strictEqual(withdraw.body.data.resolvedBy, SIGNED_IN);
  assert.ok(withdraw.body.data.resolvedAt);

  const again = await request(server).post(`/api/judging/flags/${flagId}/withdraw`);
  assert.strictEqual(again.status, 400);
  assert.match(again.body.error.message, /still waiting/);
});

test("the head judge upholds a flag with a penalty; the race director ticks it off", async () => {
  const event = await request(server).get("/api/events/active");
  const eventId = event.body.data.id;
  const pilot = await request(server).post("/api/pilots").send({ name: "Penalised Pilot" });
  const pilotId = pilot.body.data.id;
  const heat = runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: pilotId }] });
  const underReview = async () => (await request(server).get("/api/feed")).body.data.derived.underReview;

  const type = await request(server).post(`/api/events/${eventId}/penalty-types`).send({ name: "Cut a gate", kind: "laps", amount: 1 });
  assert.strictEqual(type.status, 200);
  const refused = await request(server).post(`/api/events/${eventId}/penalty-types`).send({ name: "Cut a gate", kind: "laps", amount: 1 });
  assert.strictEqual(refused.status, 400);
  const listed = await request(server).get(`/api/events/${eventId}/penalty-types`);
  assert.deepStrictEqual(listed.body.data.map((t) => t.name), ["Cut a gate"]);

  const flag = await request(server).post("/api/judging/flags").send({ pilotId, reason: "Cut", timestamp: Date.now() });
  assert.deepStrictEqual(await underReview(), [String(pilotId)]);

  const penalty = await request(server).post(`/api/judging/flags/${flag.body.data.id}/penalty`).send({ typeId: type.body.data.id, decidedBy: "Not me" });
  assert.strictEqual(penalty.status, 200);
  assert.strictEqual(penalty.body.data.decidedBy, SIGNED_IN);
  assert.strictEqual(penalty.body.data.heatId, heat.id);
  assert.deepStrictEqual(await underReview(), []);

  const toEnter = async () =>
    (await request(server).get(`/api/events/${eventId}/format`)).body.data.evaluation.checks.find((c) => c.code === "penalties-to-enter" && c.heatId === heat.id)?.text ?? null;
  assert.match(await toEnter(), /1 penalty to enter/);
  const entered = await request(server).post(`/api/penalties/${penalty.body.data.id}/entered`).send({ entered: true });
  assert.ok(entered.body.data.enteredAt);
  assert.strictEqual(await toEnter(), null);

  const locked = await request(server).patch(`/api/judging/flags/${flag.body.data.id}`).send({ status: "rejected" });
  assert.strictEqual(locked.status, 400);
  assert.match(locked.body.error.message, /Withdraw its penalty first/);

  const withdrawn = await request(server).post(`/api/penalties/${penalty.body.data.id}/withdraw`);
  assert.ok(withdrawn.body.data.withdrawnAt);
  assert.deepStrictEqual(await underReview(), [String(pilotId)], "its flag is open again");
  const forRace = await request(server).get(`/api/penalties?heatId=${heat.id}`);
  assert.strictEqual(forRace.body.data.length, 1);

  const removed = await request(server).delete(`/api/penalty-types/${type.body.data.id}`);
  assert.strictEqual(removed.status, 200);
});

test("a double-click on the panel raises one flag; another judge's flag on the same pilot is its own", async () => {
  const pilot = (await request(server).post("/api/pilots").send({ name: "Double-clicked Pilot" })).body.data.id;
  const heat = runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: pilot }] });
  const flagIt = () => request(server).post("/api/judging/flags").send({ pilotId: pilot, reason: "Cut", timestamp: Date.now() });

  const [first, second] = await Promise.all([flagIt(), flagIt()]);
  assert.strictEqual(second.body.data.id, first.body.data.id);

  const other = auth.createSession("judge", "Other judge").token;
  const corroborated = await request(server)
    .post("/api/judging/flags")
    .set("Authorization", `Bearer ${other}`)
    .send({ pilotId: pilot, reason: "Cut", timestamp: Date.now() });
  assert.notStrictEqual(corroborated.body.data.id, first.body.data.id, "two judges is corroboration");
  assert.strictEqual(raceStore.listJudgingEvents({ heatId: heat.id }).length, 2);
});

test("a press flags whoever is on the button's channel, as the button", async () => {
  const r1 = await newPilot("On R1");
  const r2 = await newPilot("On R2");
  const heat = runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: r1, mhz: 5658 }, { id: r2, mhz: 5695 }] });

  const res = await press({ frequency: 5695 });
  assert.strictEqual(res.status, 200, res.body.error?.message);
  assert.strictEqual(res.body.data.repeat, false);
  assert.strictEqual(res.body.data.flag.pilotId, r2);
  assert.strictEqual(res.body.data.flag.heatId, heat.id);
  assert.strictEqual(res.body.data.flag.createdBy, "Button R2");
  assert.strictEqual(res.body.data.flag.reason, "Incident");

  assert.strictEqual((await press({ frequency: 5880 })).body.error.code, "NO_PILOT_ON_CHANNEL");
});

test("a retry with the same press id gets the same flag back", async () => {
  const pilot = await newPilot("Retried Pilot");
  const heat = runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: pilot, mhz: 5732 }] });
  const first = await press({ frequency: 5732, pressId: "boot7-press3" });
  const retry = await press({ frequency: 5732, pressId: "boot7-press3", ageMs: 1500 });
  assert.strictEqual(retry.body.data.repeat, true);
  assert.strictEqual(retry.body.data.flag.id, first.body.data.flag.id);
  assert.strictEqual(raceStore.listJudgingEvents({ heatId: heat.id }).length, 1);

  // Another button may reuse the id: press ids are per sign-in.
  const other = auth.createSession("judge", "Button R3").token;
  const theirs = await request(server)
    .post("/api/judging/button-press")
    .set("Authorization", `Bearer ${other}`)
    .send({ frequency: 5732, pressId: "boot7-press3" });
  assert.strictEqual(theirs.body.data.repeat, false);
});

test("a press counts when it was pressed: one from before the race started doesn't", async () => {
  const pilot = await newPilot("Early Pilot");
  runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: pilot, mhz: 5769 }] });
  const early = await press({ frequency: 5769, ageMs: 60_000 });
  assert.strictEqual(early.body.error.code, "NO_RACE");
  assert.strictEqual((await press({ frequency: 5769, ageMs: -5 })).status, 400);
});

test("channels the feed can't settle are refused, not guessed", async () => {
  const a = await newPilot("Shared A");
  const b = await newPilot("Shared B");
  runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: a, mhz: 5806 }, { id: b, mhz: 5806 }] });
  assert.strictEqual((await press({ frequency: 5806 })).body.error.code, "CHANNEL_SHARED");

  runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: a, mhz: null }, { id: b, mhz: null }] });
  assert.strictEqual((await press({ frequency: 5806 })).body.error.code, "NO_CHANNELS");
});

test("a second press on the same pilot within 200ms is the same press, even with a new id", async (t) => {
  const pilot = await newPilot("Bounced Pilot");
  const heat = runningRace(server, raceStore, { judging: "advisory", pilots: [{ id: pilot, mhz: 5843 }] });
  // Only now: the flag window holds the real Date.now, so the race must open before this time.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  // A Stream Deck key sends the same request every time, with no press id at all.
  const first = await press({ frequency: 5843 });
  const bounce = await press({ frequency: 5843 });
  assert.strictEqual(bounce.body.data.repeat, true);
  assert.strictEqual(bounce.body.data.flag.id, first.body.data.flag.id);

  t.mock.timers.tick(250);
  const again = await press({ frequency: 5843, pressId: "later" });
  assert.strictEqual(again.body.data.repeat, false, "a press after the window is a new flag");
  assert.strictEqual(raceStore.listJudgingEvents({ heatId: heat.id }).length, 2);
});
