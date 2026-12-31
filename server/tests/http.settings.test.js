const fs = require("node:fs");
const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { asChosen, bootServer, testEvent } = require("./testHarness");
const { tracedTrack } = require("./tracedTrack");

const server = bootServer();
const raceStore = require("../services/raceStore");

const settingsNow = async () => (await request(server).get("/api/settings")).body.data;

test("GET /api/settings on a fresh install: nothing chosen to time the races, and stopped", async () => {
  const res = await request(server).get("/api/settings");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.sourceEnabled, false);
  assert.strictEqual(res.body.data.source, "none");
  assert.deepStrictEqual(res.body.data.raceControlTimers, [], "nor any timer for race control");
});

test("starting is refused while nothing is chosen", async () => {
  const refused = await request(server).post("/api/settings").send({ sourceEnabled: true });
  assert.deepStrictEqual([refused.status, refused.body.error.message], [400, "Choose how the races are timed before starting"]);
  assert.strictEqual((await settingsNow()).sourceEnabled, false, "and nothing started");
});

test("with no event active there is nothing to keep the timing, so choosing it is refused; this computer's own settings save", async () => {
  const send = (fields) => request(server).post("/api/settings").send(fields);
  assert.strictEqual((await settingsNow()).eventId, null);
  const refused = await send({ source: "race-control", raceControlTimers: [{ type: "virtual" }] });
  assert.deepStrictEqual([refused.status, refused.body.error.code], [409, "NO_EVENT"]);
  assert.strictEqual((await send({ recordingPostRollSeconds: 14 })).status, 200);
  // The event the rest of the tests run at.
  testEvent(raceStore);
});

test("each event keeps its own timing, and a page left open on another event can't save over it", async () => {
  const send = (fields) => request(server).post("/api/settings").send(fields);
  const laprf = [{ type: "laprf", address: "192.168.1.10" }];
  const first = (await send({ source: "race-control", raceControlTimers: laprf, recordingPostRollSeconds: 21 })).body.data;
  const other = (await request(server).post("/api/events").send({ name: "Somewhere else", isActive: true })).body.data;
  try {
    const there = await settingsNow();
    assert.deepStrictEqual([there.eventId, there.source, there.raceControlTimers], [other.id, "none", []], "a new event starts with no timers");
    assert.strictEqual(there.recordingPostRollSeconds, 21, "the computer's settings are every event's");

    const stale = await send({ ...first, sourceEnabled: true });
    assert.deepStrictEqual([stale.status, stale.body.error.code], [409, "EVENT_CHANGED"]);
    assert.deepStrictEqual((await settingsNow()).raceControlTimers, [], "nothing of the first event's saved here");
    await send({ source: "mock" });
  } finally {
    await request(server).post(`/api/events/${first.eventId}/activate`);
  }
  const back = await settingsNow();
  assert.deepStrictEqual([back.source, asChosen(back.raceControlTimers)], ["race-control", laprf], "the first event's as it was left");
  const events = JSON.stringify((await request(server).get("/api/events")).body.data);
  assert.ok(!events.includes("192.168.1.10"), "the events, open to read, don't give the timers' addresses");
  await send({ source: "none", raceControlTimers: [], recordingPostRollSeconds: 10 });
});

test("a running or paused source's settings can't change until it stops, though Pause and Stop send them all", async () => {
  const running = (await request(server).post("/api/settings").send({ source: "mock", mockUpdateMs: 60000, sourceEnabled: true })).body.data;
  // As the Timing page saves: every one of its fields, with the change.
  const save = (changes) => request(server).post("/api/settings").send({ ...running, ...changes });
  try {
    for (const change of [{ source: "race-control" }, { mockRaceLaps: running.mockRaceLaps + 1 }, { raceControlTimers: [{ type: "virtual" }] }]) {
      const refused = await save(change);
      assert.deepStrictEqual([refused.status, refused.body.error.code], [409, "SOURCE_RUNNING"], JSON.stringify(change));
    }
    assert.strictEqual((await save({ sourcePaused: true })).status, 200, "Pause");
    const whilePaused = await save({ sourcePaused: true, mockRaceLaps: running.mockRaceLaps + 1 });
    assert.deepStrictEqual([whilePaused.status, whilePaused.body.error.message], [409, "The timing source is paused, so its settings can't change: stop it first"]);
    assert.strictEqual((await save({ sourcePaused: true, recordingPostRollSeconds: 12 })).status, 200, "a setting no source holds");
    assert.deepStrictEqual([(await settingsNow()).source, (await settingsNow()).mockRaceLaps], ["mock", running.mockRaceLaps], "nothing refused was kept");
  } finally {
    assert.strictEqual((await save({ sourceEnabled: false, sourcePaused: false })).status, 200, "Stop");
  }
  assert.strictEqual((await request(server).post("/api/settings").send({ source: "race-control" })).status, 200, "stopped, it changes");
});

test("POST /api/settings merges a benign field change without enabling the source", async () => {
  // sourceEnabled intentionally left false/unset here — enabling it would start a real
  // adapter (file watcher/mock timer) that this test suite doesn't want running.
  const res = await request(server).post("/api/settings").send({ raceFramePollMs: 2500 });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.raceFramePollMs, 2500);
  assert.strictEqual(res.body.data.sourceEnabled, false);

  const getAfter = await request(server).get("/api/settings");
  assert.strictEqual(getAfter.body.data.raceFramePollMs, 2500);
});

test("race control's timers are kept in course order; starting needs one, and a LapRF or an FPVGate its address", async () => {
  const send = (fields) => request(server).post("/api/settings").send(fields);
  const none = await send({ source: "race-control", raceControlTimers: [], sourceEnabled: true });
  assert.deepStrictEqual([none.status, none.body.error.message], [400, "Choose race control's timer before starting it"]);
  const kept = await send({ raceControlTimers: [{ type: "laprf", address: " 192.168.1.10 ", note: "not kept" }] });
  const [laprf] = kept.body.data.raceControlTimers;
  assert.deepStrictEqual([laprf.type, laprf.address, "note" in laprf], ["laprf", "192.168.1.10", false]);
  const fpvgate = await send({ source: "race-control", raceControlTimers: [{ type: "fpvgate", address: "  " }], sourceEnabled: true });
  assert.deepStrictEqual([fpvgate.status, fpvgate.body.error.message], [400, "Give the timer's address"]);
  assert.strictEqual((await settingsNow()).sourceEnabled, false, "and nothing started");
  const fpvgateKept = await send({ raceControlTimers: [{ type: "fpvgate", address: " 192.168.7.1 " }] });
  assert.deepStrictEqual(asChosen(fpvgateKept.body.data.raceControlTimers), [{ type: "fpvgate", address: "192.168.7.1" }]);
  const pasted = await send({ raceControlTimers: [{ type: "rotorhazard", address: "http://192.168.1.20:5000/settings" }] });
  assert.deepStrictEqual(asChosen(pasted.body.data.raceControlTimers), [{ type: "rotorhazard", address: "192.168.1.20:5000" }], "a web address keeps only the timer's");
  const twoLines = await send({ raceControlTimers: [{ type: "rotorhazard", address: "192.168.1.20:5000/settings\nand more" }] });
  assert.deepStrictEqual(asChosen(twoLines.body.data.raceControlTimers), [{ type: "rotorhazard", address: "192.168.1.20:5000" }], "whatever follows the first slash");
  await send({ raceControlTimers: [laprf] });
  const before = (await request(server).get("/api/timers")).body.data.timers.length;
  for (const refused of [{ type: "stopwatch" }, { type: "laprf", address: "" }, { id: 9999 }]) assert.strictEqual((await send({ raceControlTimers: [refused] })).status, 400, JSON.stringify(refused));
  assert.deepStrictEqual((await settingsNow()).raceControlTimers, [laprf], "nothing refused was kept");
  assert.strictEqual((await request(server).get("/api/timers")).body.data.timers.length, before, "nor added to your timers");
  await send({ source: "race-control", raceControlTimers: [{ type: "virtual" }] });
});

test("split timers: different types in one race, no timer twice, each with its address, and a virtual one only behind a virtual start/finish timer", async () => {
  const send = (fields) => request(server).post("/api/settings").send({ source: "race-control", ...fields });
  const refusal = async (fields) => (await send(fields)).body.error?.message;
  const laprf = { type: "laprf", address: "192.168.1.10" };
  const fpvgate = { type: "fpvgate", address: "192.168.7.1" };
  assert.deepStrictEqual(asChosen((await send({ raceControlTimers: [laprf, fpvgate] })).body.data.raceControlTimers), [laprf, fpvgate]);
  assert.match(await refusal({ raceControlTimers: [laprf, fpvgate, fpvgate] }), /Two timers have the address 192\.168\.7\.1/);
  assert.match(await refusal({ raceControlTimers: [{ type: "virtual" }, { type: "virtual" }] }), /same virtual timer is there twice/);
  assert.match(await refusal({ raceControlTimers: [laprf, { type: "rotorhazard", address: "" }], sourceEnabled: true }), /Give the timer's address/);
  assert.match(await refusal({ raceControlTimers: [laprf, { type: "virtual" }], sourceEnabled: true }), /virtual split timer only works with a virtual timer on the start\/finish line/);
  assert.strictEqual((await settingsNow()).sourceEnabled, false);
  await send({ source: "race-control", raceControlTimers: [{ type: "virtual" }] });
});

test("starting a race-frame source needs its file or URL, each empty by default", async () => {
  const settings = (await request(server).get("/api/settings")).body.data;
  assert.deepStrictEqual([settings.raceFramePath, settings.raceFrameUrl, settings.replayPath], ["", "", ""]);
  for (const [source, message] of [
    ["race-frame-file", "Give the race frame file's path before starting it"],
    ["race-frame-url", "Give the race frame's URL before starting it"],
    ["race-frame-replay", "Give the replay file's path before starting it"],
  ]) {
    const refused = await request(server).post("/api/settings").send({ source, sourceEnabled: true });
    assert.deepStrictEqual([refused.status, refused.body.error.message], [400, message]);
  }
  assert.strictEqual((await request(server).get("/api/settings")).body.data.sourceEnabled, false, "and nothing started");
  await request(server).post("/api/settings").send({ source: "race-control" });
});

test("POST /api/settings with an invalid source returns 400", async () => {
  const res = await request(server).post("/api/settings").send({ source: "not-a-real-source" });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(res.body.error.code, "BAD_REQUEST");
});

test("overlay-order GET/POST round-trip", async () => {
  const get = await request(server).get("/api/overlay-order");
  assert.strictEqual(get.status, 200);
  assert.ok(Array.isArray(get.body.data.overlayFrequencyOrder));

  const post = await request(server)
    .post("/api/overlay-order")
    .send({ overlayFrequencyOrder: [5658, 5695, 5732] });
  assert.strictEqual(post.status, 200);
  assert.deepStrictEqual(post.body.data.overlayFrequencyOrder, [5658, 5695, 5732]);

  const getAfter = await request(server).get("/api/overlay-order");
  assert.deepStrictEqual(getAfter.body.data.overlayFrequencyOrder, [5658, 5695, 5732]);
});

test("overlay-order video slots round-trip and derive the shared order", async () => {
  // Slot 3 empty, and 5658 repeated in slot 5 -- a channel holds one slot only.
  const slots = [5658, 5695, null, 5769, 5658, 5843];
  const post = await request(server).post("/api/overlay-order").send({ overlayVideoSlots: slots });
  assert.strictEqual(post.status, 200);
  const expectedSlots = [5658, 5695, null, 5769, null, 5843, null, null, null];
  assert.deepStrictEqual(post.body.data.overlayVideoSlots, expectedSlots);
  assert.deepStrictEqual(post.body.data.overlayFrequencyOrder.slice(0, 5), [5658, 5695, 5769, 5843, 5732]);

  const getAfter = await request(server).get("/api/overlay-order");
  assert.deepStrictEqual(getAfter.body.data.overlayVideoSlots, expectedSlots);
});

test("split timers take the track map's timing points as they are saved, and keep them while the timing runs", async () => {
  const { eventId } = await settingsNow();
  const drawn = (...ids) => raceStore.saveEventTrack(eventId, tracedTrack([[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]], ids.map((id, idx) => ({ id, at: [0.2 + 0.1 * idx, 0.1] }))));
  const [first, second] = [{ type: "virtual", number: 2 }, { type: "virtual", number: 3 }];
  const save = async (fields) => (await request(server).post("/api/settings").send({ source: "race-control", ...fields })).body.data.raceControlTimers.slice(1).map(({ timingPoint }) => timingPoint);
  drawn("a", "b", "c");
  assert.deepStrictEqual(await save({ raceControlTimers: [{ type: "virtual" }, first, second] }), ["a", "b"]);
  assert.deepStrictEqual(await save({ raceControlTimers: [{ type: "virtual" }, first, { ...second, timingPoint: "c" }] }), ["a", "c"], "one left empty between them");

  assert.deepStrictEqual(await save({ sourceEnabled: true }), ["a", "c"]);
  drawn("b", "c");
  assert.deepStrictEqual(await save({}), ["a", "c"], "not settled again while it runs");
  const { timers, timingPoints } = (await request(server).get("/api/race-control/timers")).body.data;
  assert.deepStrictEqual([timers.map((timer) => timer.timingPoint), timingPoints], [[null, "b", "c"], ["b", "c"]], "though the page shows where they stand on the map now");
  assert.deepStrictEqual(await save({ sourceEnabled: false }), ["a", "c"]);
  assert.deepStrictEqual(await save({}), ["b", "c"]);

  raceStore.saveEventTrack(eventId, tracedTrack([]));
  assert.deepStrictEqual(await save({ raceControlTimers: [{ type: "virtual" }] }), []);
});

test("POST /api/settings leaves the saved video slots alone", async () => {
  const slots = [5880, null, 5917, null, null, null, null, null, null];
  await request(server).post("/api/overlay-order").send({ overlayVideoSlots: slots });
  const res = await request(server).post("/api/settings").send({ raceFramePollMs: 3000 });
  assert.strictEqual(res.status, 200);
  const getAfter = await request(server).get("/api/overlay-order");
  assert.deepStrictEqual(getAfter.body.data.overlayVideoSlots, slots);
  // The file, not only memory: the settings save rewrites it from scratch.
  const onDisk = JSON.parse(fs.readFileSync(process.env.SETTINGS_PATH, "utf8"));
  assert.deepStrictEqual(onDisk.overlayVideoSlots, slots);
});

test("GET /api/status reflects the same settings state", async () => {
  const res = await request(server).get("/api/status");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.data.config.configuredSource, (await settingsNow()).source);
  assert.ok(res.body.data.recording);
});

test("a race feed's address, which may hold a key, is in the status only for an admin", async () => {
  const send = (body) => request(server).post("/api/settings").send(body).expect(200);
  await send({ sourceEnabled: false });
  await send({ source: "race-frame-url", raceFrameUrl: "http://127.0.0.1:9/feed?key=made-up-key" });
  // A cookie that is no session, so the harness doesn't sign the request in.
  const open = await request(server).get("/api/status").set("Cookie", "none=1");
  assert.strictEqual(open.status, 200);
  assert.ok(open.body.data.connection.wsPort !== undefined, "the overlays still find the live feed");
  assert.doesNotMatch(open.text, /made-up-key/);
  assert.match((await request(server).get("/api/status")).text, /made-up-key/);
});

test("a web page can't change which program records, nor have it do more than read a capture device", async () => {
  const before = await settingsNow();
  const send = (body) => request(server).post("/api/settings").send(body);
  const path = await send({ recordingFfmpegPath: "C:/Windows/System32/whoami.exe" });
  assert.strictEqual(path.status, 400);
  assert.match(path.body.error.message, /config\.json/);
  assert.strictEqual((await send({ recordingInputArgs: "-f dshow -i video=x -y C:/out.mp4" })).status, 400);
  const after = await settingsNow();
  assert.deepStrictEqual([after.recordingFfmpegPath, after.recordingInputArgs], [before.recordingFfmpegPath, before.recordingInputArgs]);

  // The page sends the path back as it is with every save.
  const taken = await send({ recordingFfmpegPath: before.recordingFfmpegPath, recordingInputArgs: "-f dshow -i video=x" });
  assert.strictEqual(taken.status, 200);
  assert.strictEqual(taken.body.data.recordingInputArgs, "-f dshow -i video=x");
});
