const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, testEvent } = require("./testHarness");
const { drawFor, tracedTrack } = require("./tracedTrack");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { run } = require("../db/db");

test("GET /api/events/active is null while no event is active, and makes none", async () => {
  const res = await request(server).get("/api/events/active");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.error, null);
  assert.strictEqual(res.body.data, null);
  assert.deepStrictEqual((await request(server).get("/api/events")).body.data, []);
});

test("full events CRUD round-trip", async () => {
  // Another event active first: the first event made becomes the active one.
  testEvent(raceStore);
  const create = await request(server).post("/api/events").send({ name: "Test Event" });
  assert.strictEqual(create.status, 200);
  const id = create.body.data.id;
  assert.ok(id);

  const list = await request(server).get("/api/events");
  assert.strictEqual(list.status, 200);
  assert.ok(list.body.data.some((e) => e.id === id));

  const getOne = await request(server).get(`/api/events/${id}`);
  assert.strictEqual(getOne.status, 200);
  assert.strictEqual(getOne.body.data.name, "Test Event");

  const update = await request(server).put(`/api/events/${id}`).send({ name: "Renamed Event" });
  assert.strictEqual(update.status, 200);
  assert.strictEqual(update.body.data.name, "Renamed Event");

  const del = await request(server).delete(`/api/events/${id}`);
  assert.strictEqual(del.status, 200);
  assert.strictEqual(del.body.data.success, true);

  const getAfterDelete = await request(server).get(`/api/events/${id}`);
  assert.strictEqual(getAfterDelete.status, 404);
  assert.strictEqual(getAfterDelete.body.data, null);
  assert.strictEqual(getAfterDelete.body.error.code, "NOT_FOUND");
});

test("the list says what each event came to: its pilots, its finished races, the last of them and its track", async () => {
  const create = async (name) => (await request(server).post("/api/events").send({ name })).body.data.id;
  const id = await create("Raced");
  const waiting = await create("Waiting");
  const pilotIds = ["ONE", "TWO"].map((code) => raceStore.createPilot({ name: `Counted ${code}`, code }).id);
  const entered = await request(server).patch(`/api/events/${id}/entrants`).send({ enter: pilotIds.map((pilotId) => ({ pilotId })) });
  assert.strictEqual(entered.status, 200, entered.body.error?.message);
  const race = (finishedAt, notARace = 0) => {
    const heat = raceStore.createHeat({ eventId: id, source: "feed", label: `Race at ${finishedAt}` });
    run("UPDATE heats SET finishedAt = @finishedAt, notARace = @notARace WHERE id = @id", { id: heat.id, finishedAt, notARace });
  };
  race("2026-05-02T14:00:00.000Z");
  race("2026-05-02T11:00:00.000Z");
  race("2026-05-03T09:00:00.000Z", 1);
  race(null);
  drawFor(raceStore, id, tracedTrack([[0.2, 0.2], [0.8, 0.2], [0.5, 0.8]]));

  const { data } = (await request(server).get("/api/events")).body;
  const cameTo = (eventId) => {
    const { pilots, races, lastRaceAt, trackName } = data.find((event) => event.id === eventId);
    return { pilots, races, lastRaceAt, trackName };
  };
  assert.deepStrictEqual(cameTo(id), { pilots: 2, races: 2, lastRaceAt: "2026-05-02T14:00:00.000Z", trackName: "Drawn" });
  assert.deepStrictEqual(cameTo(waiting), { pilots: 0, races: 0, lastRaceAt: null, trackName: null });
});

test("an event's channels, minimum lap and countdown save, blank puts back a new event's, a copy has them, and nonsense is refused", async () => {
  const { id, ...made } = (await request(server).post("/api/events").send({ name: "Rules" })).body.data;
  const rulesOf = ({ channelsMhz, minLapSeconds, countdown }) => ({ channelsMhz, minLapSeconds, countdown });
  const put = (body) => request(server).put(`/api/events/${id}`).send(body);
  const own = { channelsMhz: [5658, 5732], minLapSeconds: 8, countdown: "beeps" };
  assert.deepStrictEqual(rulesOf((await put(own)).body.data), own);
  assert.deepStrictEqual(rulesOf((await request(server).post(`/api/events/${id}/duplicate`)).body.data), own);

  const refused = await put({ channelsMhz: [5658, 5658] });
  assert.deepStrictEqual([refused.status, refused.body.error.message], [400, "The event has the same channel twice."]);
  assert.strictEqual((await put({ minLapSeconds: -1 })).status, 400);
  assert.strictEqual((await put({ countdown: "klaxon" })).status, 400);
  assert.deepStrictEqual(rulesOf((await put({ channelsMhz: null, minLapSeconds: null, countdown: null })).body.data), rulesOf(made));
});

test("activating an event makes it active", async () => {
  const create = await request(server).post("/api/events").send({ name: "Activation Test Event" });
  const id = create.body.data.id;
  const activate = await request(server).post(`/api/events/${id}/activate`);
  assert.strictEqual(activate.status, 200);
  assert.strictEqual(activate.body.data.isActive, 1);
});

// The last event can go, bringing back the Dashboard's demo bar; and with others left, none is
// made active in the deleted one's place.
test("deleting the active event leaves no event active, and the feed shows none", async () => {
  const kept = (await request(server).post("/api/events").send({ name: "Kept" })).body.data;
  const doomed = (await request(server).post("/api/events").send({ name: "Doomed" })).body.data;
  await request(server).post(`/api/events/${doomed.id}/activate`);
  assert.strictEqual(server.normalizedStore.getState().event.id, doomed.id);

  const del = await request(server).delete(`/api/events/${doomed.id}`);
  assert.strictEqual(del.status, 200);
  assert.strictEqual((await request(server).get("/api/events/active")).body.data, null);
  assert.ok((await request(server).get(`/api/events/${kept.id}`)).body.data, "the others are kept");
  assert.strictEqual(server.normalizedStore.getState().event.id, null);
});

// Race control holds the active event's race, staged or under way, on that event's timers, and the
// source files races under it; another event can go.
test("the active event can't be deleted, or another made active, while the timing source runs or is paused", async () => {
  const event = (await request(server).post("/api/events").send({ name: "In Use" })).body.data;
  const other = (await request(server).post("/api/events").send({ name: "Not In Use" })).body.data;
  await request(server).post(`/api/events/${event.id}/activate`);
  const running = (await request(server).post("/api/settings").send({ source: "mock", mockUpdateMs: 60000, sourceEnabled: true })).body.data;
  const save = (changes) => request(server).post("/api/settings").send({ ...running, ...changes });
  try {
    const refused = await request(server).delete(`/api/events/${event.id}`);
    assert.deepStrictEqual([refused.status, refused.body.error.code], [409, "SOURCE_RUNNING"]);
    assert.strictEqual((await save({ sourcePaused: true })).status, 200, "Pause");
    const whilePaused = await request(server).delete(`/api/events/${event.id}`);
    assert.deepStrictEqual([whilePaused.status, whilePaused.body.error.message], [409, "The timing source is paused, so the active event can't be deleted: stop it first"]);
    for (const switching of [
      request(server).post(`/api/events/${other.id}/activate`),
      request(server).post("/api/events").send({ name: "Made Active", isActive: true }),
      request(server).put(`/api/events/${other.id}`).send({ isActive: true }),
      request(server).put(`/api/events/${event.id}`).send({ isActive: false }),
    ]) {
      const kept = await switching;
      assert.deepStrictEqual([kept.status, kept.body.error?.message], [409, "The timing source is paused, so the active event can't change: stop it first"]);
    }
    assert.strictEqual((await request(server).get("/api/events/active")).body.data.id, event.id, "still the active one");
    assert.strictEqual((await request(server).put(`/api/events/${event.id}`).send({ location: "Hall" })).status, 200, "its other details can change");
    assert.strictEqual((await request(server).delete(`/api/events/${other.id}`)).status, 200, "another event goes");
  } finally {
    assert.strictEqual((await save({ sourceEnabled: false, sourcePaused: false })).status, 200, "Stop");
  }
  assert.strictEqual((await request(server).delete(`/api/events/${event.id}`)).status, 200, "stopped, it goes");
});

// The switch republishes the event, its judging queue, program and boards as one change.
// Sent one by one, a listener saw the new event under the old event's program name.
test("an event switch reaches the feed as one change", async () => {
  const create = await request(server).post("/api/events").send({ name: "Switch Target" });
  const id = create.body.data.id;
  raceStore.updateSession(raceStore.listSessions(id)[0].id, { name: "Target Qualifying" });

  const seen = [];
  const unsubscribe = server.normalizedStore.subscribe((state) => seen.push(state));
  await request(server).post(`/api/events/${id}/activate`);
  unsubscribe();

  const switched = seen.filter((state) => state.event.name === "Switch Target");
  assert.ok(switched.length > 0, "the switch was published");
  switched.forEach((state) => assert.strictEqual(state.session.sessionName, "Target Qualifying"));
});

test("PUT /api/events without a valid id returns 400", async () => {
  const res = await request(server).put("/api/events/not-a-number").send({ name: "x" });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.data, null);
  assert.strictEqual(res.body.error.code, "BAD_REQUEST");
});

// Organiser and location drive the pilot grid's title block ("<organiser> - <location>"
// above the event name). They describe the event, not the race, so they live in the DB
// rather than coming from the timing feed.
test("event organiser and location round-trip, and blank clears to null", async () => {
  const create = await request(server)
    .post("/api/events")
    .send({ name: "Branded Event", organiser: "BDRA", location: "Buckminster" });
  assert.strictEqual(create.status, 200);
  const id = create.body.data.id;
  assert.strictEqual(create.body.data.organiser, "BDRA");
  assert.strictEqual(create.body.data.location, "Buckminster");

  // Present in the list view too, which is what the admin screen reads.
  const list = await request(server).get("/api/events");
  const listed = list.body.data.find((e) => e.id === id);
  assert.strictEqual(listed.organiser, "BDRA");
  assert.strictEqual(listed.location, "Buckminster");

  const update = await request(server).put(`/api/events/${id}`).send({ organiser: "MultiGP" });
  assert.strictEqual(update.body.data.organiser, "MultiGP");
  assert.strictEqual(update.body.data.location, "Buckminster", "untouched field must survive");

  // Whitespace-only clears to null, so the overlay can test for a value rather than trim.
  const cleared = await request(server).put(`/api/events/${id}`).send({ organiser: "   " });
  assert.strictEqual(cleared.body.data.organiser, null);

  await request(server).delete(`/api/events/${id}`);
});

// The overlays draw in the active event's theme, so a change reaches them without a reload.
test("the active event's overlay theme reaches the feed when it changes, and an unknown one is refused", async () => {
  const { id } = (await request(server).post("/api/events").send({ name: "Themed", isActive: true })).body.data;
  const seen = [];
  const unsubscribe = server.normalizedStore.subscribe((state) => seen.push(state));
  const update = await request(server).put(`/api/events/${id}`).send({ overlayTheme: "light" });
  unsubscribe();
  assert.strictEqual(update.body.data.overlayTheme, "light");
  assert.ok(seen.some((state) => state.event.id === id && state.event.overlayTheme === "light"), "the theme was published");

  const unknown = await request(server).put(`/api/events/${id}`).send({ overlayTheme: "neon" });
  assert.strictEqual(unknown.status, 400);
  assert.strictEqual((await request(server).get(`/api/events/${id}`)).body.data.overlayTheme, "light");
});

// The customiser's values are written into the overlays' stylesheet, so only the tokens it
// offers, in a colour's or a length's shape, may be stored.
test("an event's picked theme values reach the feed, and anything that isn't a plain value is refused", async () => {
  const { id } = (await request(server).post("/api/events").send({ name: "Picked", isActive: true })).body.data;
  const seen = [];
  const unsubscribe = server.normalizedStore.subscribe((state) => seen.push(state));
  const values = { accent: "#d62839", "keyline-width": "0px" };
  const saved = await request(server).put(`/api/events/${id}`).send({ overlayThemeValues: values });
  unsubscribe();
  assert.deepStrictEqual(saved.body.data.overlayThemeValues, values);
  assert.ok(seen.some((state) => state.event.id === id && state.event.overlayThemeValues.accent === "#d62839"), "the values were published");

  for (const refused of [{ accent: "#fff; } body { color: red" }, { font: "Comic Sans" }, { radius: "999px" }, ["#d62839"]]) {
    const res = await request(server).put(`/api/events/${id}`).send({ overlayThemeValues: refused });
    assert.strictEqual(res.status, 400, JSON.stringify(refused));
  }
  assert.deepStrictEqual((await request(server).get(`/api/events/${id}`)).body.data.overlayThemeValues, values);
});

// The store merges plain objects, so a pick reset on the Colours view would otherwise stay on
// every overlay until the server restarted.
test("a picked theme value reset, or all of them, leaves the feed too", async () => {
  const { id } = (await request(server).post("/api/events").send({ name: "Reset", isActive: true })).body.data;
  const feedValues = () => server.normalizedStore.getState().event.overlayThemeValues;
  await request(server).put(`/api/events/${id}`).send({ overlayThemeValues: { panel: "#ff00ff", accent: "#d62839" } });
  assert.deepStrictEqual(feedValues(), { panel: "#ff00ff", accent: "#d62839" });
  await request(server).put(`/api/events/${id}`).send({ overlayThemeValues: { accent: "#d62839" } });
  assert.deepStrictEqual(feedValues(), { accent: "#d62839" });
  await request(server).put(`/api/events/${id}`).send({ overlayThemeValues: {} });
  assert.deepStrictEqual(feedValues(), {});
});

test("an event's say-it-as words round-trip, and blank clears to null", async () => {
  const { id, spokenName } = (await request(server).post("/api/events").send({ name: "Sayable", spokenName: " Say Able " })).body.data;
  assert.strictEqual(spokenName, "Say Able");
  const updated = (await request(server).put(`/api/events/${id}`).send({ spokenOrganiser: "B D R A", spokenLocation: "Buck Minster" })).body.data;
  assert.deepStrictEqual([updated.spokenName, updated.spokenOrganiser, updated.spokenLocation], ["Say Able", "B D R A", "Buck Minster"]);
  assert.strictEqual((await request(server).put(`/api/events/${id}`).send({ spokenName: " " })).body.data.spokenName, null);
});

// Duplicate copies what sets an event up and nothing it recorded.
test("a duplicated event has the original's setup, format and files, and none of its records", async () => {
  const LOOP = [
    [0.1, 0.8],
    [0.1, 0.2],
    [0.9, 0.2],
  ];

  const id = (await request(server).post("/api/events").send({ name: "Club night", organiser: "BDRA", location: "Hall", spokenName: "Club nite", scoringLaps: 2 })).body.data.id;
  await request(server).put(`/api/events/${id}`).send({ checkPads: true, overlayTheme: "light", overlayThemeValues: { accent: "#d62839" } });
  const [first] = raceStore.listSessions(id);
  raceStore.updateSession(first.id, { name: "Qualifying" });
  const finals = raceStore.createSession(id, { name: "Finals" });
  const graph = {
    nodes: { entrants: { type: "entrants" } },
    wires: [],
    frames: [
      { id: "q", sessionId: first.id },
      { id: "f", sessionId: finals.id },
    ],
  };
  const pilots = ["Copied one", "Copied two"].map((name) => raceStore.createPilot({ name, nickname: name }).id);
  const entered = { pilotIds: pilots, disciplines: [{ key: "out", name: "Tinywhoop", pilotIds: pilots }, { key: "d2", name: "5-inch", pilotIds: [pilots[1]] }], classes: ["Pro", "Sport"], classOf: { [pilots[0]]: "Pro" } };
  raceStore.saveEntered(id, entered);
  raceStore.saveFormatVersion(id, graph, { note: "first" });
  raceStore.saveFormatVersion(id, graph, { note: "second" });
  raceStore.lockLineup(id, "entrants", 0, pilots.map((pilotId) => ({ pilotId, frequencyMhz: 5658 + pilotId })), "hand");
  await request(server).post(`/api/events/${id}/penalty-types`).send({ name: "Cut a gate", kind: "laps", amount: 1 });
  const track = (await request(server).post("/api/tracks").send({ name: "Hall", ...tracedTrack(LOOP), useAt: [id] })).body.data;
  await request(server).put(`/api/events/${id}/overlay-css`).send({ css: ".grid { color: red; }" });
  const setupAt = (background, measuredAtMs) => ({ timerSlots: [{ inUse: true, background, measuredAtMs }] });
  const laprf = { id: raceStore.addTimer({ type: "laprf", address: "192.168.1.10" }) };
  raceStore.setEventTiming(id, { source: "race-control", raceControlTimers: [laprf], raceControlTimerSetups: { [`timer ${laprf.id}`]: setupAt(850, 1000), virtual: setupAt(843, null) } });

  const res = await request(server).post(`/api/events/${id}/duplicate`);
  assert.strictEqual(res.status, 200);
  const copy = res.body.data;
  assert.deepStrictEqual(
    [copy.name, copy.organiser, copy.location, copy.spokenName, copy.scoringLaps, copy.checkPads, copy.overlayTheme, copy.overlayThemeValues, copy.isActive],
    ["Club night (copy)", "BDRA", "Hall", "Club nite", 2, 1, "light", { accent: "#d62839" }, 0]
  );

  const sessions = raceStore.listSessions(copy.id);
  assert.deepStrictEqual(
    sessions.map(({ name, isActive, heatCount }) => [name, isActive, heatCount]),
    [
      ["Qualifying", 1, 0],
      ["Finals", 0, 0],
    ]
  );
  const { id: bareId } = (await request(server).post("/api/events").send({ name: "Bare" })).body.data;
  const hasFormat = new Map((await request(server).get("/api/events")).body.data.map((event) => [event.id, event.hasFormat]));
  assert.deepStrictEqual([hasFormat.get(copy.id), hasFormat.get(bareId)], [true, false]);
  const format = raceStore.getFormat(copy.id);
  assert.strictEqual(format.version, 1, "the current format, not its history");
  assert.deepStrictEqual(format.graph.nodes, graph.nodes);
  assert.deepStrictEqual(raceStore.getEntered(copy.id), entered);
  assert.deepStrictEqual(
    format.graph.frames.map((frame) => frame.sessionId),
    sessions.map((session) => session.id),
    "each frame on the copy's own session"
  );
  assert.deepStrictEqual(raceStore.listLineupLocks(copy.id), []);
  assert.deepStrictEqual(raceStore.listPenaltyTypes(copy.id).map(({ name, kind, amount }) => [name, kind, amount]), [["Cut a gate", "laps", 1]]);
  assert.strictEqual((await request(server).get(`/api/events/${copy.id}/track`)).body.data.id, track.id);
  assert.strictEqual((await request(server).get(`/api/events/${copy.id}/overlay-css`)).body.data.css, ".grid { color: red; }");
  const timing = raceStore.getEventTiming(copy.id);
  assert.deepStrictEqual([timing.source, timing.raceControlTimers], ["race-control", [laprf]]);
  assert.deepStrictEqual(
    timing.raceControlTimerSetups,
    { [`timer ${laprf.id}`]: setupAt(null, null), virtual: setupAt(843, null) },
    "the timer set up as it was, but its backgrounds to measure where the copy is; the virtual LapRF's are its own"
  );

  assert.strictEqual((await request(server).post("/api/events/999999/duplicate")).status, 400);
});
