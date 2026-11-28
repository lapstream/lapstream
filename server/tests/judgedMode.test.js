const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { formatWithRaces, oneGroupFormat } = require("./formatFixture");

// Judged mode (docs/design/judging-penalties.md): a judged race's penalties change its figures
// wherever they are read -- the race's results, the event's standings, the format's ranking and
// the recap -- with the timing figures alongside. The live race is in judgedScoring.test.js.

const { run, raceStore } = scratchStore("judged-");

// An event whose one session runs one group judged by `rules` (judged unless they say
// otherwise), with a race in its slot and each pilot's laps in seconds. Finished unless told.
function race(name, lapsByPilot, rules = {}, { finished = true } = {}) {
  const event = raceStore.createEvent({ name });
  const session = raceStore.listSessions(event.id)[0];
  const heat = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: "Heat 1" });
  if (finished) run("UPDATE heats SET finishedAt = '2026-10-11T12:00:00Z' WHERE id = @id", { id: heat.id });
  formatWithRaces(raceStore, event.id, session.id, [heat.id], { judging: "judged", ...rules });
  const pilots = {};
  Object.entries(lapsByPilot).forEach(([nick, times]) => {
    pilots[nick] = raceStore.createPilot({ name: `${name} ${nick}` });
    times.forEach((lapTime, i) =>
      run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, @lapTime, @lapNumber)", {
        pilotId: pilots[nick].id,
        heatId: heat.id,
        lapTime,
        lapNumber: i + 1,
      })
    );
  });
  return { event, session, heat, pilots };
}

// Gives a pilot a penalty: a flag in the race, upheld with a new entry on the event's list.
let listed = 0;
function penalise(r, nick, kind, { amount = null, lapNumber = null } = {}) {
  listed += 1;
  const type = raceStore.createPenaltyType(r.event.id, { name: `Penalty ${listed}`, kind, amount });
  const flag = raceStore.createJudgingEvent({ eventId: r.event.id, sessionId: r.session.id, heatId: r.heat.id, pilotId: r.pilots[nick].id, reason: "Seen" });
  return raceStore.confirmFlag(flag.id, { typeId: type.id, lapNumber });
}

const results = (r) => raceStore.getHeatResults(r.heat.id).results;
const order = (r) => results(r).map((entry) => entry.name.split(" ").pop());
const row = (r, nick) => results(r).find((entry) => entry.pilotId === String(r.pilots[nick].id));
const headsUp = { rankingMode: "race_result", raceDistance: 3 };
const pointsOf = (r) =>
  Object.fromEntries(raceStore.evaluateEventFormat(r.event.id).ev.info.group.ranking.map((s) => [s.p, s.pts]));

test("a lap off comes off the count and re-ranks the result, with the timing figures beside it", () => {
  const r = race("Laps off", { ace: [20, 20, 20], bee: [21, 21, 21] }, headsUp);
  assert.deepStrictEqual(order(r), ["ace", "bee"]);
  penalise(r, "ace", "laps", { amount: 1 });

  assert.deepStrictEqual(order(r), ["bee", "ace"], "short of the distance now");
  const ace = row(r, "ace");
  assert.strictEqual(ace.laps, 2);
  assert.deepStrictEqual(ace.adjustments.timing, { laps: 3, totalTimeMs: 60000, bestLapMs: 20000, bestConsecMs: 60000, fastestAvgMs: 20000 });
  assert.strictEqual(ace.adjustments.lapsOff, 1);
  assert.deepStrictEqual(ace.adjustments.list.map(({ kind, status }) => ({ kind, status })), [{ kind: "laps", status: "applied" }]);
  assert.strictEqual(row(r, "bee").adjustments, null);
});

test("in an advisory race the same penalty changes no figure", () => {
  const r = race("Advisory", { ace: [20, 20, 20], bee: [21, 21, 21] }, { ...headsUp, judging: "advisory" });
  penalise(r, "ace", "laps", { amount: 1 });
  assert.deepStrictEqual(order(r), ["ace", "bee"]);
  assert.strictEqual(row(r, "ace").laps, 3);
  assert.strictEqual(row(r, "ace").adjustments, null);
});

test("a struck lap is out of the best lap, the window and the average, and marked", () => {
  const r = race("Struck", { ace: [20, 19, 20, 25], bee: [21, 21, 21] });
  penalise(r, "ace", "lap", { lapNumber: 2 });

  assert.deepStrictEqual(order(r), ["bee", "ace"], "laps 1, 3, 4 hold no three in a row");
  const ace = row(r, "ace");
  assert.strictEqual(ace.laps, 3);
  assert.strictEqual(ace.bestLapMs, 20000);
  assert.strictEqual(ace.bestConsecMs, null);
  assert.strictEqual(Math.round(ace.avgLapMs), 21667);
  assert.strictEqual(ace.totalTimeMs, 84000, "time flown, the struck lap included");
  assert.deepStrictEqual(ace.lapList.map((lap) => lap.struck), [false, true, false, false]);
  assert.deepStrictEqual(
    { bestLapMs: ace.adjustments.timing.bestLapMs, bestConsecMs: ace.adjustments.timing.bestConsecMs },
    { bestLapMs: 19000, bestConsecMs: 59000 }
  );
});

test("seconds go on a qualifying window once the race has run, and are pending before", () => {
  const r = race("Seconds", { ace: [20, 20, 20], bee: [21, 21, 21] }, {}, { finished: false });
  penalise(r, "ace", "seconds", { amount: 5 });
  assert.deepStrictEqual(order(r), ["ace", "bee"]);
  assert.strictEqual(row(r, "ace").adjustments.secondsPending, 5);
  assert.strictEqual(row(r, "ace").bestConsecMs, 60000);

  run("UPDATE heats SET finishedAt = '2026-10-11T12:00:00Z' WHERE id = @id", { id: r.heat.id });
  assert.deepStrictEqual(order(r), ["bee", "ace"], "65s against 63s");
  const ace = row(r, "ace");
  assert.strictEqual(ace.bestConsecMs, 65000);
  assert.strictEqual(ace.totalTimeMs, 65000);
  assert.strictEqual(ace.adjustments.secondsAdded, 5);
  assert.strictEqual(ace.adjustments.timing.bestConsecMs, 60000);
});

test("a disqualified pilot is listed below one who did not start, and scores nothing", () => {
  const r = race("DQ", { ace: [20, 20, 20], bee: [21, 21, 21] });
  const cee = raceStore.createPilot({ name: "DQ cee" });
  run("INSERT INTO results (pilotId, heatId, scoredLaps, didNotStart) VALUES (@pilotId, @heatId, 0, 1)", { pilotId: cee.id, heatId: r.heat.id });
  penalise(r, "ace", "dq");

  assert.deepStrictEqual(order(r), ["bee", "cee", "ace"]);
  const ace = row(r, "ace");
  assert.deepStrictEqual(
    { laps: ace.laps, totalTimeMs: ace.totalTimeMs, bestLapMs: ace.bestLapMs, bestConsecMs: ace.bestConsecMs, disqualified: ace.disqualified },
    { laps: 0, totalTimeMs: null, bestLapMs: null, bestConsecMs: null, disqualified: true }
  );
  assert.strictEqual(ace.adjustments.timing.laps, 3);
});

test("the event's figures leave out what a judged race takes away", () => {
  const r = race("Event", { ace: [20, 19, 20, 25], bee: [21, 21, 21], cee: [18, 18, 18], dee: [22, 22, 22] });
  penalise(r, "ace", "lap", { lapNumber: 2 });
  penalise(r, "bee", "laps", { amount: 1 });
  penalise(r, "cee", "dq");
  penalise(r, "dee", "seconds", { amount: 5 });
  const totals = raceStore.getStandings(r.event.id).totalsByPilot;
  const of = (nick) => {
    const { laps, bestLapMs, bestConsecMs } = totals[String(r.pilots[nick].id)];
    return { laps, bestLapMs, bestConsecMs };
  };

  assert.deepStrictEqual(of("ace"), { laps: 3, bestLapMs: 20000, bestConsecMs: null });
  assert.deepStrictEqual(of("bee"), { laps: 2, bestLapMs: 21000, bestConsecMs: 63000 });
  assert.deepStrictEqual(of("cee"), { laps: 0, bestLapMs: null, bestConsecMs: null }, "a disqualified race counts for nothing");
  assert.deepStrictEqual(of("dee"), { laps: 3, bestLapMs: 22000, bestConsecMs: 71000 });
});

test("the format ranks a judged race on its judged figures, and a disqualified winner scores no points", () => {
  const points = { combine: "points", points: [10, 5] };
  const r = race("Points", { ace: [20, 20, 20], bee: [21, 21, 21] }, points);
  penalise(r, "ace", "dq");
  assert.deepStrictEqual(pointsOf(r), { [r.pilots.bee.id]: 10, [r.pilots.ace.id]: 0 });

  // Scored afresh when the group's judging changes, not kept from the judged scoring.
  raceStore.saveFormatVersion(r.event.id, oneGroupFormat(r.session.id, { ...points, judging: "advisory" }));
  assert.deepStrictEqual(pointsOf(r), { [r.pilots.ace.id]: 10, [r.pilots.bee.id]: 5 });
});

// Penalties stay on the race, about what happened in it, and apply to whatever its slot counts
// (decided 7 Nov). A lap penalty finds its lap by time, so it strikes the same lap of a typed-in
// result that agrees with the feed on it.
test("a penalty strikes its lap in a typed-in result when that is what the race's slot counts", () => {
  const r = race("Typed", { ace: [20, 19, 20], bee: [21, 21, 21] }, { ...headsUp, combine: "points", points: [10, 5] });
  penalise(r, "ace", "lap", { lapNumber: 2 });
  const laps = (times) => times.map((lapTime) => ({ lapTime }));
  raceStore.saveResultVersion(raceStore.slotOfHeat(r.heat.id), {
    source: "manual",
    entries: [
      { pilotId: r.pilots.ace.id, laps: laps([20, 19, 19.5]) },
      { pilotId: r.pilots.bee.id, laps: laps([21, 21, 21]) },
    ],
  });

  assert.deepStrictEqual(
    row(r, "ace").lapList.map((lap) => [lap.lapTimeMs, lap.struck]),
    [
      [20000, false],
      [19000, true],
      [19500, false],
    ],
    "the typed-in laps, with the race's penalty on lap 2"
  );
  assert.deepStrictEqual(pointsOf(r), { [r.pilots.bee.id]: 10, [r.pilots.ace.id]: 5 }, "and the format ranks it so");
});

test("the recap carries each pilot's adjustments, and a struck lap is no record", () => {
  const r = race("Recap", { ace: [20, 15, 20], bee: [21, 21, 21] });
  penalise(r, "ace", "lap", { lapNumber: 2 });
  const recap = raceStore.getLastRaceRecap(r.event.id);
  const ace = recap.pilots.find((p) => p.pilotId === String(r.pilots.ace.id));

  assert.deepStrictEqual(
    ace.laps.map(({ struck, status }) => ({ struck, status })),
    [
      { struck: false, status: "event-record" },
      { struck: true, status: "regular" },
      { struck: false, status: "event-record" },
    ],
    "the 15s lap doesn't count, so the record is 20s, which lap 3 equals"
  );
  assert.strictEqual(ace.lapsCounted, 2);
  assert.strictEqual(ace.adjustments.lapsOff, 1);
  assert.deepStrictEqual({ pilotId: recap.fastestLap.pilotId, ms: recap.fastestLap.ms }, { pilotId: String(r.pilots.ace.id), ms: 20000 });
});
