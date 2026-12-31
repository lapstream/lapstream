const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const { handDrawnFormat, saveFormat } = require("./formatFixture");
const { realClock } = require("../services/clock");
const { LAPRF_SHAPE, blankSetup, keptByEvent } = require("../services/timing/timerSetup");
const { PARKED_MHZ } = require("../services/laprf/driver");
const { createVirtualLaprfServer } = require("../services/timing/virtualLaprf");
const { createMadeUpPilots } = require("../services/timing/madeUpPilots");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Race control's buttons over HTTP: refused while it isn't the source, a race staged once it is,
// a button that doesn't apply refused saying why, and nothing for anyone not signed in as an admin.

const command = (kind, fields = {}) => request(server).post("/api/race-control/commands").send({ kind, ...fields });

// The first event on the Race control page's stream, then the stream closed: its status, type,
// event and data.
function firstEvent() {
  return new Promise((resolve, reject) => {
    const req = http.get({ port: server.address().port, path: "/api/race-control/stream" }, (res) => {
      let text = "";
      res.on("data", (chunk) => {
        text += chunk;
        const match = text.match(/event: (\w+)\ndata: (.*)\n\n/);
        if (!match) return;
        req.destroy();
        resolve({ status: res.statusCode, type: res.headers["content-type"], event: match[1], data: JSON.parse(match[2]) });
      });
    });
    req.on("error", reject);
  });
}

test("race control's buttons", async () => {
  const off = await request(server).get("/api/race-control");
  assert.strictEqual(off.status, 409);
  assert.match(off.body.error.message, /Race control's timers aren't running/);

  const eventId = (await request(server).post("/api/events").send({ name: "Race control" })).body.data.id;
  await request(server).post(`/api/events/${eventId}/activate`);
  const sessionId = raceStore.listSessions(eventId)[0].id;
  const pilots = [];
  for (const nick of ["Ace", "Bee"]) pilots.push((await request(server).post("/api/pilots").send({ name: `RC ${nick}`, nickname: `RC-${nick}` })).body.data.id);
  saveFormat(raceStore, eventId, handDrawnFormat(sessionId, [pilots], { rankingMode: "race_result", raceDistance: 3 }));

  await request(server).post("/api/settings").send({ sourceEnabled: true, source: "race-control", raceControlTimers: [{ type: "virtual" }] });
  const staged = await request(server).get("/api/race-control");
  assert.strictEqual(staged.status, 200);
  assert.strictEqual(staged.body.data.state, "staged");
  assert.deepStrictEqual(
    staged.body.data.race.seats.map((seat) => [seat.pilotId, seat.timerSlot]),
    pilots.map((id, idx) => [id, idx + 1])
  );

  const stream = await firstEvent();
  assert.deepStrictEqual([stream.status, stream.type, stream.event, stream.data.state], [200, "text/event-stream", "race", "staged"]);
  assert.deepStrictEqual(stream.data.race.rules.laps, 3, "the race's rules, for the lanes");

  const threshold = await command("threshold", { pilotId: pilots[0], value: 900 });
  assert.deepStrictEqual(threshold.body.data.thresholds[1].map((entry) => entry.value), [800, 900]);
  await command("threshold", { pilotId: pilots[0], value: 800 });
  const unknown = await command("change");
  assert.deepStrictEqual([unknown.status, unknown.body.error.message], [409, 'Race control has no command "change"']);

  const started = await command("start");
  assert.deepStrictEqual([started.status, started.body.data.state], [200, "armed"]);
  const refused = await command("finalise");
  assert.deepStrictEqual([refused.status, refused.body.error.message], [409, "Only a race that has ended can be finalised, not one armed"]);
  const [{ frequencyMhz: theirs }] = staged.body.data.race.seats.slice(1);
  const giveChannel = () => request(server).put(`/api/events/${eventId}/format/nodes/group/lineups/0/channels`).send({ pilotId: pilots[0], frequencyMhz: theirs });
  const racing = await giveChannel();
  assert.deepStrictEqual([racing.status, racing.body.error.code], [409, "RACING"], "a pilot's channel can't change once their race is counting down");
  const ended = await command("end");
  assert.deepStrictEqual([ended.body.data.state, ended.body.data.ended.by], ["ended", "end-race"]);
  assert.strictEqual((await giveChannel()).status, 409, "nor before it is finalised");
  assert.strictEqual((await command("re-run")).body.data.state, "staged");
  const given = await giveChannel();
  assert.deepStrictEqual([given.status, given.body.data?.channelResult], [200, { swappedWith: pilots[1] }], JSON.stringify(given.body.error));
  const seats = (await request(server).get("/api/race-control")).body.data.race.seats;
  assert.deepStrictEqual(seats.map((seat) => seat.frequencyMhz), staged.body.data.race.seats.map((seat) => seat.frequencyMhz).reverse(), "the staged race is on them at once");

  const anonymous = await request(server).get("/api/race-control").set("Authorization", "Bearer nobody");
  assert.strictEqual(anonymous.status, 401);

  const notOurs = await request(server).post("/api/race-control/races/987654/changes").send({ undo: true });
  assert.deepStrictEqual([notOurs.status, notOurs.body.error.code], [404, "NO_RACE_LOG"]);

  await request(server).post("/api/settings").send({ sourceEnabled: false });
  assert.strictEqual((await command("start")).status, 409);
});

test("a split timer is stopped by itself and stays so until started again, through stopping them all; the start/finish timer can't be", async () => {
  const settings = (fields) => request(server).post("/api/settings").send(fields);
  const setStopped = (key, stopped) => request(server).put("/api/race-control/timers/stopped").send({ key, stopped });
  const listed = async () => (await request(server).get("/api/race-control/timers")).body.data.timers.map((timer) => [timer.key, timer.role, timer.stopped]);
  const running = async () => (await request(server).get("/api/feed")).body.data.raceControl.splits.map((split) => split.stopped);
  await settings({ source: "race-control", raceControlTimers: [{ type: "virtual" }, { type: "virtual", number: 2 }, { type: "virtual", number: 3 }], sourceEnabled: true });
  assert.deepStrictEqual(await running(), [false, false]);

  assert.deepStrictEqual((await setStopped("virtual 2", true)).body.data, ["virtual 2"]);
  assert.deepStrictEqual(await running(), [true, false], "while race control goes on");
  const refused = await setStopped("virtual", true);
  assert.deepStrictEqual([refused.status, refused.body.error.message], [400, "The start/finish timer can't be stopped by itself: stop all the timers instead"]);
  assert.strictEqual((await setStopped("timer 9999", true)).status, 404);

  await settings({ sourceEnabled: false });
  await settings({ sourceEnabled: true });
  assert.deepStrictEqual(await running(), [true, false]);
  assert.deepStrictEqual(await listed(), [["virtual", "Start/finish line", false], ["virtual 2", "Split 1", true], ["virtual 3", "Split 2", false]]);
  await setStopped("virtual 2", false);
  assert.deepStrictEqual(await running(), [false, false]);

  await setStopped("virtual 3", true);
  await settings({ sourceEnabled: false });
  await settings({ raceControlTimers: [{ type: "virtual" }] });
  assert.deepStrictEqual(raceStore.getEventTiming(raceStore.getActiveEvent().id).raceControlStoppedTimers, [], "a timer taken away isn't left stopped");
});

test("the timer's setup reads while stopped, saves through its own route leaving the race staged, and a settings save keeps it", async () => {
  const firstTimer = async () => (await request(server).get("/api/race-control/timers")).body.data.timers[0];
  const stopped = await firstTimer();
  assert.deepStrictEqual(
    [stopped.key, stopped.type, stopped.role, stopped.setup.timerSlots.length, stopped.setup.timerSlots[0].background],
    ["virtual", "virtual", "Start/finish line", 8, 843],
    "read while race control is stopped, as it would start"
  );
  // The setup as the Timing page sends it, `change(idx)` made to timer slot idx + 1, at
  // `receivers`' gains.
  const edit = (change, receivers = stopped.setup.receivers) => ({ key: "virtual", timerSlots: stopped.setup.timerSlots.map(({ inUse, threshold }, idx) => ({ inUse, threshold, ...change(idx) })), receivers });
  assert.strictEqual((await request(server).put("/api/race-control/timer").send(edit(() => ({})))).status, 409, "changed only while race control runs");
  assert.strictEqual((await request(server).post("/api/race-control/timer/backgrounds").send({ key: "virtual" })).status, 409);

  await request(server).post("/api/settings").send({ sourceEnabled: true, source: "race-control" });
  const bad = await request(server).put("/api/race-control/timer").send(edit((idx) => (idx === 3 ? { threshold: 0 } : {})));
  assert.deepStrictEqual([bad.status, bad.body.error.message], [400, "Timer slot 4's default threshold must be a whole number from 100 to 3000"]);
  const gains = stopped.setup.receivers.map((receiver, idx) => (idx === 0 ? { gain: 40 } : receiver));
  const saved = await request(server).put("/api/race-control/timer").send(edit((idx) => (idx === 0 ? { threshold: 950 } : {}), gains));
  assert.deepStrictEqual([saved.status, saved.body.data.receivers[0].gain, saved.body.data.timerSlots[0].threshold], [200, 40, 950]);
  const race = (await request(server).get("/api/race-control")).body.data;
  assert.deepStrictEqual([race.state, race.thresholds[1].at(-1).value], ["staged", 950], "the staged race staged again at it");
  assert.strictEqual((await firstTimer()).setup.timerSlots[0].threshold, 950, "the list has it while race control runs");

  const kept = () => raceStore.getEventTiming(raceStore.getActiveEvent().id).raceControlTimerSetups.virtual;
  const levels = () => raceStore.listProfiles()[0].levels.virtual;
  assert.deepStrictEqual(kept().timerSlots[0], { inUse: true, background: 843, measuredAtMs: null }, "the event keeps its backgrounds and timer slots in use");
  assert.deepStrictEqual([levels().timerSlots[0], levels().receivers[0]], [{ threshold: 950 }, { gain: 40 }], "and its profile the levels");
  await request(server).post("/api/settings").send({ recordingPostRollSeconds: 12 });
  assert.strictEqual(levels().timerSlots[0].threshold, 950, "a settings save from another page leaves it");

  await request(server).post("/api/settings").send({ sourceEnabled: false });
  assert.strictEqual((await firstTimer()).setup.timerSlots[0].threshold, 950, "read back once race control stops");
  await request(server).post("/api/settings").send({ sourceEnabled: true, source: "race-control" });
  const again = (await request(server).get("/api/race-control")).body.data;
  assert.strictEqual(again.thresholds[1].at(-1).value, 950, "race control starts again from it");
  await request(server).post("/api/settings").send({ sourceEnabled: false });
});

test("race control's timers are listed with their place on the course and the key their setup is kept under", async () => {
  await request(server).post("/api/settings").send({ raceControlTimers: [{ type: "laprf", address: "192.168.1.10" }] });
  const { timers, measureMs } = (await request(server).get("/api/race-control/timers")).body.data;
  const [{ id }] = timers;
  assert.deepStrictEqual(
    timers.map(({ key, name, type, address, role }) => ({ key, name, type, address, role })),
    [{ key: `timer ${id}`, name: "LapRF 1", type: "laprf", address: "192.168.1.10", role: "Start/finish line" }]
  );
  assert.deepStrictEqual([timers[0].setup.timerSlots[0].background, measureMs > 0], [null, true], "a LapRF's backgrounds aren't known until measured");
  assert.deepStrictEqual(timers[0].timerFields, [], "nothing set for a whole LapRF");

  await request(server).post("/api/settings").send({ raceControlTimers: [{ type: "fpvgate", address: "192.168.7.1" }] });
  const [fpvgate] = (await request(server).get("/api/race-control/timers")).body.data.timers;
  assert.deepStrictEqual([fpvgate.key, fpvgate.name, fpvgate.address], [`timer ${fpvgate.id}`, "FPVGate 1", "192.168.7.1"]);
  assert.deepStrictEqual(
    [fpvgate.setup.timerSlots.length, fpvgate.setup.receivers.length, fpvgate.timerFields.map(({ name }) => name)],
    [8, 1, ["exitBelowPercent"]],
    "eight timer slots, one receiver, and its exit percentage for the whole timer"
  );
  const [enter] = fpvgate.setup.timerSlots;
  assert.ok(enter.threshold <= fpvgate.timerSlotFields[0].highest && enter.threshold < timers[0].setup.timerSlots[0].threshold, "its enter on its own levels, not at a LapRF's starting threshold");
  await request(server).post("/api/settings").send({ raceControlTimers: [] });
  assert.deepStrictEqual((await request(server).get("/api/race-control/timers")).body.data.timers, []);
  await request(server).post("/api/settings").send({ raceControlTimers: [{ type: "virtual" }] });
});

test("an event can use an earlier one's timers, set up as they were but with their backgrounds to measure", async () => {
  const settingsNow = async () => (await request(server).get("/api/settings")).body.data;
  const others = async () => (await request(server).get("/api/race-control/timers/other-events")).body.data;
  const take = (eventId) => request(server).post("/api/race-control/timers/from-event").send({ eventId });
  const home = raceStore.getActiveEvent().id;
  const [laprf, split, unused] = [["laprf", "Club LapRF"], ["fpvgate", "Spare FPVGate"], ["laprf", "Old LapRF"]].map(([type, name], idx) => ({ id: raceStore.addTimer({ type, name, address: `10.0.0.${idx + 1}` }) }));
  const [laprfKey, unusedKey] = [laprf, unused].map(({ id }) => `timer ${id}`);
  const setup = keptByEvent(blankSetup(LAPRF_SHAPE, { backgrounds: Array(8).fill(850) }));
  setup.timerSlots[0].inUse = false;
  const nationals = raceStore.createEvent({ name: "Nationals" }).id;
  raceStore.setEventTiming(nationals, { source: "race-control", raceControlTimers: [laprf, { ...split, timingPoint: "theirs" }], raceControlTimerSetups: { [laprfKey]: setup, [unusedKey]: setup } });
  const followed = raceStore.createEvent({ name: "Timed by another system" }).id;
  raceStore.setEventTiming(followed, { source: "race-frame-url", raceControlTimers: [laprf] });
  raceStore.setEventTiming(raceStore.createEvent({ name: "A demo" }).id, { source: "race-control", raceControlTimers: [{ type: "virtual" }] });

  assert.deepStrictEqual(await others(), [{ eventId: nationals, name: "Nationals", timers: ["Club LapRF", "Spare FPVGate"] }], "only one with a timer of its own under race control");
  assert.strictEqual((await take(followed)).status, 400);
  assert.strictEqual((await take(nationals)).status, 200);
  const settings = await settingsNow();
  assert.deepStrictEqual([settings.eventId, settings.source, settings.raceControlTimers.map(({ id, timingPoint }) => [id, timingPoint])], [home, "race-control", [[laprf.id, undefined], [split.id, undefined]]], "with no timing point, as the track isn't theirs");
  const [first] = settings.raceControlTimerSetups[laprfKey].timerSlots;
  assert.deepStrictEqual([first.inUse, first.background], [false, null]);
  assert.ok("virtual" in settings.raceControlTimerSetups && !(unusedKey in settings.raceControlTimerSetups), "beside this event's own setups, and only the timers in use there");
  assert.strictEqual(raceStore.getEventTiming(nationals).raceControlTimerSetups[laprfKey].timerSlots[0].background, 850, "that event's as it was");

  await request(server).post("/api/settings").send({ raceControlTimers: [{ type: "virtual" }], sourceEnabled: true });
  const running = await take(nationals);
  assert.deepStrictEqual([running.status, running.body.error.code], [409, "SOURCE_RUNNING"]);
  await request(server).post("/api/settings").send({ sourceEnabled: false });
});

test("a format saved on the Format page reaches the race staged", async () => {
  await request(server).post("/api/settings").send({ sourceEnabled: true, source: "race-control" });
  const eventId = (await request(server).get("/api/events/active")).body.data.id;
  assert.strictEqual((await request(server).get("/api/race-control")).body.data.race.rules.timeLimitMs, null);
  const { graph, version } = raceStore.getFormat(eventId);
  graph.nodes.group.timeLimitSeconds = 90;
  const saved = await request(server).put(`/api/events/${eventId}/format`).send({ graph, baseVersion: version });
  assert.strictEqual(saved.status, 200);
  const race = (await request(server).get("/api/race-control")).body.data;
  assert.deepStrictEqual([race.state, race.race.rules.timeLimitMs], ["staged", 90000]);
  await request(server).post("/api/settings").send({ sourceEnabled: false });
});

test("on a LapRF at an address, race control connects to it and tunes it for the race staged", async () => {
  // The virtual LapRF on a port stands in for a LapRF on the network.
  const laprf = createVirtualLaprfServer({ clock: realClock, pilots: createMadeUpPilots({ clock: realClock }) });
  const { port } = await laprf.listen();
  try {
    const started = await request(server)
      .post("/api/settings")
      .send({ source: "race-control", raceControlTimers: [{ type: "laprf", address: `127.0.0.1:${port}` }], sourceEnabled: true });
    assert.strictEqual(started.status, 200);
    assert.strictEqual((await request(server).get("/api/race-control")).body.data.state, "staged");
    const feed = (await request(server).get("/api/feed")).body.data;
    assert.strictEqual(feed.raceControl.timer.key, `timer ${started.body.data.raceControlTimers[0].id}`, "the race bar's timer names its setup, for the timer pill's link");
    const parked = () => laprf.device.tuning().map((timerSlot) => timerSlot.frequencyMhz === PARKED_MHZ);
    // Up to 8 s: the driver's 14 records go a quarter of a second apart.
    for (let tries = 0; tries < 160 && parked().join() !== "false,false,true,true,true,true,true,true"; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.deepStrictEqual(parked(), [false, false, true, true, true, true, true, true], "the two seats tuned, every other timer slot parked");
  } finally {
    // Stopped first: a running source's timer can't change.
    await request(server).post("/api/settings").send({ sourceEnabled: false });
    await request(server).post("/api/settings").send({ raceControlTimers: [{ type: "virtual" }] });
    await laprf.close();
  }
});
