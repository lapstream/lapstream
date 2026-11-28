const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, resultRoute } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { query } = require("../db/db");
const { formatWithRaces } = require("./formatFixture");
const { raceFrame, entrant } = require("./raceFrameFixture");
const { finishFrame } = require("./frameRecorder");

// Speed traps and pit stops are stored at each finish. A finish can be recorded more than
// once -- the feed amends a finished race, or the source restarts on a checkered frame -- so
// what is stored has to stay the race's list rather than grow with every recording.

// A pilot at the checkered: two laps, with traps as [trap, kph, lap] and stops as
// [stop, seconds, lap].
const driverFor = (pilot, { traps = [], stops = [] }) =>
  entrant(70000 + pilot.id, pilot.nickname, [30, 30], {
    speedTraps: traps.map(([number, kph, lap]) => ({ number, kph, lapStart: lap, lapFinish: lap })),
    pitStops: stops.map(([number, seconds, lap]) => ({ number, seconds, lapStart: lap, lapFinish: lap })),
  });

// One pilot's race in a fresh active event, started and returned ready to finish, with the pilot.
async function raceOf(name) {
  const eventId = (await request(server).post("/api/events").send({ name })).body.data.id;
  await request(server).post(`/api/events/${eventId}/activate`);
  const pilot = (await request(server).post("/api/pilots").send({ name: `${name} Pilot`, nickname: `${name}-P` })).body.data;
  const race = { className: "FPV", label: "Heat 1" };
  raceStore.startHeatRun(raceFrame(race).race);
  const finish = (laps) => finishFrame(raceStore, raceFrame(race, [driverFor(pilot, laps)]));
  return { finish, pilot };
}

// Counts a finished race in a format of its own, as the checkered does live: a race in no
// slot counts towards nothing.
function countRace(heat) {
  const { eventId, sessionId } = raceStore.getHeat(heat.id);
  formatWithRaces(raceStore, eventId, sessionId, [heat.id]);
}

const traps = (heatId) =>
  query("SELECT trapNumber, speedKph, lapStart FROM speed_traps WHERE heatId = @heatId ORDER BY lapStart, trapNumber", { heatId })
    .map((r) => [r.trapNumber, r.speedKph, r.lapStart]);
const stops = (heatId) =>
  query("SELECT stopNumber, timeMs, lapStart FROM pit_stops WHERE heatId = @heatId ORDER BY stopNumber", { heatId })
    .map((r) => [r.stopNumber, r.timeMs, r.lapStart]);

test("a finish recorded again stores its speed traps and pit stops once", async () => {
  const { finish } = await raceOf("Repeat Finish");
  const laps = { traps: [[1, 120.5, 1], [2, 98, 1], [1, 122, 2]], stops: [[1, 5.5, 1]] };
  const heat = finish(laps);
  finish(laps);

  assert.deepStrictEqual(traps(heat.id), [[1, 120.5, 1], [2, 98, 1], [1, 122, 2]]);
  assert.deepStrictEqual(stops(heat.id), [[1, 5500, 1]]);
});

test("an amended finish replaces the stored speed traps and pit stops", async () => {
  const { finish } = await raceOf("Amended Finish");
  const heat = finish({ traps: [[1, 120.5, 1], [2, 98, 1]], stops: [[1, 5.5, 1], [2, 4, 2]] });
  finish({ traps: [[1, 121, 1]], stops: [[1, 6, 1]] });

  assert.deepStrictEqual(traps(heat.id), [[1, 121, 1]]);
  assert.deepStrictEqual(stops(heat.id), [[1, 6000, 1]]);
});

test("the standings and the race recap carry each pilot's top speed and pit stops, without the readings of a lap with no time", async () => {
  const { finish, pilot } = await raceOf("Top Speed");
  const heat = finish({ traps: [[1, 120.5, 1], [2, 98, 1], [1, 131, 2]], stops: [[1, 5.5, 1], [2, 4, 2]] });
  countRace(heat);
  const figures = () => {
    const totals = raceStore.getStandings().totalsByPilot[String(pilot.id)];
    const recap = raceStore.getLastRaceRecap();
    const row = recap.pilots.find((p) => String(p.pilotId) === String(pilot.id));
    return {
      event: [totals.topSpeedKph, totals.pitStopCount, totals.pitStopMs],
      race: [row.topSpeedKph, row.pitStopCount, row.pitStopMs],
      shown: [recap.hasTopSpeed, recap.hasPitStops],
    };
  };
  // The fastest reading from any trap, and the stops summed.
  assert.deepStrictEqual(figures(), { event: [131, 2, 9500], race: [131, 2, 9500], shown: [true, true] });

  // Typed in with lap 2 credited and no time, the cut-gate case: its 131 no longer counts.
  // Its pit stop still does.
  const typed = await request(server).put(resultRoute(heat.id)).send({ results: [{ pilotId: pilot.id, laps: [30, null] }] });
  assert.strictEqual(typed.status, 200);
  assert.deepStrictEqual(figures(), { event: [120.5, 2, 9500], race: [120.5, 2, 9500], shown: [true, true] });
});

test("a race with no speed traps or pit stops shows neither column", async () => {
  const { finish, pilot } = await raceOf("No Traps");
  countRace(finish({}));
  const recap = raceStore.getLastRaceRecap();
  assert.deepStrictEqual([recap.hasTopSpeed, recap.hasPitStops], [false, false]);
  const totals = raceStore.getStandings().totalsByPilot[String(pilot.id)];
  assert.deepStrictEqual([totals.topSpeedKph, totals.pitStopCount, totals.pitStopMs], [null, 0, 0]);
});
