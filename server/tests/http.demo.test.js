const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, testEvent } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// The event the tests run at: a server starts with none.
testEvent(raceStore);

// The Dashboard's "Try the demo": an active event of twelve made-up pilots in four teams and two
// qualifying line-ups of six, qualifying's first round already raced, race control started on the
// virtual LapRF with the next race staged, and a second demo racing the same pilots rather than
// adding more. It never overrides a timing choice: refused while a source runs, and asking before
// it replaces one.

const get = async (path) => (await request(server).get(path)).body.data;
const isImage = async (path) => (await request(server).get(path)).status === 200;

test("the demo makes an event ready to race, unasked with nothing chosen, and a second one reuses its pilots", async () => {
  const before = (await get("/api/events/active")).id;
  assert.deepStrictEqual(await get("/api/demo"), { refused: null, switches: null }, "nothing to refuse or ask");
  assert.strictEqual((await get("/api/feed")).event.hasFormat, false, "the first run's event has no format");

  const res = await request(server).post("/api/demo");
  try {
    assert.strictEqual(res.status, 200);
    const event = res.body.data;
    assert.strictEqual(event.name, "Demo event");
    assert.notStrictEqual(event.id, before);
    assert.strictEqual((await get("/api/events/active")).id, event.id, "made active");
    assert.strictEqual((await get("/api/feed")).event.hasFormat, true);

    const pilots = await get("/api/pilots");
    assert.strictEqual(pilots.length, 12);
    assert.ok(pilots.every((pilot) => pilot.teamId), "each pilot on a team");
    const teams = await get("/api/teams");
    assert.strictEqual(teams.length, 4);
    for (const pilot of pilots) assert.ok(await isImage(`/media/headshot?id=${pilot.id}`), `${pilot.nickname} has a headshot`);
    for (const team of teams) assert.ok(await isImage(`/media/teamLogo?id=${team.id}`), `${team.name} has a logo`);
    const track = await get(`/api/events/${event.id}/track`);
    assert.ok(track.layout && track.points.length >= 3, "the track has its layout and racing line");

    const view = await get(`/api/events/${event.id}/format`);
    assert.deepStrictEqual(
      view.evaluation.nodes.qualifying.lineups.map((lineup) => lineup.seats.length),
      [6, 6]
    );
    assert.strictEqual(raceStore.listHeats(event.id).length, 2, "qualifying's first round raced");
    const { title, lineups } = view.graph.nodes.finals;
    assert.deepStrictEqual([title, lineups.map((lineup) => lineup.label)], ["Finals", ["A Final"]], "a group that can take more finals");

    const settings = await get("/api/settings");
    assert.deepStrictEqual([settings.source, settings.raceControlTimers, settings.sourceEnabled], ["race-control", [{ type: "virtual" }], true]);
    const control = await get("/api/race-control");
    assert.strictEqual(control.state, "staged");
    assert.strictEqual(control.race.roundNumber, 2, "the second round's first heat is next");
    assert.deepStrictEqual(control.race.seats.map((seat) => seat.frequencyMhz), event.channelsMhz, "a seat on each of the event's channels");
    assert.ok(!view.evaluation.checks.some((check) => check.code === "channels"), "and enough for every race");

    const events = raceStore.listEvents().length;
    assert.deepStrictEqual(await get("/api/demo"), { refused: "The timing source is running, so the demo can't switch it: stop it first", switches: null });
    const running = await request(server).post("/api/demo");
    assert.deepStrictEqual([running.status, running.body.error.code], [409, "SOURCE_RUNNING"]);
    assert.strictEqual(raceStore.listEvents().length, events, "refused, it makes no event");

    await request(server).post("/api/settings").send({ sourceEnabled: false });
    const again = await request(server).post("/api/demo");
    assert.strictEqual(again.status, 200, "stopped on the virtual LapRF, it replaces no choice");
    assert.notStrictEqual(again.body.data.id, event.id);
    assert.strictEqual((await get("/api/pilots")).length, 12, "the same twelve pilots");
  } finally {
    await request(server).post("/api/settings").send({ sourceEnabled: false });
  }
});

test("before replacing a timing choice the demo asks, saying what it switches, and makes nothing until told", async () => {
  const settings = () => get("/api/settings");
  for (const [choice, sentence] of [
    [{ source: "mock" }, "This switches the timing from the mock race to race control on the virtual LapRF"],
    [
      { source: "race-control", raceControlTimers: [{ type: "laprf", address: "192.168.1.10" }] },
      "This switches the timing from the LapRF at 192.168.1.10 to the virtual LapRF",
    ],
  ]) {
    await request(server).post("/api/settings").send({ sourceEnabled: false, ...choice });
    const setups = (await settings()).raceControlTimerSetups;
    const events = raceStore.listEvents().length;
    assert.deepStrictEqual(await get("/api/demo"), { refused: null, switches: sentence }, "the Dashboard asks before posting");
    const asked = await request(server).post("/api/demo");
    assert.deepStrictEqual([asked.status, asked.body.error.code, asked.body.error.message], [409, "SWITCHES_TIMING", sentence]);
    assert.strictEqual(raceStore.listEvents().length, events, "asking, it makes no event");
    assert.strictEqual((await settings()).source, choice.source, "and changes no timing");

    const told = await request(server).post("/api/demo").send({ switchTiming: true });
    try {
      assert.strictEqual(told.status, 200);
      const after = await settings();
      assert.deepStrictEqual([after.source, after.raceControlTimers], ["race-control", [{ type: "virtual" }]]);
      assert.deepStrictEqual(after.raceControlTimerSetups, setups, "each timer's setup kept, for switching back");
    } finally {
      await request(server).post("/api/settings").send({ sourceEnabled: false });
    }
  }
});
