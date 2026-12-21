const test = require("node:test");
const assert = require("node:assert");
const { makeUpRace } = require("../services/timing/madeUpRace");
const { playCapture } = require("../services/timing/playback");
const { scoreRace } = require("../services/timing/scoreRace");
const { TONE, at, QUALIFYING, FINAL, TROUBLES, truthPasses } = require("./madeUpRaceFixture");

// The race situations (docs/design/race-situations.md), each a made-up race played back
// through the LapRF reader and scored by race control's rules. Times are from the start tone,
// as the situations give them.

// The race made up from `options`, the crossings race control would be given from it (the
// timer's passing number as each one's id), and the line-up's seats.
function madeUp(options) {
  const race = makeUpRace({ seed: 1, ...options });
  const crossings = [];
  playCapture(race.capture, {
    onLine: (line) => line.kind === "crossing" && crossings.push({ id: line.number, timerSlot: line.timerSlot, crossedAtMs: line.crossedAtMs }),
  }).clock.runUntil(Infinity);
  const seats = options.pilots.map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot }));
  return { race, crossings, seats };
}

// `race` scored by `rules`, with the race director's End Race and decisions if any.
function scored({ crossings, seats }, rules, { toneAtMs = TONE, endedAtMs = null, decisions } = {}) {
  return scoreRace({ crossings, seats, rules, toneAtMs, endedAtMs, decisions });
}

const pilotIn = (score, pilotId) => score.pilots.find((pilot) => pilot.pilotId === pilotId);
const statusOf = (score, id) => score.crossings.find((crossing) => crossing.id === id).status;

// The pilot's counted passes are at `expectedMs`: a crossing within a millisecond, as the timer's
// clock is converted to ours.
function assertPasses(score, pilotId, expectedMs) {
  const passes = pilotIn(score, pilotId).passes.map((pass) => pass.atMs);
  assert.strictEqual(passes.length, expectedMs.length, `pilot ${pilotId} passed at ${passes.map((ms) => (ms - TONE) / 1000)}`);
  passes.forEach((ms, idx) => assert.ok(Math.abs(ms - expectedMs[idx]) < 1, `pilot ${pilotId} pass ${idx} at ${(ms - TONE) / 1000} s`));
}

// From a made-up race's answer: the crossing pilot `pilotId` made on pass `pass` of `flight`
// (1 unless given).
const crossingFor = (truth, pilotId, pass, flight = 1) =>
  truth.passings.find((p) => p.pilotId === pilotId && p.pass === pass && p.flight === flight && p.what === "pass").number;

test("the clock runs out mid-lap: the lap A began before 2:00 counts in the window, and is A's last", () => {
  const race = madeUp({
    pilots: [
      // A: 1:52, then 2:24 inside the window, then 2:29.
      { pilotId: 1, timerSlot: 1, holeshotMs: 3000, laps: [27000, 27000, 27000, 28000, 32000, 5000] },
      // B: mid-lap at 2:00 too, but crashes and never crosses again.
      { pilotId: 2, timerSlot: 4, holeshotMs: 4000, laps: [30000, 30000, 30000] },
    ],
  });
  const score = scored(race, QUALIFYING);
  assertPasses(score, 1, [at(0, 3), at(0, 30), at(0, 57), at(1, 24), at(1, 52), at(2, 24)]);
  assert.strictEqual(pilotIn(score, 1).finishedAtMs, pilotIn(score, 1).passes[5].atMs);
  assert.strictEqual(statusOf(score, crossingFor(race.race.truth, 1, 6)), "after-finish", "2:29 is inside the window, but A had finished");
  assertPasses(score, 2, [at(0, 4), at(0, 34), at(1, 4), at(1, 34)]);
  assert.strictEqual(pilotIn(score, 2).finishedAtMs, null);
  assert.strictEqual(score.endsAtMs, at(2, 30));

  // The race director ends it once A is down at 2:24: the same laps, and 2:29 comes after the end.
  const ended = scored(race, QUALIFYING, { endedAtMs: at(2, 26) });
  assert.deepStrictEqual(ended.pilots, score.pilots);
  assert.strictEqual(statusOf(ended, crossingFor(race.race.truth, 1, 6)), "after-end");
  assert.strictEqual(ended.endsAtMs, at(2, 26));

  // Some events cut every pilot off at 2:00 exactly.
  const cutOff = scored(race, { ...QUALIFYING, windowMs: 0 });
  assertPasses(cutOff, 1, [at(0, 3), at(0, 30), at(0, 57), at(1, 24), at(1, 52)]);
  assert.strictEqual(pilotIn(cutOff, 1).finishedAtMs, null);
});

test("the clock runs out mid-lap: a lap finished after the window doesn't count", () => {
  const race = madeUp({ pilots: [{ pilotId: 1, timerSlot: 1, holeshotMs: 3000, laps: [27000, 27000, 27000, 28000, 43000] }] });
  const score = scored(race, QUALIFYING);
  assertPasses(score, 1, [at(0, 3), at(0, 30), at(0, 57), at(1, 24), at(1, 52)]);
  assert.strictEqual(statusOf(score, crossingFor(race.race.truth, 1, 5)), "after-end", "2:35 is after the window");
});

test("ending a race before 2:00 stands: a crossing after End Race doesn't count", () => {
  const race = madeUp({
    pilots: [
      // A flies 3 laps by 1:10 and lands.
      { pilotId: 1, timerSlot: 1, holeshotMs: 3000, laps: [22000, 22000, 23000] },
      // B crashes at 1:45, the race director ends the race at 1:50, and B gets up and crosses at 1:55.
      { pilotId: 2, timerSlot: 4, holeshotMs: 4000, laps: [30000, 30000, 30000, 21000] },
    ],
  });
  const score = scored(race, QUALIFYING, { endedAtMs: at(1, 50) });
  assertPasses(score, 1, [at(0, 3), at(0, 25), at(0, 47), at(1, 10)]);
  assertPasses(score, 2, [at(0, 4), at(0, 34), at(1, 4), at(1, 34)]);
  assert.strictEqual(statusOf(score, crossingFor(race.race.truth, 2, 4)), "after-end");
  assert.strictEqual(score.endsAtMs, at(1, 50));
});

test("a false start: after the re-run, nothing from the first attempt counts", () => {
  const rerunAtMs = at(1, 30);
  const race = madeUp({
    pilots: [
      { pilotId: 1, timerSlot: 1, holeshotMs: 1500, laps: [30000, 30000, 30000] },
      { pilotId: 2, timerSlot: 4, holeshotMs: 2500, laps: [31000, 31000, 31000] },
    ],
    // A pilot goes early; the race director ends the race 3 seconds in, after both have crossed.
    script: [
      { atMs: TONE, action: "start" },
      { atMs: at(0, 3), action: "stop" },
      { atMs: rerunAtMs, action: "start" },
    ],
  });
  const score = scored(race, FINAL, { toneAtMs: rerunAtMs });
  for (const pilotId of [1, 2]) {
    assert.strictEqual(statusOf(score, crossingFor(race.race.truth, pilotId, 0, 1)), "before-start");
    assertPasses(score, pilotId, truthPasses(race.race.truth, pilotId, 2));
    assert.ok(pilotIn(score, pilotId).finishedAtMs > rerunAtMs);
  }
});

test("an abort, or a restart after laps: the same, with laps flown before the race was ended", () => {
  const rerunAtMs = at(5, 0);
  const race = madeUp({
    pilots: [
      { pilotId: 1, timerSlot: 1, laps: 3 },
      { pilotId: 2, timerSlot: 4, laps: 3 },
    ],
    // A spectator walks onto the track 70 seconds in.
    script: [
      { atMs: TONE, action: "start" },
      { atMs: at(1, 10), action: "stop" },
      { atMs: rerunAtMs, action: "start" },
    ],
  });
  const firstAttempt = race.race.truth.passings.filter((p) => p.flight === 1);
  assert.ok(firstAttempt.length >= 4, "a holeshot and a lap each before the abort");
  const score = scored(race, FINAL, { toneAtMs: rerunAtMs });
  firstAttempt.forEach((p) => assert.strictEqual(statusOf(score, p.number), "before-start"));
  for (const pilotId of [1, 2]) assertPasses(score, pilotId, truthPasses(race.race.truth, pilotId, 2));
});

test("a pilot who never starts has no passes, and holds a race to laps open", () => {
  const race = madeUp({
    pilots: [
      { pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [22000, 23000, 23000] },
      { pilotId: 2, timerSlot: 4, didNotStart: true },
    ],
  });
  const score = scored(race, FINAL);
  assert.strictEqual(pilotIn(score, 1).passes.length, 4);
  assert.ok(pilotIn(score, 1).finishedAtMs);
  assert.deepStrictEqual(pilotIn(score, 2), { pilotId: 2, passes: [], finishedAtMs: null });
  assert.strictEqual(score.endsAtMs, at(2, 30), "the race ends at End Race or the window, not when A finishes");
});

test("a race to 3 laps: each pilot finishes on their third lap, and a last lap begun before 2:00 has until 2:30", () => {
  const race = madeUp({
    pilots: [
      // A finishes at 1:10, D at 1:45.
      { pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [22000, 23000, 23000] },
      { pilotId: 4, timerSlot: 4, holeshotMs: 3000, laps: [34000, 34000, 34000] },
      // C starts their third lap at 1:59 and finishes it at 2:20.
      { pilotId: 3, timerSlot: 6, holeshotMs: 3000, laps: [50000, 66000, 21000] },
      // E is on lap 2 at 2:00: their first crossing after it, at 2:05, is their last.
      { pilotId: 5, timerSlot: 8, holeshotMs: 3000, laps: [60000, 62000, 15000] },
    ],
  });
  const score = scored(race, FINAL);
  const finished = (pilotId) => (pilotIn(score, pilotId).finishedAtMs - TONE) / 1000;
  assert.ok(Math.abs(finished(1) - 70) < 0.001);
  assert.ok(Math.abs(finished(4) - 105) < 0.001);
  assert.ok(Math.abs(finished(3) - 140) < 0.001);
  assertPasses(score, 5, [at(0, 3), at(1, 3), at(2, 5)]);
  assert.ok(Math.abs(finished(5) - 125) < 0.001);
  assert.strictEqual(statusOf(score, crossingFor(race.race.truth, 5, 3)), "after-finish");
});

test("the timer's troubles, put right by the race director, give the laps flown", () => {
  // Pilot 1 passes at 1:02 on lap 2, halfway round pilot 3's lap from 0:49 to 1:20, so the bleed
  // onto pilot 3's timer slot is far enough from either of their crossings to count.
  const pilots = [
    { pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000, 30000, 30000, 30000, 30000] },
    { pilotId: 2, timerSlot: 4, holeshotMs: 2500, laps: [31000, 31000, 31000, 31000, 31000] },
    { pilotId: 3, timerSlot: 6, holeshotMs: 4000, laps: [45000, 31000, 31000, 31000, 31000] },
    { pilotId: 4, timerSlot: 8, holeshotMs: 3000, laps: [32000, 32000, 32000, 32000, 32000] },
  ];
  const race = madeUp({ pilots, troubles: TROUBLES });
  const rules = { laps: 5, timeLimitMs: null, windowMs: 0, minLapMs: 5000 };
  const truth = race.race.truth;
  const bleed = truth.passings.find((p) => p.what === "bleed").number;
  const double = truth.passings.find((p) => p.what === "double").number;

  // Left alone: the bleed gives pilot 3 a lap they didn't fly, and the double is too soon to count.
  const asTimed = scored(race, rules);
  assert.strictEqual(statusOf(asTimed, bleed), "counted");
  assert.strictEqual(statusOf(asTimed, double), "too-soon");
  assertPasses(asTimed, 4, truthPasses(truth, 4));

  // The race director stops the bleed, and times by hand the pass over the top and the two the dead
  // transmitter missed.
  const unseen = truth.passes.filter((p) => !p.seen);
  const decisions = {
    stopped: [bleed],
    handLaps: unseen.map((p, idx) => ({ id: `h${idx + 1}`, pilotId: p.pilotId, atMs: p.atMs, how: "peak" })),
  };
  const putRight = scored(race, rules, { decisions });
  for (const { pilotId } of pilots) {
    assertPasses(putRight, pilotId, truthPasses(truth, pilotId));
    assert.ok(pilotIn(putRight, pilotId).finishedAtMs, `pilot ${pilotId} finished`);
  }
  assert.deepStrictEqual(
    pilotIn(putRight, 3).passes.filter((pass) => pass.set).map(({ how, handLapId }) => ({ how, handLapId })),
    [
      { how: "peak", handLapId: "h2" },
      { how: "peak", handLapId: "h3" },
    ]
  );
});

test("a lap the race director moved holds the minimum lap on both sides", () => {
  const race = madeUp({
    seed: 3,
    pilots: [{ pilotId: 4, timerSlot: 8, holeshotMs: 2000, laps: [30000, 30000, 30000] }],
    troubles: [{ kind: "double", pilotId: 4, lap: 1, gapMs: 700 }],
  });
  const truth = race.race.truth;
  const lap1 = crossingFor(truth, 4, 1);
  const double = truth.passings.find((p) => p.what === "double").number;
  const lap1AtMs = truthPasses(truth, 4)[1];
  // Moved a second later, past the double: the double now sits just before a lap the race director
  // set, and mustn't count in place of the lap moved off it.
  const decisions = { stopped: [lap1], handLaps: [{ id: "h1", pilotId: 4, atMs: lap1AtMs + 1000, how: "hand" }] };
  const score = scored(race, FINAL, { decisions });
  assert.strictEqual(statusOf(score, double), "too-soon");
  assert.strictEqual(statusOf(score, lap1), "stopped");
  const passes = pilotIn(score, 4).passes;
  assert.strictEqual(passes.length, 4);
  assert.strictEqual(passes[1].atMs, lap1AtMs + 1000);
});
