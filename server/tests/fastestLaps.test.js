const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { formatWithRaces, oneGroupFormat } = require("./formatFixture");
const { rankRace } = require("../services/raceRanking");
const { rankRuns, evaluateFormat } = require("../services/formatEngine");
const { computeRaceDeltas, computeFinishByPilot } = require("../services/raceDeltas");

// FAI's qualifying option 2 (Sporting Code F9 2026 V2, F9U.6.3 b), the `fastest_laps` ranking mode:
// the average of the N fastest laps in all the qualifying rounds, ties going to the next fastest
// lap and then the one after. See docs/design/ranking-modes.md.

const { run, raceStore } = scratchStore("fastest-");
const fastest = { rankingMode: "fastest_laps", scoringLaps: 3 };
const fastestLaps = (...ms) => ms.slice().sort((a, b) => a - b);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`);

test("a race ranks on the average of the N fastest laps, ties to the next fastest, then the one after", () => {
  const entry = (name, laps) => ({
    name,
    laps: laps.length,
    totalTimeMs: laps.reduce((sum, ms) => sum + ms, 0),
    fastestLapsMs: fastestLaps(...laps),
    fastestAvgMs: laps.length >= 3 ? fastestLaps(...laps).slice(0, 3).reduce((s, ms) => s + ms, 0) / 3 : null,
    bestLapMs: Math.min(...laps),
  });
  const ranked = rankRace(
    [
      entry("no fourth", [20000, 20000, 20000]),
      entry("slow fourth", [20000, 20000, 20000, 25000]),
      entry("quick fourth", [20000, 20000, 20000, 24000]),
      entry("short", [15000, 15000]),
    ],
    fastest
  );
  assert.deepStrictEqual(ranked.map((e) => e.name), ["quick fourth", "slow fourth", "no fourth", "short"]);
  assert.strictEqual(ranked[0].scoringMs, 20000);
  assert.strictEqual(ranked[3].scoringMs, null, "two laps make no average of three");
});

test("a group pools every run's laps: laps from different rounds make one score", () => {
  const rules = { ...fastest, combine: "best" };
  const runs = [
    { seq: 1, entries: [{ pilotId: "a", laps: 2, fastestLapsMs: [19000, 19000] }, { pilotId: "b", laps: 3, fastestLapsMs: [20000, 20000, 20000] }] },
    { seq: 2, entries: [{ pilotId: "a", laps: 1, fastestLapsMs: [19500] }, { pilotId: "b", laps: 1, fastestLapsMs: [18000] }, { pilotId: "c", laps: 2, fastestLapsMs: [15000, 15000] }] },
  ];
  const ranking = rankRuns(rules, [], runs);
  assert.deepStrictEqual(ranking.map((r) => r.p), ["a", "b", "c"], "c has two laps in all, so ranks below on laps");
  near(ranking[0].best, (19000 + 19000 + 19500) / 3);
  near(ranking[1].best, (18000 + 20000 + 20000) / 3);
  assert.strictEqual(ranking[2].achieved, false);
});

test("pooled scores level on the average go to the next fastest lap, then the one after", () => {
  const rules = { ...fastest, combine: "best" };
  const runs = [
    { seq: 1, entries: [{ pilotId: "a", laps: 4, fastestLapsMs: [20000, 20000, 20000, 23000] }, { pilotId: "b", laps: 3, fastestLapsMs: [20000, 20000, 20000] }] },
    { seq: 2, entries: [{ pilotId: "a", laps: 1, fastestLapsMs: [26000] }, { pilotId: "b", laps: 2, fastestLapsMs: [23000, 25000] }] },
  ];
  assert.deepStrictEqual(rankRuns(rules, [], runs).map((r) => r.p), ["b", "a"], "level on 23s, b's fifth is 25s against a's 26s");
});

test("a group with no scoring laps of its own uses the event's", () => {
  const graph = oneGroupFormat(1, { rankingMode: "fastest_laps" });
  const runs = { "group:1:0": { seq: 1, entries: [{ pilotId: 1, position: 1, laps: 2, fastestLapsMs: [20000, 22000] }] } };
  const { ev } = evaluateFormat(graph, { runs, scoringLaps: 2 });
  assert.strictEqual(ev.info.group.ranking[0].best, 21000);
});

test("live: the average of the race so far, with a judged race's seconds on it, against the pilot's best average", () => {
  const laps = [20000, 21000, 19000, 30000].map((lapTimeMs, i) => ({ lapNumber: i + 1, lapTimeMs }));
  const result = computeRaceDeltas({
    pilotIds: ["a"],
    totalsByPilot: { a: { laps: 4, bestLapMs: 19000 } },
    lapsByPilot: { a: laps },
    standings: { totalsByPilot: { a: { bestFastestAvgMs: 21500 } } },
    rankingMode: "fastest_laps",
    scoringLaps: 3,
    scorePenaltyMsByPilot: { a: 2000 },
  });
  assert.strictEqual(result.pilotFastestLaps.a.averageMs, 22000);
  assert.deepStrictEqual(result.pilotFastestLaps.a.lapsMs, [19000, 20000, 21000, 30000]);
  assert.strictEqual(result.pilotBestConsecutive.a.bestConsecMs, 60000, "the window stays as flown");
  assert.strictEqual(result.pilotDelta.a.pbMs, 21500);
  assert.strictEqual(result.pilotDelta.a.pbDeltaMs, 500);
});

test("a qualifier scored on its fastest laps settles at the flag on its average", () => {
  const finish = computeFinishByPilot({
    pilotIds: ["a"],
    rankingMode: "fastest_laps",
    sessionFinished: true,
    scoringLaps: 3,
    pilotBestConsecutive: { a: { bestConsecMs: 63000 } },
    pilotFastestLaps: { a: { averageMs: 20500 } },
  });
  assert.strictEqual(finish.a.ms, 20500);
});

// One group over two qualifying rounds, laps in seconds. KPV's laps are the worked example
// from the 24 Oct design notes.
function event(name) {
  const created = raceStore.createEvent({ name });
  const session = raceStore.listSessions(created.id)[0];
  const heats = [1, 2].map((round) => raceStore.createHeat({ eventId: created.id, sessionId: session.id, label: `Round ${round}` }));
  heats.forEach((heat) => run("UPDATE heats SET finishedAt = '2026-10-24T12:00:00Z' WHERE id = @id", { id: heat.id }));
  const laps = {
    kpv: [[20.1, 20.5, 25.0], [19.8, 22.0, 21.9, 20.0]],
    bee: [[20.0, 20.0, 20.0], [21.0, 21.0, 21.0]],
    cee: [[19.0, 19.0], [19.0]],
    dee: [[18.0], [18.0]],
  };
  const pilots = {};
  Object.entries(laps).forEach(([nick, rounds]) => {
    pilots[nick] = raceStore.createPilot({ name: `${name} ${nick}` });
    rounds.forEach((times, r) =>
      times.forEach((lapTime, i) =>
        run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, @lapTime, @lapNumber)", {
          pilotId: pilots[nick].id,
          heatId: heats[r].id,
          lapTime,
          lapNumber: i + 1,
        })
      )
    );
  });
  return { event: created, session, heats, pilots };
}

const nickOf = (e, pilotId) => Object.keys(e.pilots).find((nick) => String(e.pilots[nick].id) === String(pilotId));
const groupOrder = (e) => raceStore.evaluateEventFormat(e.event.id).ev.info.group.ranking.map((r) => nickOf(e, r.p));

test("through the store: a race's average and its laps, the group pooled, and a switch mid-event re-scores", () => {
  const e = event("Fastest");
  formatWithRaces(raceStore, e.event.id, e.session.id, e.heats.map((h) => h.id), { rankingMode: "fastest_laps", scoringLaps: 3 });

  const kpv = raceStore.getHeatResults(e.heats[1].id).results.find((r) => nickOf(e, r.pilotId) === "kpv");
  near(kpv.scoringMs, (19800 + 20000 + 21900) / 3);
  assert.deepStrictEqual(kpv.fastestLapNumbers, [1, 4, 3]);

  // cee's two laps and one lap make three; dee's two laps do not.
  assert.deepStrictEqual(groupOrder(e), ["cee", "kpv", "bee", "dee"]);
  const ranking = raceStore.evaluateEventFormat(e.event.id).ev.info.group.ranking;
  near(ranking[1].best, (19800 + 20000 + 20100) / 3);

  // The same races on option 1: bee's clean 60s window beats KPV's best of 63.7s.
  formatWithRaces(raceStore, e.event.id, e.session.id, e.heats.map((h) => h.id), { rankingMode: "consecutive", scoringLaps: 3 });
  assert.deepStrictEqual(groupOrder(e), ["bee", "kpv", "cee", "dee"]);
});
