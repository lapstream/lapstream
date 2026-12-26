// A race frame's sectors, saved with their laps by recordLaps: no capture has carried sectors
// yet, so this is the only thing exercising them before an event with sector timers.
const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");

const { query, raceStore } = scratchStore("lap-sectors-");
// A lap of a race frame's entrant, with its sectors' times.
const lap = (number, seconds, sectors) => ({ number, seconds, counts: seconds !== null, sectors: sectors.map((s, i) => ({ number: i + 1, seconds: s })) });

// An entrant with three sectors a lap. Lap 2's second split has no time.
const ENTRANT = { laps: [lap(1, 30.5, [10.1, 10.2, 10.2]), lap(2, 29.9, [9.9, null, 10.0])] };

// A fresh pilot and heat to record into.
function setup(name) {
  const event = raceStore.createEvent({ name: `Sectors ${name}`, isActive: true });
  const pilot = raceStore.createPilot({ name: `Sector Pilot ${name}` });
  const heat = raceStore.createHeat({ eventId: event.id, source: "feed", label: "Heat 1/1", roundNumber: 1, heatInRound: 1 });
  return { pilotId: pilot.id, heatId: heat.id };
}

// The saved sectors for a heat, as [lap, sector, timeMs].
function savedSectors(heatId) {
  return query(
    `SELECT l.lapNumber, s.sectorIndex, s.timeMs
       FROM lap_sectors s JOIN laps l ON l.id = s.lapId
      WHERE l.heatId = @heatId
      ORDER BY l.lapNumber, s.sectorIndex`,
    { heatId }
  ).map((row) => [row.lapNumber, row.sectorIndex, row.timeMs]);
}

test("each lap's sectors are saved against that lap, in milliseconds", () => {
  const { pilotId, heatId } = setup("a");
  raceStore.recordLaps(pilotId, heatId, ENTRANT);
  assert.deepStrictEqual(savedSectors(heatId), [
    [1, 1, 10100],
    [1, 2, 10200],
    [1, 3, 10200],
    [2, 1, 9900],
    [2, 2, null],
    [2, 3, 10000],
  ]);
});

test("recording the same laps again adds no sectors", () => {
  const { pilotId, heatId } = setup("b");
  raceStore.recordLaps(pilotId, heatId, ENTRANT);
  raceStore.recordLaps(pilotId, heatId, ENTRANT);
  assert.strictEqual(savedSectors(heatId).length, 6);
});

test("a split that comes after its lap was saved is added to it, and isn't a change to the lap", () => {
  const { pilotId, heatId } = setup("late");
  raceStore.recordLaps(pilotId, heatId, ENTRANT);
  raceStore.recordLaps(pilotId, heatId, { laps: [ENTRANT.laps[0], lap(2, 29.9, [9.9, 10.0, 10.0])] });
  assert.deepStrictEqual(savedSectors(heatId).slice(3), [[2, 1, 9900], [2, 2, 10000], [2, 3, 10000]]);
  assert.strictEqual(query("SELECT COUNT(*) AS n FROM feed_lap_changes WHERE heatId = @heatId", { heatId })[0].n, 0);
});

test("a lap the feed changes takes its new sectors, and a lap it drops takes its sectors with it", () => {
  const { pilotId, heatId } = setup("c");
  raceStore.recordLaps(pilotId, heatId, ENTRANT);
  // The feed drops lap 1 and renumbers, so lap 2's time and splits become lap 1's.
  raceStore.recordLaps(pilotId, heatId, { laps: [lap(1, 29.9, [9.9, null, 10.0])] });
  assert.deepStrictEqual(savedSectors(heatId), [
    [1, 1, 9900],
    [1, 2, null],
    [1, 3, 10000],
  ]);
});

// A source that times sectors may send the lap in progress, with the sectors banked so far (the
// mock does). It is saved once it has a time, and that is a lap finishing, not a change to one.
test("a lap in progress is saved once it has a time, with its sectors", () => {
  const { pilotId, heatId } = setup("e");
  const lap1 = lap(1, 30.5, [10.1, 10.2, 10.2]);
  raceStore.recordLaps(pilotId, heatId, { laps: [lap1, lap(2, null, [9.9])] });
  assert.deepStrictEqual(savedSectors(heatId), [[1, 1, 10100], [1, 2, 10200], [1, 3, 10200]]);

  raceStore.recordLaps(pilotId, heatId, { laps: [lap1, lap(2, 29.9, [9.9, 10.0, 10.0])] });
  assert.deepStrictEqual(savedSectors(heatId).slice(3), [[2, 1, 9900], [2, 2, 10000], [2, 3, 10000]]);
  assert.strictEqual(query("SELECT COUNT(*) AS n FROM feed_lap_changes WHERE heatId = @heatId", { heatId })[0].n, 0);
});

// The record the sector band's purple tone is measured against, across the event.
test("the event's best split per sector comes from the stored splits of laps that count", () => {
  const { pilotId, heatId } = setup("d");
  raceStore.recordLaps(pilotId, heatId, ENTRANT);
  const eventId = query("SELECT eventId FROM heats WHERE id = @heatId", { heatId })[0].eventId;
  const holder = String(pilotId);
  const bests = () =>
    Object.fromEntries(Object.entries(raceStore.getStandings(eventId).bestSectors).map(([idx, b]) => [idx, [b.ms, b.pilotId]]));
  assert.deepStrictEqual(bests(), { 1: [9900, holder], 2: [10200, holder], 3: [10000, holder] });

  // Lap 2's sector 1 was the record. A typed-in result that credits lap 2 with no time --
  // the cut-gate case -- takes its splits with it.
  raceStore.fillSlot(eventId, "quals:1:0", heatId);
  raceStore.saveResultVersion(heatId, { source: "manual", entries: [{ pilotId, laps: [{ lapTime: 30.5 }, { lapTime: null }] }] });
  assert.deepStrictEqual(bests(), { 1: [10100, holder], 2: [10200, holder], 3: [10200, holder] });
});


// What the live-graphics pace estimator splits a lap into sectors from.
test("the standings list each timed lap with its splits, null where one is missing", () => {
  const { pilotId, heatId } = setup("e");
  raceStore.recordLaps(pilotId, heatId, ENTRANT);
  const eventId = query("SELECT eventId FROM heats WHERE id = @heatId", { heatId })[0].eventId;
  const laps = raceStore.getStandings(eventId).timedLapsByPilot[String(pilotId)];
  assert.deepStrictEqual(
    laps.map((lap) => [lap.lapNumber, lap.sectorsMs]),
    [
      [1, [10100, 10200, 10200]],
      [2, [9900, null, 10000]],
    ]
  );
});
