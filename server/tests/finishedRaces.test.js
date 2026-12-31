const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("finished-races-");
const { createFinishedRaces } = require("../services/timing/finishedRaces");
const { flownRace } = require("./flownRaceFixture");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

// A finalised race read back for the Race control page, in qualifying on the best 3 consecutive
// laps: one pilot flies the most laps, the other the best three.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Qualifying', 1, 1)", { eventId: event.id });
const [MOST_LAPS, BEST_THREE, ABSENT] = [701, 702, 703];
[MOST_LAPS, BEST_THREE, ABSENT].forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
saveFormat(raceStore, event.id, handDrawnFormat(1, [[MOST_LAPS, BEST_THREE, ABSENT]], { rankingMode: "consecutive", scoringLaps: 3, timeLimitSeconds: 60, windowSeconds: 0, minLapSeconds: 5 }));

const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "finished-races-logs-"));
test.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
const finished = createFinishedRaces({ raceStore, raceLogDir: () => logDir });
const heatId = flownRace({
  raceStore,
  logDir,
  sessionId: 1,
  round: 1,
  rules: { laps: null, timeLimitMs: 60000, windowMs: 0, minLapMs: 5000 },
  passes: { [MOST_LAPS]: [2, 14, 26, 38, 50], [BEST_THREE]: [3, 13, 23, 33], [ABSENT]: [] },
});
const places = (rows) => [...rows].sort((a, b) => a.position - b.position).map((row) => row.pilotId);

test("a finalised race has its result beside each pilot's place on track, and a change moves both", () => {
  const race = finished.get(heatId);
  assert.deepStrictEqual(places(race.results), [MOST_LAPS, BEST_THREE, ABSENT], "on track, most laps");
  assert.deepStrictEqual(places(race.ranked), [BEST_THREE, MOST_LAPS, ABSENT], "in the result, the best three");
  const figures = ({ scoredLaps, totalSeconds, bestSeconds, didNotStart }) => [scoredLaps, totalSeconds, bestSeconds, didNotStart];
  race.ranked.forEach((row) => assert.deepStrictEqual(figures(row), figures(race.results.find(({ pilotId }) => pilotId === row.pilotId)), "the same laps and times"));

  const last = race.score.pilots.find((pilot) => pilot.pilotId === BEST_THREE).passes.at(-1).crossingId;
  const changed = finished.change(heatId, { ops: [{ op: "stop", crossingId: last }], by: "Robin" });
  assert.deepStrictEqual(places(changed.ranked), [MOST_LAPS, BEST_THREE, ABSENT], "two laps are no three in a row");
  assert.deepStrictEqual(places(finished.change(heatId, { undo: true, by: "Robin" }).ranked), [BEST_THREE, MOST_LAPS, ABSENT]);
});

test("a finalised race in no slot has no result, as nothing ranks it", () => {
  const was = raceStore.placementsOf([heatId]);
  raceStore.takeOutOfSlot(heatId);
  assert.strictEqual(finished.get(heatId).ranked, null);
  raceStore.placeRaces(event.id, was);
});
