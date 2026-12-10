const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");
const { raceFrame } = require("./raceFrameFixture");
const { createFrameRecorder } = require("./frameRecorder");

const server = bootServer();

async function createEvent(name) {
  const res = await request(server).post("/api/events").send({ name });
  return res.body.data.id;
}

test("a new event comes with one active default session", async () => {
  const eventId = await createEvent("Default Session Event");
  const list = await request(server).get(`/api/sessions?eventId=${eventId}`);
  assert.strictEqual(list.status, 200);
  assert.strictEqual(list.body.data.length, 1);
  assert.strictEqual(list.body.data[0].isActive, 1);
});

test("sessions CRUD round-trip", async () => {
  const eventId = await createEvent("Session Test Event");

  const create = await request(server).post("/api/sessions").send({ eventId, name: "Quals" });
  assert.strictEqual(create.status, 200);
  const sessionId = create.body.data.id;
  assert.ok(sessionId);

  const list = await request(server).get(`/api/sessions?eventId=${eventId}`);
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.some((s) => s.id === sessionId));

  const getOne = await request(server).get(`/api/sessions/${sessionId}`);
  assert.strictEqual(getOne.status, 200);
  assert.strictEqual(getOne.body.data.name, "Quals");
  assert.strictEqual(getOne.body.data.raceType, "individual");
  // How its races are scored belongs to the event's format, not the session.
  assert.strictEqual(getOne.body.data.rankingMode, undefined);

  const update = await request(server)
    .put(`/api/sessions/${sessionId}`)
    .send({ name: "Finals", raceType: "team" });
  assert.strictEqual(update.status, 200);
  assert.strictEqual(update.body.data.name, "Finals");
  assert.strictEqual(update.body.data.raceType, "team");

  // A bogus value is coerced, not stored raw.
  const bad = await request(server).put(`/api/sessions/${sessionId}`).send({ raceType: "nonsense" });
  assert.strictEqual(bad.body.data.raceType, "individual");

  const del = await request(server).delete(`/api/sessions/${sessionId}`);
  assert.strictEqual(del.status, 200);
  assert.strictEqual(del.body.data.success, true);

  const gone = await request(server).get(`/api/sessions/${sessionId}`);
  assert.strictEqual(gone.status, 404);
  assert.strictEqual(gone.body.data, null);
  assert.strictEqual(gone.body.error.code, "NOT_FOUND");
});

test("exactly one session is active per event and activating one deactivates the rest", async () => {
  const eventId = await createEvent("Active Session Event");
  const first = (await request(server).get(`/api/sessions?eventId=${eventId}`)).body.data[0];

  const second = (
    await request(server).post("/api/sessions").send({ eventId, name: "Finals" })
  ).body.data;
  assert.strictEqual(second.isActive, 0, "a second session does not steal active status");

  const activate = await request(server).post(`/api/sessions/${second.id}/activate`);
  assert.strictEqual(activate.status, 200);
  assert.strictEqual(activate.body.data.isActive, 1);

  const list = (await request(server).get(`/api/sessions?eventId=${eventId}`)).body.data;
  const active = list.filter((s) => s.isActive);
  assert.strictEqual(active.length, 1);
  assert.strictEqual(active[0].id, second.id);

  // The active session cannot be deleted out from under the event.
  const del = await request(server).delete(`/api/sessions/${second.id}`);
  assert.strictEqual(del.status, 400);

  // Re-activate the original so it can be removed.
  await request(server).post(`/api/sessions/${first.id}/activate`);
  const delSecond = await request(server).delete(`/api/sessions/${second.id}`);
  assert.strictEqual(delSecond.status, 200);
});

test("deleting a session takes its heats with it", async () => {
  const raceStore = require("../services/raceStore");
  const eventId = await createEvent("Cascade Delete Event");
  const junk = (await request(server).post("/api/sessions").send({ eventId, name: "Junk" })).body.data;
  const heat = (
    await request(server).post("/api/heats").send({ eventId, sessionId: junk.id, heatNumber: 1, label: "H1" })
  ).body.data;
  const pilot = raceStore.createPilot({ name: "Casualty" });
  raceStore.recordLaps(
    pilot.id,
    heat.id,
    { laps: [{ number: 1, seconds: 30 }] }
  );

  const del = await request(server).delete(`/api/sessions/${junk.id}`);
  assert.strictEqual(del.status, 200);

  const heatsLeft = await request(server).get(`/api/heats?eventId=${eventId}&sessionId=${junk.id}`);
  assert.deepStrictEqual(heatsLeft.body.data, []);
  assert.strictEqual(raceStore.getHeat(heat.id), undefined);
});

// A race outside the format is scored on the defaults; one the format runs, on its group's
// rules. startType is derived from the ranking mode, never stored.
test("a session is scored by the format's group, else on the defaults", async () => {
  const raceStore = require("../services/raceStore");
  const eventId = await createEvent("Standings Format Event");
  const sessionId = (await request(server).post("/api/sessions").send({ eventId, name: "Final" })).body.data.id;
  const format = () => {
    const f = raceStore.getStandings(eventId, sessionId);
    return [f.rankingMode, f.startType, f.scoringLaps, f.raceDistance, f.distanceOpen];
  };

  assert.deepStrictEqual(format(), ["consecutive", "lap_only", 3, null, true], "the event default window, open");
  raceStore.updateEvent(eventId, { scoringLaps: 2 });
  assert.deepStrictEqual(format(), ["consecutive", "lap_only", 2, null, true], "the event sets the default window");

  formatWithRaces(raceStore, eventId, sessionId, [], { rankingMode: "race_result", raceDistance: 3 });
  assert.deepStrictEqual(format(), ["race_result", "heads_up", 2, 3, false], "the group's rules, on the event's window");
});

// The event pilot list must carry every name an overlay can be asked to show.
//
// `standings.pilots` is the WHOLE EVENT, and the overlays that resolve a pilot to a name
// (the timing tower, the pace spread, the record cards) look here for anyone who is not in
// the heat currently on screen -- which, on an event board, is most rows.
//
// The query selected `code` but not `nickname`, so a tower set to nicknames showed the
// nickname for the four pilots in the current heat and the FULL NAME for everyone else,
// in the same column, at the same time. `pilotDisplayName` falls back to the full name by
// design when there is no nickname, so nothing errored and nothing looked broken in the
// source -- the fallback was simply being handed an incomplete row.
test("standings pilots carry the nickname, not just the short code", async () => {
  const raceStore = require("../services/raceStore");
  const eventId = await createEvent("Nickname Event");
  const sessionRes = await request(server)
    .post("/api/sessions")
    .send({ eventId, name: "Quals" });
  const heatRes = await request(server)
    .post("/api/heats")
    .send({ eventId, sessionId: sessionRes.body.data.id, source: "feed", heatNumber: 1, label: "H1" });

  const pilot = raceStore.createPilot({ name: "Marco Vidal", code: "VIN", nickname: "Squall" });
  raceStore.recordLaps(
    pilot.id,
    heatRes.body.data.id,
    { laps: [30, 30, 30].map((t, i) => ({ number: i + 1, seconds: t })) }
  );

  const row = raceStore
    .getStandings(eventId, sessionRes.body.data.id)
    .pilots.find((p) => String(p.id) === String(pilot.id));

  assert.ok(row, "the pilot is on the event board");
  assert.strictEqual(row.name, "Marco Vidal");
  assert.strictEqual(row.code, "VIN");
  // The assertion that was missing. Note it must differ from `name`, or the full-name
  // fallback would satisfy it and the test would pass with the column still absent.
  assert.strictEqual(row.nickname, "Squall");
});

// The two-tier finishing rule, as a heat's results apply it: the pilots who met the criterion
// first, on the figure the heat is scored by, then everyone else by laps and time. The heat's
// rules come from the format group whose slot it fills.
test("a race result ranks finishers by total time, non-finishers last", async () => {
  const raceStore = require("../services/raceStore");
  const eventId = await createEvent("Race Position Event");
  const sessionId = (await request(server).post("/api/sessions").send({ eventId, name: "Final" })).body.data.id;
  const heatId = (await request(server).post("/api/heats").send({ eventId, sessionId, heatNumber: 1, label: "H1" })).body.data.id;
  formatWithRaces(raceStore, eventId, sessionId, [heatId], { rankingMode: "race_result", raceDistance: 3 });

  const fast = raceStore.createPilot({ name: "Fast" });
  const slow = raceStore.createPilot({ name: "Slow" });
  const dnf = raceStore.createPilot({ name: "Dnf" });
  const lapsData = (times) => ({ laps: times.map((t, i) => ({ number: i + 1, seconds: t })) });
  raceStore.recordLaps(dnf.id, heatId, lapsData([40])); // 1 lap: short of the distance
  raceStore.recordLaps(slow.id, heatId, lapsData([31, 31, 31])); // 93.000
  raceStore.recordLaps(fast.id, heatId, lapsData([30, 30, 30])); // 90.000

  const { format, results } = raceStore.getHeatResults(heatId);
  assert.strictEqual(format.rankingMode, "race_result");
  assert.deepStrictEqual(
    results.map((r) => [r.name, r.position, r.scoringMs]),
    [
      ["Fast", 1, 90000],
      ["Slow", 2, 93000],
      ["Dnf", 3, 40000],
    ]
  );
});

// The two-tier rule is not a race-result special case: a qualifying pilot who never strings
// N consecutive laps together still gets ranked, by laps then total time. It used to fall
// through to a name comparison, so the order below was alphabetical -- Alpha ahead of Bravo
// despite Bravo being 10s quicker over the same two laps.
test("a qualifying heat ranks pilots short of the window by laps then total time, not by name", async () => {
  const raceStore = require("../services/raceStore");
  const eventId = await createEvent("Short Window Event");
  const sessionId = (await request(server).post("/api/sessions").send({ eventId, name: "Quals" })).body.data.id;
  const heatId = (await request(server).post("/api/heats").send({ eventId, sessionId, heatNumber: 1, label: "H1" })).body.data.id;
  formatWithRaces(raceStore, eventId, sessionId, [heatId], { scoringLaps: 3 });

  const lapsData = (times) => ({ laps: times.map((t, i) => ({ number: i + 1, seconds: t })) });
  const zulu = raceStore.createPilot({ name: "Zulu" });
  const alpha = raceStore.createPilot({ name: "Alpha" });
  const bravo = raceStore.createPilot({ name: "Bravo" });
  const charlie = raceStore.createPilot({ name: "Charlie" });
  raceStore.recordLaps(zulu.id, heatId, lapsData([30, 30, 30])); // best-3 = 90.000
  raceStore.recordLaps(alpha.id, heatId, lapsData([25, 25])); // 2 laps, 50.000
  raceStore.recordLaps(bravo.id, heatId, lapsData([20, 20])); // 2 laps, 40.000
  raceStore.recordLaps(charlie.id, heatId, lapsData([15])); // 1 lap, 15.000

  // Zulu is the only pilot with a valid 3-lap window, so he leads whatever anyone's total
  // time is. Bravo beats Alpha on time over equal laps; Charlie is a lap short of both and
  // sorts last despite holding the quickest total.
  const { results } = raceStore.getHeatResults(heatId);
  assert.deepStrictEqual(results.map((r) => r.name), ["Zulu", "Bravo", "Alpha", "Charlie"]);
});

test("heats CRUD round-trip", async () => {
  const eventId = await createEvent("Heat Test Event");
  const sessionRes = await request(server).post("/api/sessions").send({ eventId, name: "Quals" });
  const sessionId = sessionRes.body.data.id;

  const create = await request(server)
    .post("/api/heats")
    .send({ eventId, sessionId, heatNumber: 1, label: "Heat 1", roundNumber: 2 });
  assert.strictEqual(create.status, 200);
  const heatId = create.body.data.id;
  assert.ok(heatId);
  assert.strictEqual(create.body.data.roundNumber, 2);

  const list = await request(server).get(`/api/heats?eventId=${eventId}&sessionId=${sessionId}`);
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.some((h) => h.id === heatId));

  const one = await request(server).get(`/api/heats/${heatId}`);
  assert.strictEqual(one.status, 200);
  assert.strictEqual(one.body.data.label, "Heat 1");

  const update = await request(server).put(`/api/heats/${heatId}`).send({ label: "Heat 1 Renamed" });
  assert.strictEqual(update.status, 200);
  assert.strictEqual(update.body.data.label, "Heat 1 Renamed");

  const del = await request(server).delete(`/api/heats/${heatId}`);
  assert.strictEqual(del.status, 200);
  assert.strictEqual(del.body.data.success, true);

  const gone = await request(server).get(`/api/heats/${heatId}`);
  assert.strictEqual(gone.status, 404);
  assert.strictEqual(gone.body.error.code, "NOT_FOUND");
});

// --- False starts -------------------------------------------------------------------
//
// A timing system re-arms an aborted start as racing -> staging -> racing within seconds, and
// two of the five bracket heats in the 2026-08-29 captures did exactly that. Nothing in the
// frame distinguishes it from the same heat being run again later, so replaying one
// capture of one heat used to leave "Heat 3/6" AND "Heat 3/6 (2)" in the session.
const raceOf = (overrides = {}) => ({ round: 6, heat: 3, className: "Pro", label: "Heat 3/6", state: "racing", ...overrides });
// The race block of a frame of a race like that.
const raceFrameOf = (race) => raceFrame(race).race;

test("a false start re-arms the heat instead of creating a second one", async () => {
  const raceStore = require("../services/raceStore");
  const eventId = await createEvent("False Start Event");
  await request(server).post(`/api/events/${eventId}/activate`);
  const sessionId = (await request(server).get(`/api/sessions?eventId=${eventId}`)).body.data[0].id;

  raceStore.startHeatRun(raceFrameOf(raceOf({ startedAtMs: Date.parse("2026-08-29T15:02:06.016Z") })));
  // ...staging, then racing again with the corrected start time.
  raceStore.startHeatRun(raceFrameOf(raceOf({ startedAtMs: Date.parse("2026-08-29T15:02:25.764Z") })));

  const heats = raceStore.listHeats(eventId, sessionId);
  assert.strictEqual(heats.length, 1, `one run of one heat, got ${heats.map((h) => h.label).join(", ")}`);
  assert.strictEqual(heats[0].label, "Heat 3/6");
  // The aborted green's time is early by however long staging took; the second one wins.
  assert.match(heats[0].startedAt, /15:02:25/, `expected the corrected start, got ${heats[0].startedAt}`);
});

test("a genuine re-run of a finished heat still gets its own row", async () => {
  const raceStore = require("../services/raceStore");
  const eventId = await createEvent("Re-run Event");
  await request(server).post(`/api/events/${eventId}/activate`);
  const sessionId = (await request(server).get(`/api/sessions?eventId=${eventId}`)).body.data[0].id;

  raceStore.startHeatRun(raceFrameOf(raceOf({ startedAtMs: Date.parse("2026-08-29T15:02:25.764Z") })));
  // A frame states no finish time, so recording the finish is what stamps `finishedAt`.
  createFrameRecorder(raceStore).record(raceFrame(raceOf({ state: "finished" })), { finishing: true });
  const finished = raceStore.listHeats(eventId, sessionId);
  assert.strictEqual(finished.length, 1);
  assert.ok(finished[0].finishedAt, "the checkered flag must stamp the heat finished");

  raceStore.startHeatRun(raceFrameOf(raceOf({ startedAtMs: Date.parse("2026-08-29T15:30:00.000Z") })));
  const heats = raceStore.listHeats(eventId, sessionId);
  assert.strictEqual(heats.length, 2, "a completed heat run again is a separate run");
  assert.deepStrictEqual(
    heats.map((h) => [h.label, h.roundNumber, h.heatInRound, h.runNumber]),
    [
      ["Heat 3/6", 6, 3, 1],
      ["Heat 3/6 (run 2)", 6, 3, 2],
    ]
  );
});

// --- Heat identity (migration 31) ------------------------------------------------------
//
// Reproductions of what went wrong at the 12 Sep 2026 event. Every one of these failed
// before heats had a key: the feed matched on label text + "unfinished", so heats made by
// hand were taken over and moved into the live round, and every checkered
// flag left an empty duplicate behind.
async function activeSession(name) {
  const eventId = await createEvent(name);
  await request(server).post(`/api/events/${eventId}/activate`);
  const sessionId = (await request(server).get(`/api/sessions?eventId=${eventId}`)).body.data[0].id;
  return { eventId, sessionId };
}

// One live race exactly as the frame ingest drives it: a green flag, then the checkered,
// whose finish is recorded before the same frame's laps.
function liveRace(raceStore, race) {
  const recorder = createFrameRecorder(raceStore);
  const frame = (state) => raceFrame({ ...race, state });
  recorder.record(frame("racing"));
  recorder.record(frame("finished"), { finishing: true });
}

test("a live race leaves exactly one heat behind -- no duplicate at the checkered flag", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Identity One Heat");
  liveRace(raceStore, raceOf({ round: 7, heat: 3 }));
  const heats = raceStore.listHeats(eventId, sessionId);
  assert.strictEqual(heats.length, 1, `got ${heats.map((h) => h.label).join(", ")}`);
  assert.ok(heats[0].finishedAt);
});

test("a live race never takes over a heat from another round", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Identity Other Round");
  const handMade = raceStore.createHeat({ sessionId, roundNumber: 3, heatInRound: 3, label: "Heat 3/6" });

  liveRace(raceStore, raceOf({ round: 7, heat: 3 }));

  assert.strictEqual(raceStore.getHeat(handMade.id).roundNumber, 3, "the hand-made heat stays in round 3");
  const round7 = raceStore.listHeats(eventId, sessionId).filter((h) => h.roundNumber === 7);
  assert.strictEqual(round7.length, 1, "round 7 gets a heat of its own");
});

test("a live race lands on a heat set up in advance for the same round and heat", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Identity Pre-created");
  const planned = raceStore.createHeat({ sessionId, roundNumber: 7, heatInRound: 3, label: "Heat 3/6" });
  liveRace(raceStore, raceOf({ round: 7, heat: 3 }));
  const heats = raceStore.listHeats(eventId, sessionId);
  assert.deepStrictEqual(heats.map((h) => h.id), [planned.id], "same key, same heat -- no second row");
  assert.strictEqual(raceStore.getHeat(planned.id).source, "feed", "flown, it is a timed race, no longer one set up by hand");
});

test("a restart part way through a race carries on with the same run", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Identity Restart");
  const race = raceOf({ round: 2, heat: 1 });
  const first = raceStore.startHeatRun(raceFrameOf(race));
  const pilot = raceStore.createPilot({ name: "Restart Pilot" });
  raceStore.recordLaps(pilot.id, first.id, { laps: [{ number: 1, seconds: 30 }] });

  // Server restarts; the adapter's first frame is green and already shows laps.
  const again = raceStore.startHeatRun(raceFrameOf(race), { inProgress: true });
  assert.strictEqual(again.id, first.id);
  assert.strictEqual(raceStore.listHeats(eventId, sessionId).length, 1);
});

// --- Feed start time as identity (migration 34) ------------------------------------------
//
// A timing system keeps a finished race on screen until the next one is staged, and every frame
// of it still carries laps. On 13 Sep 2026 the operator activated Finals in that window,
// and the feed copied the last qualifier into Finals as a new heat.
async function secondSession(eventId, name) {
  const created = await request(server)
    .post("/api/sessions")
    .send({ eventId, name, orderNumber: 2 });
  await request(server).post(`/api/sessions/${created.body.data.id}/activate`);
  return created.body.data.id;
}

const START = "2026-09-13T10:38:10.704862Z";

test("switching session with a finished race on screen does not copy it into the new session", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Start Identity Switch");
  const race = raceOf({ round: 14, heat: 5, startedAtMs: Date.parse(START) });
  liveRace(raceStore, race);
  const original = raceStore.listHeats(eventId, sessionId)[0];

  const finals = await secondSession(eventId, "Finals");
  const checkered = raceFrame({ ...race, state: "finished" });
  // A restart's first poll, or a results edit after the flag: the checkered recorded again.
  const again = createFrameRecorder(raceStore).record(checkered, { finishing: true });

  assert.strictEqual(again.id, original.id, "a repeated checkered lands on the qualifier");
  assert.deepStrictEqual(raceStore.listHeats(eventId, finals), [], "nothing created in Finals");
});

test("a race renumbered by the timing system part way through stays one heat", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Start Identity Renumber");
  const start = "2026-09-12T13:25:00.570111Z";
  const first = raceStore.startHeatRun(raceFrameOf(raceOf({ round: 1, heat: 3, startedAtMs: Date.parse(start) })));
  liveRace(raceStore, raceOf({ round: 2, heat: 3, startedAtMs: Date.parse(start) }));

  const heats = raceStore.listHeats(eventId, sessionId);
  assert.deepStrictEqual(heats.map((h) => h.id), [first.id], `got ${heats.map((h) => h.roundName).join(", ")}`);
  assert.ok(heats[0].finishedAt);
});

test("a race whose green was missed is still recorded at its checkered", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Start Identity Outage");
  // The feed was down from staging to the finish: the first frame seen is the checkered.
  const race = raceOf({ round: 3, heat: 2, startedAtMs: Date.parse(START), state: "finished" });
  createFrameRecorder(raceStore).record(raceFrame(race), { finishing: true });

  const heats = raceStore.listHeats(eventId, sessionId);
  assert.strictEqual(heats.length, 1);
  assert.strictEqual(heats[0].roundNumber, 3);
  assert.ok(heats[0].finishedAt);
});

test("creating a heat whose round and heat number already exist is refused", async () => {
  const raceStore = require("../services/raceStore");
  const { sessionId } = await activeSession("Identity Duplicate");
  raceStore.createHeat({ sessionId, roundNumber: 5, heatInRound: 2 });
  assert.throws(
    () => raceStore.createHeat({ sessionId, roundNumber: 5, heatInRound: 2 }),
    /already exists/
  );

  const res = await request(server).post("/api/heats").send({ sessionId, roundNumber: 5, heatInRound: 2 });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.error.message, /already exists/);
});

test("editing a heat onto a key another heat holds is refused in words", async () => {
  const raceStore = require("../services/raceStore");
  const { sessionId } = await activeSession("Identity Edit Clash");
  raceStore.createHeat({ sessionId, roundNumber: 1, heatInRound: 1 });
  const other = raceStore.createHeat({ sessionId, roundNumber: 1, heatInRound: 2 });
  const res = await request(server).put(`/api/heats/${other.id}`).send({ heatInRound: 1 });
  assert.strictEqual(res.status, 400);
  assert.match(res.body.error.message, /already exist/);
});

test("duplicate runs whose data is held by another run are tidied; distinct runs are kept", async () => {
  const raceStore = require("../services/raceStore");
  const { eventId, sessionId } = await activeSession("Identity Tidy");
  const pilot = raceStore.createPilot({ name: "Tidy Pilot" });
  const laps = (heatId, times) =>
    raceStore.recordLaps(pilot.id, heatId, { laps: times.map((t, i) => ({ number: i + 1, seconds: t })) });
  // Another run of the same heat, as the feed makes one.
  const nextRun = (runNumber) => raceStore.updateHeat(raceStore.createHeat({ sessionId }).id, { roundNumber: 8, heatInRound: 4, runNumber });

  // The race, finished...
  const real = raceStore.createHeat({ sessionId, roundNumber: 8, heatInRound: 4 });
  laps(real.id, [30, 31, 32]);
  raceStore.updateHeat(real.id, { finishedAt: new Date().toISOString() });
  // ...the copy the old checkered path left behind (a subset of its laps)...
  const shadow = nextRun(2);
  laps(shadow.id, [30, 31]);
  // ...an empty one...
  const empty = nextRun(3);
  // ...and a genuine re-run with different laps, which must survive.
  const rerun = nextRun(4);
  laps(rerun.id, [29.5, 30.5]);
  // A lone empty heat is not a duplicate and must survive too.
  const lone = raceStore.createHeat({ sessionId, roundNumber: 9, heatInRound: 1 });

  const preview = raceStore.tidyDuplicateHeats(eventId, { dryRun: true });
  assert.deepStrictEqual(preview.removed.map((r) => r.id).sort(), [shadow.id, empty.id].sort());
  assert.ok(raceStore.getHeat(shadow.id), "a dry run removes nothing");

  raceStore.tidyDuplicateHeats(eventId);
  assert.strictEqual(raceStore.getHeat(shadow.id), undefined);
  assert.strictEqual(raceStore.getHeat(empty.id), undefined);
  assert.strictEqual(raceStore.getHeat(real.id).runNumber, 1);
  assert.strictEqual(raceStore.getHeat(rerun.id).runNumber, 2, "survivors renumbered in order");
  assert.ok(raceStore.getHeat(lone.id));
});
