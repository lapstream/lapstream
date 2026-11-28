const test = require("node:test");
const assert = require("node:assert");
const { computeFinishByPilot } = require("../services/raceDeltas");

// The pilot grid's "Finished" panel. When a result is settled, and what it carries,
// depends on how the race is ranked; see computeFinishByPilot.

test("race_result: a pilot is settled on completing the distance, with place and race time", () => {
  const finish = computeFinishByPilot({
    pilotIds: ["done", "racing"],
    rankingMode: "race_result",
    sessionFinished: false,
    lapProgressByPilot: {
      done: { totalLaps: 3, finished: true },
      racing: { totalLaps: 3, finished: false },
    },
    positionByPilot: { done: { racePosition: 4 }, racing: { racePosition: 5 } },
    totalRaceTimeByPilot: { done: { ms: 86383, display: "1:26.383" } },
  });
  assert.deepStrictEqual(finish.done, { place: 4, dnf: false, laps: 3, ms: 86383, display: "1:26.383", disqualified: false });
  assert.ok(!("racing" in finish), "still racing: nothing settled");
});

test("race_result: a pilot short of the distance at the flag did not finish, with the laps they flew", () => {
  const finish = computeFinishByPilot({
    pilotIds: ["crashed", "never"],
    rankingMode: "race_result",
    sessionFinished: true,
    lapProgressByPilot: {
      crashed: { completedLaps: 2, totalLaps: 3, finished: false },
      never: { completedLaps: 0, totalLaps: 3, finished: false },
    },
    positionByPilot: { crashed: { racePosition: 5 }, never: { racePosition: 6 } },
    totalRaceTimeByPilot: { crashed: { ms: 50000, display: "50.000" }, never: { ms: 0, display: "0.000" } },
  });
  assert.deepStrictEqual(finish.crashed, { place: 5, dnf: true, laps: 2, ms: 50000, display: "50.000", disqualified: false });
  assert.deepStrictEqual(finish.never, { place: 6, dnf: true, laps: 0, ms: null, display: null, disqualified: false }, "no laps: no time");
});

test("race_result: nobody is a DNF before the flag, or in a race with no distance", () => {
  const short = { pilotIds: ["a"], rankingMode: "race_result", positionByPilot: { a: { racePosition: 2 } } };
  const beforeFlag = computeFinishByPilot({
    ...short,
    sessionFinished: false,
    lapProgressByPilot: { a: { completedLaps: 2, totalLaps: 3, finished: false } },
  });
  assert.deepStrictEqual(beforeFlag, {});
  const noDistance = computeFinishByPilot({
    ...short,
    sessionFinished: true,
    lapProgressByPilot: { a: { completedLaps: 2, totalLaps: null, finished: false } },
  });
  assert.deepStrictEqual(noDistance, {}, "a timed race has no distance to fall short of");
});

test("consecutive: nobody is settled before the checkered flag, however many laps", () => {
  // A qualifier who stops flying may only have paused, so laps alone settle nothing.
  const finish = computeFinishByPilot({
    pilotIds: ["a"],
    rankingMode: "consecutive",
    sessionFinished: false,
    scoringLaps: 3,
    lapProgressByPilot: { a: { totalLaps: 3, finished: true } },
    pilotBestConsecutive: { a: { bestConsecMs: 101982 } },
  });
  assert.deepStrictEqual(finish, {});
});

test("consecutive: everyone is settled at the flag, with this heat's window and no place", () => {
  const finish = computeFinishByPilot({
    pilotIds: ["a", "short"],
    rankingMode: "consecutive",
    sessionFinished: true,
    scoringLaps: 3,
    positionByPilot: { a: { racePosition: 1 }, short: { racePosition: 2 } },
    pilotBestConsecutive: { a: { bestConsecMs: 101982 } },
  });
  assert.deepStrictEqual(finish.a, { place: null, dnf: false, laps: 3, ms: 101982, display: "1:41.982", disqualified: false });
  assert.deepStrictEqual(
    finish.short,
    { place: null, dnf: false, laps: 3, ms: null, display: null, disqualified: false },
    "too few laps for a window: settled, with no time"
  );
});
