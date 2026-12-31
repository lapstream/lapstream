const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { asChosen, bootServer, testEvent } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// The event the tests run at: a server starts with none.
testEvent(raceStore);

// The Dashboard's "Try the demo": an active event of twelve made-up pilots in four teams and two
// qualifying line-ups of six, qualifying's first round already raced, race control started on the
// virtual LapRF with the next race staged, and a second demo racing the same pilots rather than
// adding more. Refused while a source runs.

// How long before now `atMs` was, in minutes.
const minutesAgo = (atMs) => (Date.now() - atMs) / 60000;

const get = async (path) => (await request(server).get(path)).body.data;
const isImage = async (path) => (await request(server).get(path)).status === 200;

test("the demo makes an event ready to race, and a second one reuses its pilots", async () => {
  const before = (await get("/api/events/active")).id;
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
    // With nobody to press End Race, a pilot who never finishes would keep a race going for ever.
    const groups = Object.values(view.graph.nodes).filter(({ type }) => type === "rankingGroup");
    assert.ok(groups.every(({ timeLimitSeconds }) => timeLimitSeconds > 0), "every race ends by itself");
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
    const running = await request(server).post("/api/demo");
    assert.deepStrictEqual([running.status, running.body.error.message], [409, "The timing source is running, so the demo can't start: stop it first"]);
    assert.strictEqual(raceStore.listEvents().length, events, "refused, it makes no event");

    await request(server).post("/api/settings").send({ sourceEnabled: false });
    const again = await request(server).post("/api/demo");
    assert.strictEqual(again.status, 200, "stopped, another can be made");
    assert.notStrictEqual(again.body.data.id, event.id);
    assert.strictEqual((await get("/api/pilots")).length, 12, "the same twelve pilots");
  } finally {
    await request(server).post("/api/settings").send({ sourceEnabled: false });
  }
});

// Made with other pilots here already, so the demo's have ids other than their places in the roster, as the recordings give them.
test("the demo's first round is there to look back at: flown by its own pilots, just now, with its signal and nothing to put right", async () => {
  raceStore.createPilot({ name: "Somebody else" });
  raceStore.listPilots().filter(({ name }) => name.startsWith("Demo pilot")).forEach(({ id }) => raceStore.updatePilot(id, { name: `Kept from before ${id}` }));
  try {
    const event = (await request(server).post("/api/demo")).body.data;
    const view = await get(`/api/events/${event.id}/format`);
    const { lineups } = view.evaluation.nodes.qualifying;
    const heats = raceStore.listHeats(event.id).sort((a, b) => a.id - b.id);
    assert.strictEqual(heats.length, lineups.length);
    for (const [idx, { id }] of heats.entries()) {
      const race = await get(`/api/race-control/races/${id}`);
      assert.deepStrictEqual(race.race.seats.map((seat) => seat.pilotId).sort(), lineups[idx].seats.map((seat) => Number(seat.pilotId ?? seat.id)).sort(), "the line-up the format gives it");
      assert.deepStrictEqual([race.finalised, race.checks], [true, []]);
      assert.ok(race.ranked.every(({ scoredLaps, didNotStart }) => scoredLaps >= 3 && !didNotStart), "everyone flew their laps");
      assert.ok(minutesAgo(race.toneAtMs) > 0 && minutesAgo(race.toneAtMs) < 20, "just now");
      const { readings } = await get(`/api/race-control/races/${id}/signal`);
      assert.ok(readings.length > 1000 && readings[0][0] < race.toneAtMs, "its signal, from before the tone");
      assert.ok(minutesAgo(readings.at(-1)[0]) > 0, "and over by now");
    }
  } finally {
    await request(server).post("/api/settings").send({ sourceEnabled: false });
  }
});

test("the demo's timer is its own event's, so the event before it keeps the timers chosen for it", async () => {
  const timers = [{ type: "laprf", address: "192.168.1.10" }];
  const club = (await request(server).post("/api/events").send({ name: "Club night", isActive: true })).body.data;
  await request(server).post("/api/settings").send({ source: "race-control", raceControlTimers: timers });
  assert.strictEqual((await request(server).post("/api/demo")).status, 200);
  await request(server).post("/api/settings").send({ sourceEnabled: false });
  await request(server).post(`/api/events/${club.id}/activate`);
  assert.deepStrictEqual(asChosen((await get("/api/settings")).raceControlTimers), timers);
});
