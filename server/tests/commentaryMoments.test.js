const test = require("node:test");
const assert = require("node:assert");
const { detectMoments, pilotNames } = require("../services/commentary/moments");
const { KINDS } = require("../services/commentary/kinds");

// Commentary detection (docs/design/race-commentary-log.md, "The moments"): what is worth
// saying between two states of the store. Each case builds the two states from a base race.

const PILOTS = [
  { id: "1", name: "Hawk" },
  { id: "2", name: "Spark" },
  { id: "3", name: "Ziggy" },
];

const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
// `base` with `patch` laid over it, plain objects merged key by key, anything else replaced.
function over(base, patch) {
  const out = { ...base };
  Object.entries(patch).forEach(([k, v]) => {
    out[k] = isObject(v) && isObject(base[k]) ? over(base[k], v) : v;
  });
  return out;
}

// Event 1, heat 10 racing heads-up on the feed, with three pilots. `patch` changes it.
const race = (patch = {}) =>
  over(
    {
      standings: { eventId: 1, pilots: PILOTS },
      session: { heatDbId: 10, startType: "heads_up", judging: "off", round: 2, information: "Heat 3/6" },
      raceFlags: { state: "racing" },
      pilots: PILOTS,
      derived: {},
    },
    patch
  );

// Detection, checked against the declarations: every moment is a kind, with a value (null when
// unknown) for every placeholder its kind supplies.
function detect(prev, next) {
  const moments = detectMoments(prev, next);
  moments.forEach((m) => {
    assert.ok(KINDS[m.kind], `${m.kind} is declared`);
    Object.keys(KINDS[m.kind]).forEach((p) => assert.ok(p in m.values, `${m.kind} supplies {${p}}`));
  });
  return moments;
}
const kinds = (moments) => moments.map((m) => m.kind);

// A qualifying race, with what the pilots had from earlier races (`standings`) and the live state.
const qualifying = (patch = {}) =>
  race(over({ session: { startType: "lap_only", rankingMode: "consecutive" }, standings: { scoringLaps: 3, totalsByPilot: { 2: { laps: 9, bestLapMs: 20000, bestConsecMs: 63000 } } }, totalsByPilot: { 2: { laps: 2 } } }, patch));
const pbDelta = (lapPbMs, pbMs = null) => ({ derived: { pilotDelta: { 2: { lapPbMs, lapPbStatus: "personal-best", pbMs, pbStatus: pbMs ? "personal-best" : null } } } });

test("a personal best is said when a pilot who raced earlier beats their best", () => {
  assert.deepStrictEqual(detect(qualifying(pbDelta(20000)), qualifying(pbDelta(19500))), [{ kind: "lap-pb", heatId: 10, values: { pilot: "Spark", time: 19500 } }]);
  assert.deepStrictEqual(kinds(detect(qualifying(), qualifying(pbDelta(19500)))), ["lap-pb"], "on their first lap of the race, against the event's figures");
  assert.deepStrictEqual(detect(qualifying(pbDelta(20000)), qualifying(pbDelta(20000))), [], "no faster");
  assert.deepStrictEqual(detect(qualifying(), qualifying(pbDelta(20500))), [], "slower than the event's figures");
  const regular = over(pbDelta(19500), { derived: { pilotDelta: { 2: { lapPbStatus: "regular" } } } });
  assert.deepStrictEqual(detect(qualifying(pbDelta(20000)), qualifying(regular)), [], "the best is not from this race");
});

test("a personal best is not said in a pilot's first race", () => {
  const first = { standings: { totalsByPilot: { 2: { laps: 2, bestLapMs: 21000 } } } };
  assert.deepStrictEqual(detect(qualifying(over(first, pbDelta(21000))), qualifying(over(first, pbDelta(20000)))), []);
});

test("the scored figure's personal best is said in qualifying with a window of laps", () => {
  const was = qualifying(pbDelta(20000, 63000));
  assert.deepStrictEqual(detect(was, qualifying(pbDelta(20000, 62000))), [{ kind: "consec-pb", heatId: 10, values: { pilot: "Spark", time: 62000, laps: 3 } }]);
  const fastest = { session: { rankingMode: "fastest_laps" }, standings: { totalsByPilot: { 2: { bestFastestAvgMs: 21000 } } } };
  assert.deepStrictEqual(kinds(detect(qualifying(over(fastest, pbDelta(20000, 21000))), qualifying(over(fastest, pbDelta(20000, 20500))))), ["average-pb"]);
  assert.deepStrictEqual(kinds(detect(qualifying(over({ standings: { scoringLaps: 1 } }, pbDelta(20000, 20000))), qualifying(over({ standings: { scoringLaps: 1 } }, pbDelta(19500, 19500))))), ["lap-pb"], "a one-lap window is the single lap");
  assert.deepStrictEqual(kinds(detect(qualifying(over({ session: { startType: "heads_up" } }, pbDelta(20000, 63000))), qualifying(over({ session: { startType: "heads_up" } }, pbDelta(20000, 62000))))), [], "a heads-up race is not scored on it");
});

test("a personal best that is also the event's record is left to the record's line", () => {
  const records = (ms) => ({ derived: { eventRecords: { fastestLap: { pilotId: "2", ms, lapNumber: 3 } } } });
  assert.deepStrictEqual(kinds(detect(qualifying(over(pbDelta(20000), records(20000))), qualifying(over(pbDelta(19500), records(19500))))), ["lap-record"]);
});

test("a sector's record falling in this race is said, not the first time through it", () => {
  const sectors = (ms, setThisHeat = true) => ({ derived: { sectorRecords: { sectors: [{ idx: 2, ms, pilotId: "2", setThisHeat }] } } });
  assert.deepStrictEqual(detect(race(sectors(8000)), race(sectors(7500))), [{ kind: "sector-record", heatId: 10, values: { pilot: "Spark", sector: 2, time: 7500 } }]);
  assert.deepStrictEqual(detect(race(sectors(null)), race(sectors(8000))), [], "nothing to beat");
  assert.deepStrictEqual(detect(race(sectors(8000)), race(sectors(7500, false))), [], "not set in this race");
  assert.deepStrictEqual(detect(race(sectors(7500)), race(sectors(8000))), [], "a slower record is none");
});

test("only a new top speed is said: of the race once there is one to beat, or of the event", () => {
  const trap = (pilotId, speedKph) => ({ pilotId, speedTraps: [{ trapNumber: 1, speedKph }] });
  const event = (kph) => ({ standings: { totalsByPilot: { 1: { topSpeedKph: kph } } } });
  const laps = (...list) => ({ laps: list });
  assert.deepStrictEqual(detect(race(laps(trap("1", 100))), race(laps(trap("1", 100), trap("2", 110)))), [{ kind: "top-speed", heatId: 10, values: { pilot: "Spark", speed: 110 } }]);
  assert.deepStrictEqual(detect(race(laps(trap("1", 100))), race(laps(trap("1", 100), trap("2", 90)))), [], "slower");
  assert.deepStrictEqual(detect(race(laps()), race(laps(trap("1", 100)))), [], "the first reading of a race has nothing to beat");
  assert.deepStrictEqual(kinds(detect(race({ ...laps(), ...event(95) }), race({ ...laps(trap("1", 100)), ...event(95) }))), ["speed-record"], "unless it beats the event's");
  assert.deepStrictEqual(detect(race({ ...laps(), ...event(120) }), race({ ...laps(trap("1", 100)), ...event(120) })), [], "the event's still stands");
});

test("a pit stop is said once, and a feed catching up with several is not", () => {
  const stops = (...numbers) => ({ pilotId: "2", pitStops: numbers.map((stopNumber) => ({ stopNumber, timeMs: 5100 })) });
  const laps = (...list) => ({ laps: list });
  assert.deepStrictEqual(detect(race(laps(stops())), race(laps(stops(1)))), [{ kind: "pit-stop", heatId: 10, values: { pilot: "Spark", time: 5100 } }]);
  assert.deepStrictEqual(detect(race(laps(stops(1))), race(laps({ ...stops(1) }))), [], "already said");
  assert.deepStrictEqual(detect(race(laps(stops())), race(laps(stops(1, 2)))), [], "two in one update");
});

// A pilot's lap 5 just completed, graded `grade`, with pit stops on the laps given.
const lapDone = (grade, ...stopLaps) => ({
  laps: stopLaps.map((lapStart, i) => ({ pilotId: "2", pitStops: [{ stopNumber: i + 1, lapStart, lapFinish: lapStart, timeMs: 5000 }] })),
  derived: { paceByPilot: { 2: { source: "pilot", lastLapGrade: grade } }, positionByPilot: { 2: { completedLaps: 5 } } },
});
const lapBefore = (...stopLaps) => over(lapDone(null, ...stopLaps), { derived: { positionByPilot: { 2: { completedLaps: 4 } } } });

test("a lap a pit stop accounts for is not called off the pace: the in-lap and the out-lap", () => {
  const offPaceKinds = (...stopLaps) => kinds(detect(qualifying(lapBefore(...stopLaps)), qualifying(lapDone("way", ...stopLaps)))).filter((k) => k !== "pit-stop");
  assert.deepStrictEqual(offPaceKinds(5), [], "the stop is on this lap");
  assert.deepStrictEqual(offPaceKinds(4), [], "the lap after the stop");
  assert.deepStrictEqual(offPaceKinds(3), ["way-off-pace"], "two laps after is the pilot's own");
  assert.deepStrictEqual(offPaceKinds(6), ["way-off-pace"], "the lap before is the pilot's own");
  assert.deepStrictEqual(offPaceKinds(), ["way-off-pace"], "no stop at all");
});

test("a heads-up race at an event with pit stops is called off the pace from completed laps, not live", () => {
  const live = (grade, patch = {}) => race(over({ derived: { paceByPilot: { 2: { source: "pilot" } }, positionByPilot: { 2: { completedLaps: 4, paceGrade: grade } } } }, patch));
  assert.deepStrictEqual(kinds(detect(live(null), live("way"))), ["way-off-pace"], "live with no stops seen");
  const stopped = { laps: [{ pilotId: "1", pitStops: [{ stopNumber: 1, lapStart: 2, lapFinish: 2, timeMs: 5000 }] }] };
  assert.deepStrictEqual(detect(live(null, stopped), live("way", stopped)), [], "a stop in this race");
  const earlier = { standings: { totalsByPilot: { 1: { pitStopCount: 1 } } } };
  assert.deepStrictEqual(detect(live(null, earlier), live("way", earlier)), [], "a stop in a finished race");
  const lapGraded = (done) => race(over(earlier, over(lapDone("far"), { derived: { positionByPilot: { 2: { completedLaps: done } } } })));
  assert.deepStrictEqual(kinds(detect(lapGraded(4), lapGraded(5))), ["far-off-pace"], "the completed lap is");
  const won = over(lapGraded(5), { derived: { finishByPilot: { 1: { place: 1 } } } });
  assert.deepStrictEqual(detect(over(lapGraded(4), { derived: { finishByPilot: { 1: { place: 1 } } } }), won), [], "nothing once the race is won");
});

test("the green flag starts the race, once", () => {
  const [start, ...rest] = detect(race({ raceFlags: { state: "arming" } }), race());
  assert.strictEqual(rest.length, 0);
  // The live race by the label its timing sent, said with "/" as "of".
  assert.deepStrictEqual(start, { kind: "race-start", heatId: 10, values: { race: "Heat 3/6", pilots: ["Hawk", "Spark", "Ziggy"] } });
  assert.deepStrictEqual(detect(race(), race()), [], "still racing");
});

test("pilots are called by the name they race under, and by their full name only without one", () => {
  const named = [
    { id: "1", name: "Full Name One", nickname: "Hawk" },
    { id: "2", name: "Spark", nickname: null },
  ];
  const state = (flag) => race({ raceFlags: { state: flag }, pilots: named, standings: { pilots: named } });
  const [start] = detect(state("arming"), state("racing"));
  assert.deepStrictEqual(start.values.pilots, ["Hawk", "Spark"]);
  assert.deepStrictEqual([...pilotNames(state("racing"))], [["1", "Hawk"], ["2", "Spark"]], "and wherever a line looks a pilot up");
});

test("the same race set up again with no checkered is called back; a different one is not", () => {
  const racing = race({ session: { heat: 3 } });
  const staging = (heat) => race({ raceFlags: { state: "staging" }, session: { heatDbId: null, heat } });
  assert.deepStrictEqual(detect(racing, staging(3)), [{ kind: "race-called-back", heatId: 10, values: { race: "Heat 3/6" } }]);
  assert.deepStrictEqual(detect(racing, staging(4)), [], "the feed moved on to the next heat");
  assert.deepStrictEqual(kinds(detect(race({ raceFlags: { state: "finished" }, session: { heat: 3 } }), staging(3))), [], "after a checkered");
});

// Positions on track, by pilot: [place, completed laps, extra].
const placed = (byPilot) =>
  Object.fromEntries(
    Object.entries(byPilot).map(([id, [place, completedLaps, extra = {}]]) => [id, { racePosition: place, trackPosition: place, completedLaps, ...extra }])
  );

test("a heads-up lead change names the new leader and the lap, once lap 1 is done; qualifying has none", () => {
  const prev = race({ derived: { positionByPilot: placed({ 1: [1, 1], 2: [2, 1] }) } });
  const next = race({ derived: { positionByPilot: placed({ 1: [2, 1], 2: [1, 2] }), raceLap: { currentLap: 2 } } });
  assert.deepStrictEqual(detect(prev, next), [{ kind: "lead-change", heatId: 10, values: { pilot: "Spark", lap: 2 } }]);
  const lapOnly = { session: { startType: "lap_only" } };
  assert.deepStrictEqual(detect(over(prev, lapOnly), over(next, lapOnly)), [], "ahead on track is not winning");
  const level = race({ derived: { positionByPilot: placed({ 1: [1, 1], 2: [1, 1] }) } });
  assert.deepStrictEqual(detect(prev, level), [], "two level: nobody has taken the lead");
  const offTheGrid = race({ derived: { positionByPilot: placed({ 1: [1, 0], 2: [2, 0] }) } });
  assert.deepStrictEqual(detect(offTheGrid, race({ derived: { positionByPilot: placed({ 1: [2, 0], 2: [1, 0] }) } })), [], "lap 1 sorting itself out");
  assert.deepStrictEqual(detect(race(), offTheGrid), [], "the first pilot placed takes nothing from anyone");
});

test("a pass below the lead names who was passed, but not a pilot the timing has lost", () => {
  const prev = race({ derived: { positionByPilot: placed({ 1: [1, 2], 2: [2, 2], 3: [3, 2] }) } });
  const passed = race({ derived: { positionByPilot: placed({ 1: [1, 2], 2: [3, 2], 3: [2, 3] }) } });
  assert.deepStrictEqual(detect(prev, passed), [{ kind: "pass", heatId: 10, values: { pilot: "Ziggy", passed: ["Spark"], place: 2 } }]);
  const stopped = race({ derived: { positionByPilot: placed({ 1: [1, 2], 2: [3, 2, { stale: true }], 3: [2, 3] }) } });
  assert.deepStrictEqual(detect(prev, stopped), [], "past a pilot who has stopped");
  const early = race({ derived: { positionByPilot: placed({ 1: [1, 1], 2: [2, 0], 3: [3, 0] }) } });
  assert.deepStrictEqual(detect(early, race({ derived: { positionByPilot: placed({ 1: [1, 1], 2: [3, 0], 3: [2, 1] }) } })), [], "on lap 1");
});

test("the leader lapping a pilot still flying", () => {
  const down = (n, extra = {}) => race({ derived: { positionByPilot: placed({ 1: [1, 4, { lapsDown: 0 }], 3: [3, 2, { lapsDown: n, ...extra }] }) } });
  assert.deepStrictEqual(detect(down(0), down(1)), [{ kind: "lapped", heatId: 10, values: { pilot: "Hawk", lapped: "Ziggy" } }]);
  assert.deepStrictEqual(detect(down(1), down(1)), [], "said once");
  assert.deepStrictEqual(detect(down(0), down(1, { stale: true })), [], "one who has stopped is already off the pace");
});

// The fight for first: Hawk ahead of Spark by `gapMs`, each with `laps` done, in a 3-lap race.
const front = (laps, gapMs, band, totalLaps = 3) =>
  race({
    derived: {
      positionByPilot: placed({ 1: [1, laps[0]], 2: [2, laps[1]] }),
      battles: [{ position: 1, aheadPilotId: "1", behindPilotId: "2", gapMs, band }],
      raceLap: { totalLaps },
    },
  });

test("the end of each lap: the leader, and the pilot behind by how close they are", () => {
  assert.deepStrictEqual(detect(front([1, 0], null, null), front([1, 1], 1800, "close")), [
    { kind: "lap-end", heatId: 10, values: { lap: 1, leader: "Hawk", gap: { kind: "gap-close", values: { pilot: "Spark", time: 1800 } } } },
  ]);
  const gapKind = (gapMs, band) => detect(front([1, 0], null, null), front([1, 1], gapMs, band))[0].values.gap.kind;
  assert.deepStrictEqual(
    [gapKind(600, "neck-and-neck"), gapKind(4000, null), gapKind(12000, "clear")],
    ["gap-neck-and-neck", "gap", "gap-clear"]
  );
  assert.deepStrictEqual(detect(front([2, 1], 1800, "close"), front([2, 1], 1700, "close")), [], "the lap is told once, when both have crossed");
  assert.deepStrictEqual(kinds(detect(front([2, 1], 1800, "close"), front([2, 2], 1800, "close"))), ["final-lap"], "the lap before the last");
  assert.deepStrictEqual(detect(front([3, 2], 1800, "close"), front([3, 3], 1800, "close")), [], "the last is the winner's");
  assert.deepStrictEqual(kinds(detect(front([2, 1], 1800, "close", null), front([2, 2], 1800, "close", null))), ["lap-end"], "a timed race has no final lap");
});

test("a gap behind a pilot opening to clear, between the same two", () => {
  const prev = front([2, 2], 8000, null);
  assert.deepStrictEqual(detect(prev, front([2, 2], 11000, "clear")), [
    { kind: "big-gap", heatId: 10, values: { pilot: "Hawk", behind: "Spark", time: 11000 } },
  ]);
  assert.deepStrictEqual(detect(front([2, 2], 11000, "clear"), front([2, 2], 12000, "clear")), [], "said as it opens");
  const finished = over(front([3, 3], 20000, "clear"), { derived: { positionByPilot: { 1: { finished: true } } } });
  assert.deepStrictEqual(kinds(detect(front([3, 2], 8000, null), finished)), [], "the winner's margin once they have finished");
});

test("the winner, and nothing when the checkered frame repeats", () => {
  const lastLap = race({ derived: { positionByPilot: placed({ 2: [1, 2] }) } });
  const won = over(lastLap, { derived: { finishByPilot: { 2: { place: 1, ms: 91234, dnf: false } } } });
  assert.deepStrictEqual(detect(lastLap, won), [{ kind: "winner", heatId: 10, values: { pilot: "Spark", time: 91234, pilotId: "2" } }]);
  assert.deepStrictEqual(detect(won, over(won, {})), [], "the same frame again");
});

test("a record only when it gets faster, and its holder is in the race", () => {
  const records = (lap, consec) => ({ derived: { eventRecords: { fastestLap: lap, fastestConsec: consec } } });
  const prev = race(records({ pilotId: "1", ms: 20000, lapNumber: 2 }, { pilotId: "1", ms: 61000, count: 3 }));
  const faster = race(records({ pilotId: "2", ms: 19500, lapNumber: 4 }, { pilotId: "2", ms: 60000, count: 3 }));
  assert.deepStrictEqual(detect(prev, faster), [
    { kind: "lap-record", heatId: 10, values: { pilot: "Spark", time: 19500, lap: 4 } },
    { kind: "consec-record", heatId: 10, values: { pilot: "Spark", time: 60000, laps: 3, pilotId: "2" } },
  ]);
  assert.deepStrictEqual(detect(faster, prev), [], "rebuilt slower after a penalty");
  const elsewhere = race(records({ pilotId: "9", ms: 19000, lapNumber: 1 }, null));
  assert.deepStrictEqual(detect(prev, elsewhere), [], "set by a pilot not in this race");
});

test("heads-up: off the pace at the lap's first grade, then only at way off, and again next lap", () => {
  const graded = (grade, lap = 3) =>
    race({
      derived: {
        positionByPilot: { 1: { paceGrade: grade } },
        paceByPilot: { 1: { source: "pilot" } },
        lapProgressByPilot: { 1: { currentLap: lap } },
      },
    });
  const said = (from, to) => kinds(detect(from, to));
  assert.deepStrictEqual(said(graded(null), graded("off")), ["off-pace"]);
  assert.deepStrictEqual(said(graded("off"), graded("off")), [], "the same step is said once");
  assert.deepStrictEqual(said(graded("off"), graded("far")), [], "the middle step goes unsaid");
  assert.deepStrictEqual(said(graded("far"), graded("way")), ["way-off-pace"], "way off, when the marker greys");
  assert.deepStrictEqual(said(graded(null), graded("far")), ["far-off-pace"], "the first call is at the grade it finds");
  assert.deepStrictEqual(said(graded(null), graded("way")), ["way-off-pace"], "a jump says only where it lands");
  assert.deepStrictEqual(said(graded("far", 4), graded(null, 4)), [], "the next crossing clears it");
  assert.deepStrictEqual(said(graded(null, 4), graded("off", 4)), ["off-pace"], "and the next lap can be called again");
  assert.deepStrictEqual(detect(graded(null), graded("off"))[0].values, { pilot: "Hawk", lap: 3 });

  const won = (grade) => over(graded(grade), { derived: { finishByPilot: { 2: { place: 1, ms: 91234, dnf: false } } } });
  assert.deepStrictEqual(said(won(null), won("way")), [], "nothing once the race is won");

  const shrunk = over(graded("off"), { derived: { paceByPilot: { 1: { source: "blended" } } } });
  assert.deepStrictEqual(said(graded(null), shrunk), [], "a usual lap partly the field's is not theirs");
});

test("qualifying: every slow lap as it is completed, and never a pilot who has landed", () => {
  const lap = (completed, grade) =>
    race({
      session: { startType: "lap_only" },
      derived: { positionByPilot: { 1: { completedLaps: completed } }, paceByPilot: { 1: { source: "pilot", lastLapGrade: grade } } },
    });
  assert.deepStrictEqual(detect(lap(2, null), lap(3, "off")), [{ kind: "off-pace", heatId: 10, values: { pilot: "Hawk", lap: 3 } }]);
  assert.deepStrictEqual(kinds(detect(lap(3, "off"), lap(4, "off"))), ["off-pace"], "the same grade again is said again");
  assert.deepStrictEqual(detect(lap(4, "off"), lap(4, "off")), [], "landed: a new frame, but no new lap");
});

// The last race as the recap publishes it: a heads-up race, scored on its finishing order.
const recap = (heatId, extra = {}) => ({
  heatId,
  name: "Heat 3/6",
  fullName: "Heat 3/6",
  nameInRound: "Heat 3/6",
  resultStatus: "provisional",
  judging: "off",
  rankingMode: "race_result",
  pilots: [
    { pilotId: "2", name: "Spark", boardPosition: 1, placesGained: 2, enteredBoard: false },
    { pilotId: "1", name: "Hawk", boardPosition: 4, placesGained: 0, enteredBoard: false },
    { pilotId: "3", name: "Ziggy", boardPosition: 6, placesGained: null, enteredBoard: true },
  ],
  ...extra,
});

test("the result in its three wordings: judging off, judging on, and a flag waiting", () => {
  const prev = race({ derived: { lastRace: recap(9) } });
  const next = (patch) => over(race({ derived: { lastRace: recap(10) } }), patch);
  const [plain] = detect(prev, next({}));
  assert.deepStrictEqual(plain, {
    kind: "result",
    heatId: 10,
    values: {
      race: "Heat 3/6",
      winner: "Spark",
      second: "Hawk",
      third: "Ziggy",
      order: ["Spark", "Hawk", "Ziggy"],
      reviewed: [],
      pilots: null,
      orderIds: ["2", "1", "3"],
      resultStatus: "provisional",
    },
  });
  const judged = (judging, patch = {}) => next(over({ derived: { lastRace: { judging } } }, patch));
  assert.strictEqual(detect(prev, judged("advisory"))[0].kind, "result-provisional");
  assert.strictEqual(detect(prev, next({ session: { judging: "advisory" } }))[0].kind, "result", "the mode is the race's, not the feed's");
  const flagged = detect(prev, judged("judged", { derived: { underReview: ["1"] } }))[0];
  assert.deepStrictEqual([flagged.kind, flagged.values.reviewed], ["result-under-review", ["Hawk"]]);

  const stated = judged("advisory");
  assert.deepStrictEqual(detect(stated, over(stated, { derived: { underReview: ["1"] } })), [], "a flag raised after it was stated");
});

test("a race scored on laps is told pilot by pilot, with where it leaves each on the board", () => {
  const pilot = (pilotId, name, figures) => ({ pilotId, name, scoringMs: null, lapsCounted: 0, totalTimeMs: null, ...figures });
  const qualifying = recap(10, {
    rankingMode: "consecutive",
    scoringLaps: 3,
    pilots: [
      pilot("2", "Spark", { scoringMs: 82600, lapsCounted: 4, boardPosition: 1, placesGained: 2, enteredBoard: false }),
      pilot("1", "Hawk", { scoringMs: 96100, lapsCounted: 3, boardPosition: 4, placesGained: 0, enteredBoard: false }),
      pilot("3", "Ziggy", { lapsCounted: 2, totalTimeMs: 66000, boardPosition: 6, placesGained: null, enteredBoard: true }),
      pilot("4", "Dart", { boardPosition: 7, placesGained: -1, enteredBoard: false }),
      pilot("5", "Echo", { boardPosition: null, disqualified: true }),
    ],
  });
  const [said, ...rest] = detect(race({ derived: { lastRace: recap(9) } }), race({ derived: { lastRace: qualifying } }));
  assert.deepStrictEqual(rest, [], "the board is in the result, not lines of its own");
  assert.deepStrictEqual([said.values.winner, said.values.second, said.values.third], [null, null, null]);
  assert.deepStrictEqual(said.values.pilots, [
    { kind: "heat-pilot", values: { pilot: "Spark", laps: 3, time: 82600, board: { kind: "board-up", values: { place: 1, gained: 2 } } } },
    { kind: "heat-pilot", values: { pilot: "Hawk", laps: 3, time: 96100, board: { kind: "board-held", values: { place: 4 } } } },
    { kind: "heat-pilot-short", values: { pilot: "Ziggy", laps: 2, time: 66000, board: { kind: "board-new", values: { place: 6 } } } },
    { kind: "heat-pilot-none", values: { pilot: "Dart" } },
    { kind: "heat-pilot-disqualified", values: { pilot: "Echo" } },
  ]);
  const averaged = detect(race({ derived: { lastRace: recap(9) } }), race({ derived: { lastRace: { ...qualifying, rankingMode: "fastest_laps" } } }));
  assert.strictEqual(averaged[0].values.pilots[0].kind, "heat-pilot-average");
});

// A bracket with race 1 run or not, and race 7 waiting for its top two.
const bracket = (r1Done) => [
  {
    id: "bracket",
    result: "Pro",
    pilots: PILOTS.map((p) => ({ pilotId: Number(p.id), name: p.name })),
    races: [
      {
        id: "bracket.R1",
        title: "Race 1",
        state: r1Done ? "done" : "next",
        seats: r1Done
          ? [
              { pilotId: 1, place: 1, outcome: "through" },
              { pilotId: 2, place: 2, outcome: "drop" },
              { pilotId: 3, place: 3, outcome: "out", finishes: { from: 13, to: 16 } },
            ]
          : [{ pilotId: 1 }, { pilotId: 2 }, { pilotId: 3 }],
      },
      { id: "bracket.R5", title: "Race 5", state: "wait", seats: [{ pilotId: r1Done ? 2 : null }] },
      { id: "bracket.R7", title: "Race 7", state: "wait", seats: [{ pilotId: r1Done ? 1 : null }] },
    ],
    smallFinal: null,
    final: { id: "bracket.final", title: "Final", state: "wait", seats: [] },
  },
];

test("a bracket race run: where each pilot goes next, or where they finish", () => {
  const moments = detect(race({ derived: { brackets: bracket(false) } }), race({ derived: { brackets: bracket(true) } }));
  assert.deepStrictEqual(moments, [
    { kind: "bracket-through", heatId: null, values: { pilot: "Hawk", place: 1, race: "Race 7" } },
    { kind: "bracket-drop", heatId: null, values: { pilot: "Spark", place: 2, race: "Race 5" } },
    { kind: "bracket-out", heatId: null, values: { pilot: "Ziggy", place: 3, finishes: { from: 13, to: 16 }, result: "Pro" } },
  ]);
});

// Qualifying seeding the A final and a bracket's race 1, complete or not.
const seeding = (complete, aFinal = [2, 1]) => [
  {
    ranking: "qualifying",
    title: "Qualifying",
    complete,
    races: [
      { race: "final-A", lineup: 0, title: "A Final", pilotIds: complete ? aFinal : [null, null] },
      { race: "bracket.R1", lineup: 0, title: "Race 1", pilotIds: null },
    ],
    result: null,
    out: complete ? [{ pilotId: 3, place: 3 }] : [],
  },
];

test("qualifying complete: the whole field run down, and nothing about seats before", () => {
  const prev = race({ derived: { seeding: seeding(false), brackets: bracket(false) } });
  const next = race({ derived: { seeding: seeding(true), brackets: bracket(false) } });
  assert.deepStrictEqual(detect(prev, next), [
    { kind: "ranking-complete", heatId: null, values: { ranking: "Qualifying" } },
    { kind: "rundown", heatId: null, values: { race: "A Final", pilots: ["Spark", "Hawk"] } },
    { kind: "rundown", heatId: null, values: { race: "Race 1", pilots: ["Hawk", "Spark", "Ziggy"] } },
    { kind: "rundown-out", heatId: null, values: { pilots: ["Ziggy"], finishes: { from: 3, to: 3 }, result: null } },
  ]);
  const split = [{ ...seeding(true)[0], out: [{ pilotId: 3, place: null }] }];
  assert.strictEqual(detect(prev, race({ derived: { seeding: split, brackets: bracket(false) } })).at(-1).values.finishes, null, "no place where the ranking goes to several results");
  const projected = race({ derived: { seeding: [{ ...seeding(false)[0], races: [{ race: "final-A", lineup: 0, title: "A Final", pilotIds: [1, 2] }] }] } });
  assert.deepStrictEqual(detect(prev, projected), [], "a seat that is not settled");

  const changed = race({ derived: { seeding: seeding(true, [1, 2]), brackets: bracket(false) } });
  assert.deepStrictEqual(detect(next, changed), [
    { kind: "rundown-changed", heatId: null, values: { race: "A Final", pilots: ["Hawk", "Spark"] } },
  ]);
});

test("a bracket race that has run lists its seats by place, which is no change of seats", () => {
  const ran = bracket(true);
  const [first, second, third] = ran[0].races[0].seats;
  ran[0].races[0].seats = [second, first, third];
  const before = race({ derived: { seeding: seeding(true), brackets: bracket(false) } });
  const after = race({ derived: { seeding: seeding(true), brackets: ran } });
  assert.deepStrictEqual(kinds(detect(before, after)).filter((kind) => kind.startsWith("rundown")), []);
});

test("up next, and what a bracket race decides", () => {
  const nextHeat = {
    slot: "bracket.R7:1:0",
    name: "R7",
    fullName: "Race 7, winners round 1",
    nameInRound: "Race 7",
    roundNumber: 1,
    pilots: [{ pilotId: "1", name: "Hawk" }, { pilotId: "2", name: "Spark" }],
    stakes: {
      result: null,
      places: [
        { places: [1, 2], outcome: "through", to: { code: "R12", title: "Race 12" } },
        { places: [3, 4], outcome: "out", to: null, finishes: { from: 9, to: 12 } },
      ],
    },
  };
  assert.deepStrictEqual(detect(race(), race({ derived: { nextHeat } })), [
    { kind: "up-next", heatId: null, values: { race: "Race 7, winners round 1", pilots: ["Hawk", "Spark"] } },
    { kind: "stakes-through", heatId: null, values: { places: [1, 2], race: "Race 12" } },
    { kind: "stakes-out", heatId: null, values: { places: [3, 4], finishes: { from: 9, to: 12 }, result: null } },
  ]);
});

test("a round is said once, when the next race is in a later round than the one named before it", () => {
  const heat = (slot, roundNumber) => ({ derived: { nextHeat: { slot, name: `R${roundNumber} H1`, fullName: `Round ${roundNumber}, Heat 1 of 6`, roundNumber, pilots: [] } } });
  assert.deepStrictEqual(detect(race(heat("q:3:5", 3)), race(heat("q:4:0", 4))).slice(0, 2), [
    { kind: "round-start", heatId: null, values: { round: 4 } },
    { kind: "up-next", heatId: null, values: { race: "Round 4, Heat 1 of 6", pilots: [] } },
  ]);
  assert.deepStrictEqual(kinds(detect(race(heat("q:4:0", 4)), race(heat("q:4:1", 4)))), ["up-next"], "the same round");
  assert.deepStrictEqual(kinds(detect(race(), race(heat("f:1:0", 1)))), ["up-next"], "a new session");
  assert.deepStrictEqual(kinds(detect(race(heat("q:4:5", 4)), race(heat("f:1:0", 1)))), ["up-next"], "an earlier round");
});

// A round's end on the recap: eight pilots, in board order, with what the round did to each.
const roundEnd = {
  round: 3,
  title: "Qualifying",
  rows: [
    [1, null],
    [2, 2],
    [3, -1],
    [4, 0],
    [5, 1],
    [6, 4],
    [7, 9],
    [8, 4],
    [9, -3],
  ].map(([place, placesGained]) => ({ pilotId: String(place), name: `P${place}`, position: place, placesGained, enteredBoard: placesGained === null })),
};

test("a round's end: the top five with how the round moved them, then the biggest climbers below", () => {
  const said = detect(race({ derived: { lastRace: recap(9) } }), race({ derived: { lastRace: recap(10, { roundEnd }) } })).slice(1);
  const standing = (place, gained, dropped) => ({ kind: "standing", values: { pilot: `P${place}`, place, gained, dropped } });
  const climber = (place, gained) => ({ kind: "climber", values: { pilot: `P${place}`, place, gained } });
  assert.deepStrictEqual(said, [
    {
      kind: "round-board",
      heatId: 10,
      values: { round: 3, board: "Qualifying", pilots: [standing(1, null, null), standing(2, 2, null), standing(3, null, 1), standing(4, null, null), standing(5, 1, null)] },
    },
    { kind: "round-climbers", heatId: 10, values: { round: 3, pilots: [climber(7, 9), climber(6, 4), climber(8, 4)] } },
  ]);
  const quiet = { ...roundEnd, rows: roundEnd.rows.map((row) => ({ ...row, placesGained: null })) };
  assert.deepStrictEqual(kinds(detect(race({ derived: { lastRace: recap(9) } }), race({ derived: { lastRace: recap(10, { roundEnd: quiet }) } }))), [
    "result",
    "round-board",
  ], "nobody climbed: a first round");
});

test("a final decided: the event's winner with second and third, or a lower final's winner", () => {
  const decided = (decidesResult) => ({
    title: decidesResult ? "A Final" : "B Final",
    decidesResult,
    result: decidesResult ? "Pro" : null,
    pilots: ["2", "1", "3"].map((pilotId) => ({ pilotId, name: PILOTS.find((p) => p.id === pilotId).name })),
  });
  const said = (finalDecided) => detect(race({ derived: { lastRace: recap(9) } }), race({ derived: { lastRace: recap(10, { finalDecided, roundEnd }) } })).slice(1);
  assert.deepStrictEqual(said(decided(true)), [
    { kind: "event-won", heatId: 10, values: { pilot: "Spark", second: "Hawk", third: "Ziggy", final: "A Final", result: "Pro" } },
  ], "and no board for the round it ended: who won says more");
  assert.deepStrictEqual(said(decided(false)), [{ kind: "final-won", heatId: 10, values: { pilot: "Spark", final: "B Final" } }]);
});

test("the post-race block comes in order: result, where pilots go, the round's end, run-down, the next round, up next", () => {
  const prev = race({ derived: { lastRace: recap(9), brackets: bracket(false), seeding: seeding(false), nextHeat: { slot: "w", roundNumber: 1 } } });
  const next = race({
    derived: {
      lastRace: recap(10, { roundEnd }),
      brackets: bracket(true),
      seeding: seeding(true),
      nextHeat: { slot: "x", name: "A2", fullName: "A Final, race 2", roundNumber: 2, pilots: [] },
    },
  });
  const said = kinds(detect(prev, next));
  const firsts = ["result", "bracket-through", "round-board", "round-climbers", "ranking-complete", "round-start", "up-next"].map((kind) => said.indexOf(kind));
  assert.deepStrictEqual(firsts, [...firsts].sort((a, b) => a - b), said.join(", "));
  assert.ok(firsts.every((i) => i >= 0), said.join(", "));
});

test("nothing is said across a change of event", () => {
  const prev = race({ raceFlags: { state: "idle" }, derived: { lastRace: recap(9) } });
  const next = race({ standings: { eventId: 2 }, derived: { lastRace: recap(10), seeding: seeding(true) } });
  assert.deepStrictEqual(detect(prev, next), []);
});

// Heads-up, 3 pilots with two going through: `lap` is what Spark and Ziggy have both completed.
const cutRace = (lap, totalLaps, zig = {}) =>
  race({
    derived: {
      raceLap: { totalLaps },
      battles: [{ position: 1, aheadPilotId: "1", behindPilotId: "2", gapMs: 3000, band: null }],
      positionByPilot: { 1: { completedLaps: lap + 1, trackPosition: 1 }, 2: { completedLaps: lap, trackPosition: 2 }, 3: { completedLaps: lap, trackPosition: 3, ...zig } },
      throughGap: { places: 2, byPilot: { 3: { toPilotId: "2", position: 3, gapMs: 600, band: "neck-and-neck", lapsDown: zig.lapsDown ?? 0 } } },
    },
  });

test("where a race has a cut, a lap's end is about the last place through, except the final lap's", () => {
  assert.deepStrictEqual(detect(cutRace(0, 4), cutRace(1, 4)), [
    { kind: "lap-end-through", heatId: 10, values: { lap: 1, holder: "Spark", place: 2, gap: { kind: "gap-neck-and-neck", values: { pilot: "Ziggy", time: 600 } } } },
  ]);
  assert.deepStrictEqual(kinds(detect(cutRace(1, 4), cutRace(1, 4))), [], "told once");
  assert.ok(!kinds(detect(cutRace(1, 3), cutRace(2, 3))).includes("lap-end-through"), "not at the final lap");
  const level = (lap) => ({ 1: { completedLaps: lap }, 2: { completedLaps: lap }, 3: { completedLaps: lap } });
  const before = race({ derived: { ...cutRace(1, 3).derived, positionByPilot: level(1) } });
  const final = race({ derived: { ...cutRace(2, 3).derived, positionByPilot: level(2) } });
  assert.deepStrictEqual(kinds(detect(before, final)), ["final-lap"], "the final lap still calls the lead");
  assert.strictEqual(detect(cutRace(0, 4), cutRace(1, 4, { lapsDown: 1 })).find((m) => m.kind === "lap-end-through").values.gap.kind, "gap-laps-down");
});

test("a chaser the timing has lost, or who has landed, gets no through line", () => {
  assert.ok(!kinds(detect(cutRace(0, 4), cutRace(1, 4, { stale: true }))).includes("lap-end-through"));
  assert.ok(!kinds(detect(cutRace(0, 4), cutRace(1, 4, { finished: true }))).includes("lap-end-through"));
});

test("a pass into the last place through has its own line; other passes don't", () => {
  const order = (spark, ziggy, places) =>
    race({
      derived: {
        positionByPilot: { 1: { trackPosition: 1, completedLaps: 2 }, 2: { trackPosition: spark, completedLaps: 2 }, 3: { trackPosition: ziggy, completedLaps: 2 } },
        throughGap: places ? { places, byPilot: {} } : null,
      },
    });
  const moved = detect(order(2, 3, 2), order(3, 2, 2));
  assert.deepStrictEqual(moved.find((m) => m.kind === "through-place").values, { pilot: "Ziggy", passed: ["Spark"], place: 2 });
  assert.ok(!kinds(moved).includes("pass"));
  assert.ok(kinds(detect(order(2, 3, null), order(3, 2, null))).includes("pass"), "no cut, an ordinary pass");
});

// A heat just finished with Hawk and Spark in it, and qualifying's A final cut as `behind` says.
const afterHeat = (behind, complete = false) =>
  race({
    derived: {
      lastRace: { heatId: 11, name: "R1 H1", fullName: "Round 1, Heat 1 of 6", rankingMode: "consecutive", pilots: [{ pilotId: 1, name: "Hawk" }, { pilotId: 2, name: "Spark" }] },
      seeding: [{ ranking: "q", title: "Qualifying", complete, races: [], out: [], cuts: [{ race: "final-A", title: "A Final", place: 6, pilotId: 9, behind }, { race: "final-B", title: "B Final", place: 12, pilotId: 8, behind: [] }] }],
    },
  });

test("after a heat, as it stands: the first pilot outside the A final, if they flew and are close", () => {
  const edge = (behind, complete) => detect(race(), afterHeat(behind, complete)).filter((m) => m.kind === "seat-edge");
  assert.deepStrictEqual(edge([{ pilotId: 2, place: 7, gapMs: 800 }, { pilotId: 1, place: 8, gapMs: 900 }]), [
    { kind: "seat-edge", heatId: 11, values: { pilot: "Spark", final: "A Final", time: 800, place: 6 } },
  ]);
  assert.deepStrictEqual(edge([{ pilotId: 2, place: 7, gapMs: 1200 }]), [], "not close enough");
  assert.deepStrictEqual(edge([{ pilotId: 3, place: 7, gapMs: 300 }]), [], "did not fly in this heat");
  assert.deepStrictEqual(edge([{ pilotId: 2, place: 7, gapMs: 300 }], true), [], "complete: the run-down says it");
  assert.deepStrictEqual(edge([]), [], "not ranked on time");
});
