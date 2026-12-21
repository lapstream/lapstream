const test = require("node:test");
const assert = require("node:assert");
const { makeUpRace } = require("../services/timing/madeUpRace");
const { playCapture } = require("../services/timing/playback");
const { TROUBLES } = require("./madeUpRaceFixture");

// Made-up races played back through the LapRF reader, as race control's tests will play them:
// the trouble each was given shows up in what the timer reported, and the answer says so.

const START = Date.parse("2026-11-16T10:00:00Z");

const FOUR = [
  { pilotId: 1, timerSlot: 1, laps: 5 },
  { pilotId: 2, timerSlot: 4, laps: 5 },
  { pilotId: 3, timerSlot: 6, laps: 5 },
  { pilotId: 4, timerSlot: 8, laps: 5 },
];

// The race made up from `options`, and every driver line it plays back as.
function raced(options) {
  const race = makeUpRace(options);
  const lines = [];
  playCapture(race.capture, { onLine: (line) => lines.push(line) }).clock.runUntil(Infinity);
  return { race, lines, crossings: lines.filter((line) => line.kind === "crossing") };
}

test("a clean race: every pass a passing, on our clock to the millisecond despite the timer's own", () => {
  const { race, crossings } = raced({ seed: 1, pilots: FOUR });
  assert.strictEqual(race.truth.passes.length, 4 * 6, "a holeshot and five laps each");
  assert.ok(race.truth.passes.every((p) => p.seen));
  assert.strictEqual(crossings.length, 24);
  const truth = new Map(race.truth.passings.map((p) => [p.number, p]));
  for (const crossing of crossings) {
    const passing = truth.get(crossing.number);
    assert.strictEqual(crossing.timerSlot, passing.timerSlot);
    assert.ok(Math.abs(crossing.crossedAtMs - passing.atMs) < 1, `passing ${crossing.number} out by ${crossing.crossedAtMs - passing.atMs} ms`);
  }
  // The timer's clock counts from its power-on, 20 minutes before the start, and runs fast.
  assert.ok(crossings[0].timerUs < 30 * 60 * 1e6);
});

test("each trouble shows in what the timer reported, and the answer says which passing it was", () => {
  const { race, crossings, lines } = raced({
    seed: 3,
    pilots: FOUR,
    troubles: TROUBLES,
  });
  const odd = race.truth.passings.filter((p) => p.what !== "pass");
  assert.deepStrictEqual(
    odd.map(({ what, pilotId, timerSlot, pass }) => ({ what, pilotId, timerSlot, pass })),
    [
      { what: "double", pilotId: 4, timerSlot: 8, pass: 1 },
      { what: "bleed", pilotId: 1, timerSlot: 6, pass: 2 },
    ]
  );
  assert.deepStrictEqual(
    race.truth.passes.filter((p) => !p.seen).map(({ pilotId, pass }) => [pilotId, pass]),
    [
      [2, 3],
      [3, 4],
      [3, 5],
    ]
  );
  assert.strictEqual(crossings.length, 24 - 3 + 2);
  // The pass over the top still shows in the signal, below the threshold: where a hand-timed lap goes.
  const over = race.truth.passes.find((p) => p.pilotId === 2 && p.pass === 3);
  const near = lines.filter((line) => line.kind === "signal" && Math.abs(line.atMs - over.atMs) < 100);
  const top = Math.max(...near.map((line) => line.levels[3]));
  assert.ok(top > 909 + 300 && top < 909 + 800, `slot 4 reached ${top}`);
  // A dead transmitter leaves its timer slot at its background.
  const dead = race.truth.passes.find((p) => p.pilotId === 3 && p.pass === 5);
  const after = lines.filter((line) => line.kind === "signal" && Math.abs(line.atMs - dead.atMs) < 500);
  assert.ok(after.every((line) => Math.abs(line.levels[5] - 954) <= 15));
});

test("pilots passing close together are reported out of order, as the captures were", () => {
  // 0.3 s apart, against delays of 0.07 to 1.4 s: most seeds swap at least one pair.
  const { race, crossings } = raced({
    seed: 2,
    pilots: [
      { pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000, 30000, 30000] },
      { pilotId: 2, timerSlot: 2, holeshotMs: 2300, laps: [30000, 30000, 30000] },
    ],
  });
  assert.ok(
    crossings.some((c, idx) => idx > 0 && c.timerUs < crossings[idx - 1].timerUs),
    "a later number timed earlier"
  );
  assert.strictEqual(crossings.length, race.truth.passings.length);
});

test("a script's starts and stops are flights: a false start, then the race", () => {
  const { race } = raced({
    seed: 2,
    pilots: [
      { pilotId: 1, timerSlot: 1, holeshotMs: 1800, laps: 3 },
      { pilotId: 2, timerSlot: 2, didNotStart: true, laps: 3 },
    ],
    script: [
      { atMs: START, action: "start" },
      { atMs: START + 1000, action: "stop" },
      { atMs: START + 30000, action: "start" },
    ],
  });
  const [falseStart, real] = race.truth.flights;
  assert.strictEqual(falseStart.stopAtMs, START + 1000);
  assert.deepStrictEqual(falseStart.plans[1].lapsMs, [], "stopped before the line");
  assert.strictEqual(real.plans[1].lapsMs.length, 3);
  assert.deepStrictEqual(real.plans[2], { didNotStart: true });
  assert.ok(race.truth.passes.every((p) => p.flight === 2 && p.pilotId === 1));
});

test("the same seed makes the same race", () => {
  const options = { seed: 9, pilots: FOUR, troubles: [{ kind: "bleed", pilotId: 1, onto: 6 }] };
  assert.deepStrictEqual(makeUpRace(options), makeUpRace(options));
  assert.notDeepStrictEqual(makeUpRace(options).capture, makeUpRace({ ...options, seed: 10 }).capture);
});

test("what the model can't make is refused, not made wrong", () => {
  assert.throws(() => makeUpRace({ pilots: FOUR, troubles: [{ kind: "double", pilotId: 1, lap: 1, gapMs: 200 }] }), /one bump/);
  assert.throws(() => makeUpRace({ pilots: FOUR, troubles: [{ kind: "crash", pilotId: 1, lap: 1 }] }), /no trouble/);
  assert.throws(() => makeUpRace({ pilots: FOUR, script: [{ atMs: START, action: "abort" }] }), /only starts and stops/);
  assert.throws(() => makeUpRace({ pilots: [{ pilotId: 1, timerSlot: 9, laps: 3 }] }), /timer slot from 1 to 8/);
  assert.throws(() => makeUpRace({ pilots: [{ pilotId: 1, timerSlot: 1 }] }), /laps to fly/);
});
