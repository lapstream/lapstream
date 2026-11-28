const test = require("node:test");
const assert = require("node:assert");
const { createMarkerTrail } = require("../services/markerTrail");

// One pilot's crossings at these race times (ms), as lapModel.buildCrossings gives them.
const crossed = (...raceMs) => ({ a: { times: raceMs, lapLineMs: [] } });
const START = 1_000_000;

// A frame of heat `key`, raced from START, arriving at `nowMs`.
function frame(trail, { key = "h1", crossings, nowMs, measurable = true }) {
  trail.observe({ key, crossingsByPilot: crossings, startOf: () => START, nowMs, measurable });
}

test("before anything is measured the trail is the source's default", () => {
  assert.strictEqual(createMarkerTrail({ source: "race-frame" }).trailMs(), 2000, "an outside timing system's");
  assert.strictEqual(createMarkerTrail({ source: "mock" }).trailMs(), 1000);
});

test("each new crossing counts once, by how late it arrived, and the trail covers 98% of them", () => {
  const trail = createMarkerTrail({ source: "race-frame" });
  frame(trail, { crossings: crossed(), nowMs: START });
  const arrivals = [1200, 1300, 1400, 1500, 1600, 1700];
  arrivals.forEach((late, i) => {
    const at = (i + 1) * 10_000;
    frame(trail, { crossings: crossed(...arrivals.slice(0, i + 1).map((_, j) => (j + 1) * 10_000)), nowMs: START + at + late });
  });
  assert.strictEqual(trail.trailMs(), 1700, "six delays: the 98th percentile is the latest");
  // The same crossings again add nothing.
  frame(trail, { crossings: crossed(10_000, 20_000, 30_000, 40_000, 50_000, 60_000), nowMs: START + 999_999 });
  assert.strictEqual(trail.trailMs(), 1700);
});

test("crossings already on the feed when a heat is first seen are a backlog, not a delay", () => {
  const trail = createMarkerTrail({ source: "race-frame" });
  frame(trail, { crossings: crossed(10_000, 20_000), nowMs: START + 300_000 });
  assert.strictEqual(trail.trailMs(), 2000);
});

test("nothing is measured against a start inferred from the crossings, then or later", () => {
  const trail = createMarkerTrail({ source: "race-frame" });
  frame(trail, { crossings: crossed(), nowMs: START });
  frame(trail, { crossings: crossed(10_000), nowMs: START + 10_500, measurable: false });
  frame(trail, { crossings: crossed(10_000), nowMs: START + 20_000 });
  assert.strictEqual(trail.trailMs(), 2000);
});

test("a report over ten seconds late is not a delay in transit", () => {
  const trail = createMarkerTrail({ source: "race-frame" });
  frame(trail, { crossings: crossed(), nowMs: START });
  frame(trail, { crossings: crossed(10_000), nowMs: START + 10_000 + 1500 });
  frame(trail, { crossings: crossed(10_000, 20_000), nowMs: START + 20_000 + 15_000 });
  assert.strictEqual(trail.trailMs(), 1500);
});

test("a new heat starts from the last one's delays until it has five of its own", () => {
  const trail = createMarkerTrail({ source: "race-frame" });
  frame(trail, { crossings: crossed(), nowMs: START });
  frame(trail, { crossings: crossed(10_000), nowMs: START + 10_000 + 3000 });
  frame(trail, { key: "h2", crossings: crossed(), nowMs: START + 50_000 });
  assert.strictEqual(trail.trailMs(), 3000, "the last heat's");
  // Five quicker ones of its own, and the old one no longer counts.
  const times = [10_000, 20_000, 30_000, 40_000, 50_000];
  times.forEach((_, i) => frame(trail, { key: "h2", crossings: crossed(...times.slice(0, i + 1)), nowMs: START + times[i] + 1000 }));
  assert.strictEqual(trail.trailMs(), 1000);
});
