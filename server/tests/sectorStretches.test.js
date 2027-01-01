const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");

const { raceStore } = scratchStore("sector-stretches-");
const { drawFor, tracedTrack } = require("./tracedTrack");

// Sector times compared only over the same stretch of track, as split timers come, go and move through an
// event (docs/design/split-timing.md, 11).

// An event whose races are each flown by one pilot on split timers at `timingPoints`, null for a race on
// another timing system: `fly` records one, its lap the given sector times in seconds, and `bests` is the
// event's best time for each sector of a race on those at `timingPoints`, or between races.
function eventOf(name) {
  const event = raceStore.createEvent({ name, isActive: true });
  const pilot = raceStore.createPilot({ name: `Pilot of ${name}` });
  let races = 0;
  drawFor(raceStore, event.id, tracedTrack([]));
  const trackId = raceStore.getEventTrack(event.id).id;
  const standings = (timingPoints) => raceStore.getStandings(event.id, null, timingPoints === undefined ? null : { timingPoints });
  return {
    pointsTimed: () => raceStore.timedPointIds(trackId).sort(),
    fly(timingPoints, seconds) {
      races += 1;
      const heat = raceStore.createHeat({ eventId: event.id, source: "feed", label: `Heat ${races}`, roundNumber: races, heatInRound: 1 });
      const lap = { number: 1, seconds: 30, counts: true, sectors: seconds.map((time, i) => ({ number: i + 1, seconds: time })) };
      raceStore.recordRaceProgress({ race: { heatId: heat.id, state: "racing", timingPoints }, entrants: [{ pilotId: pilot.id, laps: [lap] }] });
      raceStore.fillSlot(event.id, `quals:${races}:0`, heat.id);
    },
    bests: (timingPoints) => Object.fromEntries(Object.entries(standings(timingPoints).bestSectors).map(([sector, { ms }]) => [sector, ms / 1000])),
    laps: (timingPoints) => standings(timingPoints).timedLapsByPilot[String(pilot.id)].map((lap) => lap.sectorsMs),
  };
}

test("a split timer at a new place starts new records for the sectors it makes, and the others keep theirs, whatever their number", () => {
  const event = eventOf("Added");
  event.fly(["a", "c"], [10, 12, 8]);
  assert.deepStrictEqual(event.bests(["a", "b", "c"]), { 1: 10, 4: 8 });
  assert.deepStrictEqual(event.laps(["a", "b", "c"]), [[10000, null, null, 8000]]);
  event.fly(["a", "b", "c"], [11, 5, 7, 7]);
  assert.deepStrictEqual(event.bests(["a", "b", "c"]), { 1: 10, 2: 5, 3: 7, 4: 7 });
});

test("a timer replaced at the same timing point changes nothing, and going back to earlier places brings their records back", () => {
  const event = eventOf("Back");
  event.fly(["a"], [14, 16]);
  assert.deepStrictEqual(event.bests(["a"]), { 1: 14, 2: 16 });
  event.fly(["b"], [20, 10]);
  assert.deepStrictEqual(event.bests(["b"]), { 1: 20, 2: 10 }, "nothing of the first race's");
  assert.deepStrictEqual(event.bests(), { 1: 20, 2: 10 }, "between races, as the last race had them");
  assert.deepStrictEqual(event.bests([]), { 1: 20, 2: 10 }, "and in a race with no split timers");
  assert.deepStrictEqual(event.bests(["a"]), { 1: 14, 2: 16 });
});

test("a timing point has been timed at once a pilot has a sector to or from it", () => {
  const event = eventOf("Timed at");
  assert.deepStrictEqual(event.pointsTimed(), []);
  event.fly(["a", "b", "c", null], [10, null, null, 5, 5]);
  assert.deepStrictEqual(event.pointsTimed(), ["a", "c"]);
});

test("with no track map, only the same number of split timers is the same sectors", () => {
  const event = eventOf("No map");
  event.fly([null, null], [10, 12, 8]);
  assert.deepStrictEqual(event.bests([null, null]), { 1: 10, 2: 12, 3: 8 });
  assert.deepStrictEqual(event.bests([null]), {});
  assert.deepStrictEqual(event.bests(["a", null]), { 2: 12, 3: 8 }, "one put on a map since makes the first sector a place of its own");
});

test("another timing system's sectors are known by number, and compare only with its own races'", () => {
  const event = eventOf("Two systems");
  event.fly(null, [10, 12, 8]);
  event.fly(null, [9, 21]);
  assert.deepStrictEqual(event.bests(null), { 1: 9, 2: 12, 3: 8 });
  event.fly(["a"], [2, 28]);
  assert.deepStrictEqual(event.bests(null), { 1: 9, 2: 12, 3: 8 });
  assert.deepStrictEqual(event.bests(["a"]), { 1: 2, 2: 28 });
});
