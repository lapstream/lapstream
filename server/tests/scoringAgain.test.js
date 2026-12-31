const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, query, raceStore } = scratchStore("scoring-again-");
const { createFinishedRaces } = require("../services/timing/finishedRaces");
const { createScoringAgain } = require("../services/timing/scoringAgain");
const { flownRace } = require("./flownRaceFixture");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

// Scoring flown races again (docs/design/scoring-again.md): qualifying is flown with a 10-second
// minimum lap, which throws away every other pass of a pilot lapping in 9.5, and is put right.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Qualifying', 1, 1)", { eventId: event.id });
const [FAST, STEADY, SLOW] = [601, 602, 603];
[FAST, STEADY, SLOW].forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));

const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "scoring-again-logs-"));
test.after(() => fs.rmSync(logDir, { recursive: true, force: true }));
const finished = createFinishedRaces({ raceStore, raceLogDir: () => logDir });
const scoring = createScoringAgain({ raceStore, finished });

const TEN_SECONDS = { laps: null, timeLimitMs: 60000, windowMs: 0, minLapMs: 10000 };
const everySeconds = (first, lap, last = 75) => Array.from({ length: Math.floor((last - first) / lap) + 1 }, (_, idx) => first + idx * lap);
// Passes for a pilot lapping in 9.5, in 12 and in 14 seconds, flying on for 15 seconds after the limit.
const PASSES = { [FAST]: everySeconds(2, 9.5), [STEADY]: everySeconds(3, 12), [SLOW]: everySeconds(4, 14) };

const fly = (round, options = {}) => flownRace({ raceStore, logDir, sessionId: 1, round, rules: TEN_SECONDS, passes: PASSES, ...options });

const format = handDrawnFormat(1, [[FAST, STEADY, SLOW]], { rankingMode: "consecutive", scoringLaps: 3, timeLimitSeconds: 60, windowSeconds: 0, minLapSeconds: 10 });
saveFormat(raceStore, event.id, format);
const setRules = (rules) => {
  const { graph } = raceStore.getFormat(event.id);
  Object.assign(graph.nodes.group, rules);
  return scoring.watching(event.id, () => raceStore.saveFormatVersion(event.id, graph)).groups;
};
const lapsOf = (heatId) => Object.fromEntries(query("SELECT pilotId, scoredLaps FROM results WHERE heatId = @heatId", { heatId }).map((row) => [row.pilotId, row.scoredLaps]));
const ranking = () => raceStore.evaluateEventFormat(event.id).ev.info.group.ranking.map((ranked) => Number(ranked.p));

const heats = [fly(1), fly(2), fly(3, { passes: { [STEADY]: PASSES[STEADY], [SLOW]: PASSES[SLOW] } })];

test("a change of rules names the groups with flown races it changes, and no others", () => {
  assert.deepStrictEqual(setRules({ countdown: "beeps" }), [], "the countdown isn't scored by");
  assert.deepStrictEqual(setRules({ minLapSeconds: null }), ["group"], "the event's 3 seconds");
  assert.deepStrictEqual(scoring.watching(event.id, () => raceStore.updateEvent(event.id, { minLapSeconds: 5 })).groups, ["group"], "the event's own changed");
  assert.deepStrictEqual(setRules({ minLapSeconds: 5 }), [], "the same, now the group's own");
});

test("the list has the races that would come out differently, with the places that move, and changes nothing", async () => {
  assert.deepStrictEqual(ranking(), [STEADY, SLOW, FAST]);
  const was = heats.map(lapsOf);
  const { races, same, groups, names } = await scoring.preview(event.id, ["group"]);
  assert.deepStrictEqual(races.map((race) => race.heatId), heats.slice(0, 2));
  assert.strictEqual(same, 1, "the third had nobody lapping under 10 seconds");
  const [pilot, ...others] = races[0].pilots;
  assert.deepStrictEqual([pilot.pilotId, pilot.before.laps, pilot.after.laps], [FAST, 3, 6]);
  assert.deepStrictEqual(others.map((other) => [other.before.laps - other.after.laps, other.after.position - other.before.position]), [[0, 1], [0, 1]], "the others only make way");
  assert.strictEqual(races[0].rules.minLapMs, 10000);
  assert.deepStrictEqual(
    groups.map(({ id, rules, moves }) => [id, rules.minLapMs, moves]),
    [["group", 5000, [{ pilotId: FAST, from: 3, to: 1 }, { pilotId: STEADY, from: 1, to: 2 }, { pilotId: SLOW, from: 2, to: 3 }]]]
  );
  assert.strictEqual(names[FAST], `Nick${FAST}`);
  assert.deepStrictEqual([ranking(), heats.map(lapsOf)], [[STEADY, SLOW, FAST], was]);
  assert.deepStrictEqual((await scoring.preview(event.id, ["group"], [])).groups[0].moves, [], "with none of them chosen, nobody moves");
});

test("a race says it would come out differently only if it would, and only while it counts", async () => {
  const [first, , unchanged] = heats;
  const differs = await scoring.raceDiffers(event.id, first);
  assert.deepStrictEqual([differs.group.id, differs.rules.minLapMs, differs.now.minLapMs], ["group", 10000, 5000]);
  assert.strictEqual(lapsOf(first)[FAST], 3, "asking changes nothing");
  assert.strictEqual(await scoring.raceDiffers(event.id, unchanged), null, "nobody in it laps under 10 seconds");
  const extra = fly(4);
  assert.strictEqual((await scoring.raceDiffers(event.id, extra)).group.id, "group");
  raceStore.takeOutOfSlot(extra);
  assert.strictEqual(await scoring.raceDiffers(event.id, extra), null, "in no slot");
});

test("the races chosen are scored again, each as a change that Undo takes back, and the rest stay listed", async () => {
  assert.deepStrictEqual(await scoring.score(event.id, [heats[0]], "Robin"), { scored: 1 });
  assert.deepStrictEqual([lapsOf(heats[0])[FAST], lapsOf(heats[1])[FAST]], [6, 3]);
  assert.deepStrictEqual(ranking(), [FAST, STEADY, SLOW]);
  const page = finished.get(heats[0]);
  assert.strictEqual(page.race.rules.minLapMs, 5000, "the race shows the rules it is scored by");
  assert.deepStrictEqual(page.checks.filter((check) => check.kind === "left-out-lap"), []);
  assert.deepStrictEqual(page.changes.map(({ by, ops }) => [by, ops[0].op]), [["Robin", "rules"]]);
  assert.deepStrictEqual((await scoring.preview(event.id, ["group"])).races.map((race) => race.heatId), [heats[1]]);

  finished.change(heats[0], { undo: true, by: "Robin" });
  assert.strictEqual(lapsOf(heats[0])[FAST], 3);
  assert.strictEqual(finished.get(heats[0]).race.rules.minLapMs, 10000);
});

test("the race director's own changes stand when a race is scored again", async () => {
  const [, second] = finished.get(heats[1]).score.pilots.find((pilot) => pilot.pilotId === SLOW).passes;
  finished.change(heats[1], { ops: [{ op: "stop", crossingId: second.crossingId }], by: "Robin" });
  const stopped = lapsOf(heats[1])[SLOW];
  await scoring.score(event.id, [heats[1]], "Robin");
  assert.deepStrictEqual([lapsOf(heats[1])[SLOW], lapsOf(heats[1])[FAST]], [stopped, 6]);
});

test("a longer time limit counts the passes made up to Finalise, and laps can be added there", async () => {
  setRules({ timeLimitSeconds: 75 });
  await scoring.score(event.id, [heats[1]], "Robin");
  const page = finished.get(heats[1]);
  assert.strictEqual(lapsOf(heats[1])[FAST], 7);
  assert.deepStrictEqual([page.ended.by, page.ended.atMs - page.toneAtMs], ["window", 75000], "its window closes later");
  const added = () => finished.change(heats[1], { ops: [{ op: "add-lap", pilotId: SLOW, atMs: page.toneAtMs + 66000, how: "hand" }], by: "Robin" });
  assert.doesNotThrow(added, "after the old limit");
});

test("End Race still ends a race scored again with more time", async () => {
  const ended = fly(5, { endedAt: 30 });
  setRules({ timeLimitSeconds: 90 });
  await scoring.score(event.id, [ended], "Robin");
  assert.strictEqual(lapsOf(ended)[STEADY], 2, "passes at 3, 15 and 27 seconds");
  assert.strictEqual(finished.get(ended).ended.by, "end-race");
});
