const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const fs = require("fs");

const normalizeRace = require("../services/normalizeRace");
const { unmatchedRace } = require("./unmatchedRace");
const { boardFormat, bracketGraph, championship } = require("./formatFixture");

// The figures of a race frame with nobody matched, so each pilot keeps the source's id.
const figures = (frame, options) => normalizeRace(frame && unmatchedRace(frame), options);

// A race frame from tests/fixtures/race-frames: real races' snapshots, with the teams' names made
// up.
const loadFixture = (name = "finished.json") => JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "race-frames", name), "utf8"));

test("maps a race frame to the normalized shape with totals and pilots", () => {
  const live = loadFixture();
  const frame = live;
  const normalized = figures(frame, {
    lastUpdateMs: 1234,
    statusState: "connected",
  });

  assert.ok(normalized.pilots.length > 0, "pilots should be populated");
  assert.ok(Object.keys(normalized.totalsByPilot).length === normalized.pilots.length);

  const firstPilotId = normalized.pilots[0].id;
  const totals = normalized.totalsByPilot[firstPilotId];

  assert.ok(typeof totals.bestLapMs === "number" || totals.bestLapMs === null);
  assert.ok(typeof totals.bestConsecMs === "number" || totals.bestConsecMs === null);
  assert.ok(typeof totals.totalTimeMs === "number" || totals.totalTimeMs === null);
  assert.ok(typeof totals.position === "number");
});

test("passes sector splits through normalization when present", () => {
  const live = loadFixture("sectors.json");
  const frame = live;

  const normalized = figures(frame, {
    lastUpdateMs: 1234,
    statusState: "connected",
  });

  assert.strictEqual(normalized.capabilities.sectors, true, "sectors capability should be true");

  const lapWithSectors = normalized.laps.find((l) => Array.isArray(l.sectors) && l.sectors.length > 0);
  assert.ok(lapWithSectors, "at least one lap should contain sector data");
  assert.ok(lapWithSectors.sectors.every((s) => typeof s.sectorTimeMs === "number"));

  const lastLap = Object.values(normalized.lastLapsByPilot)[0];
  if (lastLap) {
    assert.ok(Array.isArray(lastLap.sectors), "last lap should carry sector splits");
  }
});

// The sector-carrying fixture is the only real feed with splits: no capture has any, so
// replaying them proves nothing about this. Guards the sector band's tones and personal-best
// lap highlighting on the live path rather than only the mock.
test("tones each sector split from a feed carrying sectors", () => {
  const live = loadFixture("sectors.json");
  const frame = live;
  const map = (standings) =>
    figures(frame, { lastUpdateMs: 1234, statusState: "connected", standings });

  const normalized = map(null);
  const fieldBest = {};
  normalized.laps.forEach((lap) =>
    (lap.sectors || []).forEach((s) => {
      if (!(s.sectorTimeMs >= fieldBest[s.idx])) fieldBest[s.idx] = s.sectorTimeMs;
    })
  );
  const splits = Object.values(normalized.derived.sectorBoard.byPilot).flatMap((row) => row.sectors);
  assert.ok(splits.some((s) => s.sectorTimeMs !== null), "the fixture should put times on the board");
  splits.forEach((s) => {
    if (s.sectorTimeMs === null) return assert.strictEqual(s.status, null, "a split with no time has no tone");
    // With nothing stored, the record is this race's: the field's fastest split is purple.
    assert.strictEqual(s.status === "event-record", s.sectorTimeMs <= fieldBest[s.idx], `sector ${s.idx} ${s.sectorTimeMs}`);
    assert.ok(["event-record", "pilot-best", "regular"].includes(s.status));
  });

  // A quicker split stored from an earlier heat holds the record: nothing here is purple.
  const stored = Object.fromEntries(Object.entries(fieldBest).map(([idx, ms]) => [idx, { ms: ms - 1, pilotId: "earlier" }]));
  const withHistory = map({ bestSectors: stored });
  Object.values(withHistory.derived.sectorBoard.byPilot)
    .flatMap((row) => row.sectors)
    .forEach((s) => assert.notStrictEqual(s.status, "event-record", `sector ${s.idx} ${s.sectorTimeMs}`));

  // Laps: with nothing stored the race's fastest is the record; a quicker stored lap takes it,
  // and each pilot's own fastest is still marked.
  assert.ok(normalized.laps.some((lap) => lap.status === "event-record"), "the race's fastest lap is the record");
  const quickerStored = map({ totalsByPilot: { earlier: { bestLapMs: 1000 } } });
  assert.ok(quickerStored.laps.every((lap) => lap.status !== "event-record"), "a quicker stored lap holds the record");
  assert.ok(quickerStored.laps.some((lap) => lap.status === "pilot-best"), "each pilot's fastest lap is marked");
});

test("retains provisional laps while only scoring official lap count", () => {
  const live = loadFixture("bracket-racing.json");
  const frame = live;
  const normalized = figures(frame, {
    lastUpdateMs: 1,
    statusState: "connected",
  });

  const lapsForPilot = normalized.laps.filter((l) => l.pilotId === "19");
  assert.ok(lapsForPilot.length > 0, "laps should be present for pilot 19");

  const lastLap = lapsForPilot.at(-1);
  assert.strictEqual(lastLap.valid, false, "extra recorded lap should be marked invalid");

  const totals = normalized.totalsByPilot["19"];
  assert.strictEqual(totals.laps, 7, "totals should reflect scored lap count");

  // The source's best and average lap are taken over the laps it scored.
  const scored = live.entrants.find((e) => e.ref === 19).laps.slice(0, 7).map((lap) => lap.seconds);
  assert.ok(Math.abs(totals.bestLapMs - 7325.169) < 1e-3, "best lap from the scored laps only");
  assert.ok(Math.abs(totals.avgLapMs - (scored.reduce((sum, t) => sum + t, 0) / 7) * 1000) < 1e-3, "average likewise");
});

test("pre-start snapshots stay idle/staging with zero laps", () => {
  const live = loadFixture("bracket-staging.json");
  const frame = live;
  const normalized = figures(frame, {
    lastUpdateMs: 1,
    statusState: "connected",
  });

  assert.strictEqual(normalized.session.inProgress, false, "should not report in-progress");
  assert.strictEqual(normalized.session.finished, false, "should not mark finished");
  assert.strictEqual(normalized.raceFlags.state, "staging", "purple flag maps to staging state");
  assert.strictEqual(
    normalized.laps.length,
    0,
    "no laps should surface when feed reports zero laps"
  );
});

// A fixture's laps of `kind` (speedTraps or pitStops) as normalized: every one carrying any,
// and the first pilot's lap `lapNumber`.
function spansIn(fixture, kind, lapNumber) {
  const normalized = figures(loadFixture(fixture), {});
  const firstPilot = normalized.pilots[0].id;
  return {
    all: normalized.laps.flatMap((lap) => lap[kind]),
    onLap: normalized.laps.find((lap) => lap.pilotId === firstPilot && lap.idx === lapNumber)[kind],
  };
}

test("speed traps go on the lap they start on, each with its speed", () => {
  const { all, onLap } = spansIn("speed-traps.json", "speedTraps", 1);
  assert.ok(all.length > 0 && all.every((trap) => typeof trap.speedKph === "number"));
  assert.strictEqual(onLap.length, 5);
});

test("pit stops go on the lap they start on, each with its time", () => {
  const { all, onLap } = spansIn("pit-stops.json", "pitStops", 8);
  assert.ok(all.length > 0 && all.every((stop) => typeof stop.timeMs === "number"));
  assert.ok(onLap.some((stop) => stop.stopNumber === 1));
});

// The foundations guard: best-N-consecutive must have exactly ONE answer.
//
// It used to be computed twice -- by a source's own parser over SCORED laps, written onto
// totalsByPilot, and again by raceDeltas over ALL laps, published as
// derived.pilotBestConsecutive. Both fixtures and real captures happened to agree, so
// nothing caught it; they diverge the moment an unscored lap is quick, and the overlay
// then shows a "record" built on a lap the timing system has not scored.
test("best-N-consecutive agrees between totalsByPilot and derived", () => {
  ["finished.json", "bracket-racing.json", "pit-stops.json", "sectors.json"].forEach((name) => {
    const normalized = figures(loadFixture(name), {});
    Object.entries(normalized.totalsByPilot).forEach(([pilotId, totals]) => {
      const derivedBest = normalized.derived.pilotBestConsecutive[pilotId]?.bestConsecMs ?? null;
      assert.strictEqual(
        totals.bestConsecMs,
        derivedBest,
        `${name} pilot ${pilotId}: bestConsecMs disagrees with derived.pilotBestConsecutive`
      );
    });
  });
});

// No lap is treated as unscored -- see timedLaps() in raceDeltas.js. This
// pins that deliberate choice so it is not quietly reintroduced: the feed states how many
// laps are scored but never which, and guessing by position drops good laps.
test("no lap is excluded from pace metrics while the void rule is unknown", () => {
  const live = loadFixture("bracket-racing.json");
  const target = live.entrants.find((e) => (e.laps || []).length > e.scoredLaps);
  assert.ok(target, "fixture should contain a pilot with more laps listed than scored");

  const normalized = figures(live, {});
  const id = String(target.ref);
  const allTimes = target.laps.map((l) => l.seconds * 1000);

  const fastest = normalized.laps.find((l) => String(l.pilotId) === id && l.lapTimeMs === Math.min(...allTimes));
  assert.ok(
    ["pilot-best", "event-record"].includes(fastest?.status),
    "the best lap should be taken from every timed lap until voided laps can be identified"
  );
  assert.strictEqual(
    (normalized.laps || []).filter((l) => String(l.pilotId) === id).length,
    target.laps.length,
    "every timed lap is published"
  );
});

// --- session.startTime ------------------------------------------------------
//
// The race's start in ms since 1970, as the frame states it.

// A race frame with nobody in it, for the race's own fields.
const raceFrame = (race) => ({
  source: { kind: "race-frame" },
  race: { ref: { round: null, heat: null }, label: null, className: null, state: "racing", startedAtMs: null, ...race },
  entrants: [],
});

test("startTime is the frame's start, and null without one", () => {
  const at = Date.parse("2026-08-29T13:45:30Z");
  assert.strictEqual(figures(raceFrame({ startedAtMs: at }), {}).session.startTime, at);
  assert.strictEqual(figures(raceFrame({}), {}).session.startTime, null);
  assert.strictEqual(figures(null, {}).session.startTime, null, "no race at all");
});

// Our own split timers: pilot 2 misses split 1 on lap 2, so its first two sectors have no time, and is
// then through split 2 while pilot 1, who crossed split 1 after them, is still on the way to it.
test("a missed split is a gap: no time, no lost place, and gaps taken where both have a time", () => {
  const sector = (number, seconds, intoLapSeconds) => ({ number, seconds, intoLapSeconds });
  const full = (number, seconds, [s1, s2]) => ({
    number,
    seconds,
    counts: true,
    sectors: [sector(1, s1, s1), sector(2, s2, s1 + s2), sector(3, seconds - s1 - s2, seconds)],
  });
  const flying = (number, sectors) => ({ number, seconds: null, counts: false, sectors });
  const race = {
    race: { ref: { round: 1, heat: 1 }, state: "racing", startedAtMs: Date.now() - 50000 },
    entrants: [
      { ref: 1, callsign: "One", position: 1, scoredLaps: 1, totalSeconds: 30, laps: [full(1, 30, [10, 10]), flying(2, [sector(1, 12, 12)])] },
      { ref: 2, callsign: "Two", position: 2, scoredLaps: 1, totalSeconds: 31, laps: [full(1, 31, [10, 11]), flying(2, [sector(1, null, null), sector(2, null, 18)])] },
    ],
  };
  const { derived, laps } = normalizeRace(race, { rankingMode: "race_result", raceDistance: 3 });
  assert.deepStrictEqual(laps.at(-1).sectors.map((s) => [s.idx, s.sectorTimeMs, s.intoLapMs]), [[1, null, null], [2, null, 18000]]);
  assert.strictEqual(derived.positionByPilot["2"].trackPosition, 1, "past split 2, so ahead of the pilot past split 1");
  assert.strictEqual(derived.sectorBoard.byPilot["2"].currentSectorIdx, 3);
  assert.strictEqual(derived.sectorBoard.byPilot["2"].sectors[1].sectorTimeMs, 11000, "still the time from lap 1");
  assert.strictEqual(derived.gapsByPilot["2"].ahead.ms, 1000, "at the line, the last point both have a time at");
});

// A source that times sectors may send the lap in progress, with the sectors banked so far (the
// mock does). With no time yet it is nobody's last lap and
// in nobody's totals, but its sectors say how far round the pilot is.
test("a lap in progress carries its sectors, and counts for nothing until it has a time", () => {
  const lap = (number, seconds, sectors) => ({ number, seconds, counts: seconds !== null, sectors: sectors.map((s, i) => ({ number: i + 1, seconds: s })) });
  const entrant = (ref, scoredLaps, laps) => ({ ref, callsign: `P${ref}`, position: ref, scoredLaps, totalSeconds: scoredLaps ? 30 : null, laps });
  const frame = { ...raceFrame({}), entrants: [entrant(1, 1, [lap(1, 30, [10, 10, 10]), lap(2, null, [9])]), entrant(2, 0, [lap(1, null, [11])])] };
  const normalized = figures(frame, {});

  assert.deepStrictEqual(
    normalized.laps.map((l) => [l.pilotId, l.idx, l.lapTimeMs, l.sectors.length]),
    [["1", 1, 30000, 3], ["1", 2, null, 1], ["2", 1, null, 1]]
  );
  assert.strictEqual(normalized.lastLapsByPilot["1"].idx, 1, "the last lap is the last one completed");
  assert.strictEqual(normalized.lastLapsByPilot["2"], undefined);
  assert.deepStrictEqual([normalized.totalsByPilot["1"].bestLapMs, normalized.totalsByPilot["1"].avgLapMs], [30000, 30000]);
  assert.deepStrictEqual([normalized.totalsByPilot["2"].bestLapMs, normalized.totalsByPilot["2"].avgLapMs], [null, null]);
  assert.deepStrictEqual(normalized.derived.hasProgressByPilot, { 1: true, 2: true }, "a banked sector is progress");
});

// A timed heat has no distance to count toward, but the track bar still has to draw a
// number of laps. Those are two different numbers and briefly were one field, which put
// a denominator on the lap counter that chased the leader -- so the leader read "LAP 4/4"
// for the whole race and their marker sat on the final line. See docs/design/ranking-modes.md.
test("an open distance leaves lapCount null but still resolves trackLaps", () => {
  const frame = loadFixture("finished.json");
  const openRace = figures(frame, {
    rankingMode: "consecutive",
    scoringLaps: 3,
    raceDistance: null,
  });
  assert.strictEqual(
    openRace.session.lapCount,
    null,
    "a timed heat counts toward nothing: the lap counter must show no denominator"
  );
  assert.strictEqual(openRace.session.distanceOpen, true);
  assert.ok(
    Number.isInteger(openRace.session.trackLaps) && openRace.session.trackLaps >= 3,
    `trackLaps should be at least the scoring window, got ${openRace.session.trackLaps}`
  );
  // `finished` is what a null distance protects: with a chasing denominator every pilot
  // is permanently on the last lap of a race that has no last lap.
  Object.values(openRace.derived.lapProgressByPilot).forEach((p) => {
    assert.strictEqual(p.totalLaps, null);
    assert.strictEqual(p.finished, false);
    assert.ok(!String(p.display).includes("/"), `no denominator expected, got ${p.display}`);
  });

  // A fixed distance puts the same number in both.
  const fixedRace = figures(frame, {
    rankingMode: "race_result",
    scoringLaps: 3,
    raceDistance: 5,
  });
  assert.strictEqual(fixedRace.session.lapCount, 5);
  assert.strictEqual(fixedRace.session.trackLaps, 5);
  assert.strictEqual(fixedRace.session.distanceOpen, false);
});

// The lap count grows with the leader so the bar always has somewhere to run into, and
// the leader is never pinned at the final line.
test("trackLaps grows past the scoring window as the leader banks laps", () => {
  const { resolveDisplayDistance } = require("../services/raceDeltas");
  assert.strictEqual(resolveDisplayDistance({ raceDistance: null, scoringLaps: 3, leaderLaps: 0 }), 3);
  assert.strictEqual(resolveDisplayDistance({ raceDistance: null, scoringLaps: 3, leaderLaps: 3 }), 4);
  assert.strictEqual(resolveDisplayDistance({ raceDistance: null, scoringLaps: 3, leaderLaps: 6 }), 7);
  // A fixed distance is itself, however many laps the leader has flown.
  assert.strictEqual(resolveDisplayDistance({ raceDistance: 5, scoringLaps: 3, leaderLaps: 9 }), 5);
});

test("the live board ranks the race on the feed with the group it counts towards", () => {
  const frame = loadFixture();
  const ids = figures(frame, {}).pilots.map((pilot) => pilot.id);
  const graph = championship({ entrants: ids, qualifyingSessionId: 1, finalsSessionId: 2, heats: 1, seatsPerHeat: ids.length, hand: { H1: ids } });
  const boardInputs = {
    ...boardFormat(graph, { runs: {}, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: 0 }),
    liveSlot: { id: "qualifying:1:0", group: "qualifying" },
    liveGroupId: "qualifying",
    movementSlot: null,
    liveRaceSlotted: false,
    formats: { qualifying: { rankingMode: "consecutive", scoringLaps: 3 } },
  };
  const normalized = figures(frame, { boardInputs });
  const board = normalized.derived.liveBoard;
  assert.strictEqual(board.title, "Qualifying");
  const windows = Object.values(normalized.derived.pilotBestConsecutive)
    .map((entry) => entry?.bestConsecMs)
    .filter(Number.isFinite);
  assert.ok(windows.length > 0, "the fixture race has windows to rank on");
  assert.strictEqual(board.rows[0].scoringMs, Math.min(...windows));
  assert.ok(board.rows[0].inCurrentRace);
});

test("a bracket race on the feed publishes each pilot's gap to the last place through", () => {
  const frame = loadFixture();
  const ids = figures(frame, {}).pilots.map((pilot) => pilot.id);
  const entrants = [...ids, ...Array.from({ length: 16 - ids.length }, (_, i) => 900 + i)];
  const graph = bracketGraph(entrants, { bracket: "multigp16" });
  const formats = Object.fromEntries(Object.values(graph.nodes).filter((n) => n.type === "rankingGroup").map((n) => [n.id, { rankingMode: "race_result", raceDistance: 3 }]));
  const on = (group, options = { rankingMode: "race_result", raceDistance: 3 }) =>
    figures(frame, {
      ...options,
      boardInputs: { ...boardFormat(graph, { runs: {}, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: 0 }), liveSlot: { id: `${group}:1:0`, group }, liveGroupId: group, movementSlot: null, liveRaceSlotted: false, formats },
    }).derived.throughGap;
  assert.strictEqual(on("bracket.R1").places, 2);
  const finalId = Object.values(graph.nodes).find((n) => n.side === "final").id;
  assert.strictEqual(on(finalId), null, "a final has no cut");
  assert.strictEqual(on("bracket.R1", { rankingMode: "consecutive" }), null, "only heads-up");
});

// --- scoring problems: the admin's warning about how the race on the feed is scored ---------

// Two pilots a lap in, each with their own start time (qualifying) or none (heads-up).
function raceRunning({ ownStarts }) {
  const startedAtMs = ownStarts ? Date.parse("2026-08-29T15:02:31.000Z") : null;
  const entrant = (ref, seconds) => ({
    ref,
    position: ref,
    startedAtMs,
    scoredLaps: 1,
    totalSeconds: seconds,
    laps: [{ number: 1, seconds, counts: true, sectors: [] }],
  });
  return { ...raceFrame({}), entrants: [entrant(1, 30), entrant(2, 31)] };
}
const FINAL = { session: "Finals", group: { id: "final-A", title: "A Final" }, hasFormat: true, fault: null };
const problemsOf = (frame, options) => figures(frame, options).session.scoringProblems;

test("no problems when the race is run the way its rules score it, or nothing says how it is scored", () => {
  assert.deepStrictEqual(problemsOf(raceRunning({ ownStarts: false }), { rankingMode: "race_result", raceDistance: 3, rulesFrom: FINAL }), []);
  assert.deepStrictEqual(problemsOf(raceRunning({ ownStarts: true }), { rankingMode: "consecutive", rulesFrom: { ...FINAL, group: { id: "quali", title: "Qualifying" } } }), []);
  assert.deepStrictEqual(problemsOf(raceRunning({ ownStarts: false }), {}), [], "a direct call with no rulesFrom");
});

test("a session outside the format, or an event without one, is scored by the default rules, and says so", () => {
  const outside = problemsOf(raceRunning({ ownStarts: true }), { rulesFrom: { ...FINAL, session: "Practice", group: null } });
  assert.deepStrictEqual(outside.map((p) => [p.code, p.level]), [["not-in-format", "warn"]]);
  assert.match(outside[0].text, /^Practice isn't in the event's format, so its races are scored by the default rules \(best 3 consecutive laps\)/);
  const none = problemsOf(raceRunning({ ownStarts: true }), { rulesFrom: { ...FINAL, group: null, hasFormat: false } });
  assert.deepStrictEqual(none.map((p) => p.code), ["no-format"]);
  const broken = problemsOf(raceRunning({ ownStarts: true }), { rulesFrom: { ...FINAL, group: null, fault: "a loop" } });
  assert.deepStrictEqual(broken.map((p) => [p.code, p.level]), [["format-fault", "bad"]]);
});

test("a race the timing system runs heads-up but its rules score as qualifying is flagged, and the reverse", () => {
  // Laps flown with no start times of their own: the timing system started everyone together.
  const headsUp = problemsOf(raceRunning({ ownStarts: false }), { rankingMode: "consecutive", rulesFrom: { ...FINAL, group: { id: "quali", title: "Qualifying" } } });
  assert.deepStrictEqual(headsUp.map((p) => [p.code, p.level, p.node]), [["heads-up-scored-as-qualifying", "bad", "quali"]]);
  assert.match(headsUp[0].text, /heads-up, from one start, but Qualifying's rules score it as qualifying/);

  // Each pilot started their own run, in a race scored from the start tone.
  const qualifying = problemsOf(raceRunning({ ownStarts: true }), { rankingMode: "race_result", raceDistance: 3, rulesFrom: FINAL });
  assert.deepStrictEqual(qualifying.map((p) => [p.code, p.node]), [["qualifying-scored-as-heads-up", "final-A"]]);

  // Outside the format and run heads-up: both.
  const both = problemsOf(raceRunning({ ownStarts: false }), { rulesFrom: { ...FINAL, session: "Practice", group: null } });
  assert.deepStrictEqual(both.map((p) => p.code), ["not-in-format", "heads-up-scored-as-qualifying"]);
  assert.match(both[1].text, /but the default rules score it as qualifying/);

  // Nobody has finished a lap yet: nothing to tell from.
  const grid = raceRunning({ ownStarts: false });
  grid.entrants.forEach((entrant) => {
    entrant.scoredLaps = 0;
    entrant.laps = [];
  });
  assert.deepStrictEqual(problemsOf(grid, { rankingMode: "consecutive", rulesFrom: FINAL }), []);
});
