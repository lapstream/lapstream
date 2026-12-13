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
// adding more.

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

    const settings = await get("/api/settings");
    assert.deepStrictEqual([settings.source, settings.raceControlTimers, settings.sourceEnabled], ["race-control", [{ type: "virtual" }], true]);
    const control = await get("/api/race-control");
    assert.strictEqual(control.state, "staged");
    assert.strictEqual(control.race.roundNumber, 2, "the second round's first heat is next");

    const again = await request(server).post("/api/demo");
    assert.strictEqual(again.status, 200);
    assert.notStrictEqual(again.body.data.id, event.id);
    assert.strictEqual((await get("/api/pilots")).length, 12, "the same twelve pilots");
  } finally {
    await request(server).post("/api/settings").send({ sourceEnabled: false });
  }
});
