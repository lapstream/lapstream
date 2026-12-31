const test = require("node:test");
const assert = require("node:assert");
const { racePageOf } = require("../services/timing/racePage");
const { LAPRF_SHAPE, levelsOf } = require("../services/timing/timerSetup");
const { TONE, at } = require("./madeUpRaceFixture");

// The race as the Race control page shows it: each pilot's result names their best lap as the
// record counts it, so the page's table marks it without working it out.

const RACE = {
  slotKey: "final:1:0",
  label: "A Final",
  roundNumber: 1,
  rulesNode: { id: "final", title: "Final" },
  countdown: "random",
  rules: { laps: 2, timeLimitMs: null, windowMs: 30000, minLapMs: 3000 },
  lineup: [{ pilotId: 11, timerSlot: 1, frequencyMhz: 5658, threshold: 800 }],
  levels: levelsOf(LAPRF_SHAPE),
  spares: [],
};
// Crossings at 0:03, 0:33 and 1:03.
const STATUS = {
  state: "racing",
  toneAtMs: TONE,
  changes: [],
  seats: [{ pilotId: 11, timerSlot: 1 }],
  crossings: [],
  score: { pilots: [{ pilotId: 11, passes: [at(0, 3), at(0, 33), at(1, 3)].map((atMs) => ({ atMs })), finishedAtMs: null }], crossings: [] },
};
const resultFor = (startType) => racePageOf({ status: STATUS, race: { ...RACE, startType }, pilotOf: () => ({ nickname: "KPV" }), heatId: 7 }).results[0];

test("a heads-up race's best lap is the record's: lap 1 has the run from the grid in it, so lap 2 is best", () => {
  const result = resultFor("heads_up");
  assert.deepStrictEqual([result.bestSeconds, result.bestLap], [30, 2]);
});

test("laps tied for best: the first is named", () => {
  const result = resultFor("lap_only");
  assert.deepStrictEqual([result.bestSeconds, result.bestLap], [30, 1]);
});
