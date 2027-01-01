const test = require("node:test");
const assert = require("node:assert");

const { boardFormat, oneGroupFormat, championship, DRAWN_ENTRANTS: ENTRANTS, DRAWN_HEATS: HAND, drawnRoundOne: roundOne, raceRun } = require("./formatFixture");
const { boardAmong, buildBoards, raceBoard, roundBoard } = require("../services/boards");

// The boards are built from a format and its races, with the race in progress joined to the
// group it counts towards. These tests hand buildBoards what the store would and read the rows.

const FORMATS = {
  qualifying: { rankingMode: "consecutive", scoringLaps: 3, raceDistance: null },
  "final-A": { rankingMode: "race_result", scoringLaps: 3, raceDistance: 3 },
  "final-B": { rankingMode: "race_result", scoringLaps: 3, raceDistance: 3 },
  "final-C": { rankingMode: "race_result", scoringLaps: 3, raceDistance: 3 },
  "final-D": { rankingMode: "race_result", scoringLaps: 3, raceDistance: 3 },
};
const graph = championship({ entrants: ENTRANTS, qualifyingSessionId: 1, finalsSessionId: 2, hand: HAND });
const STOPPED = { qualifying: { round: 1, mode: "round" } };


function inputs(runs, { stops = {}, liveSlot = null, liveGroupId = null, movementSlot = null, liveRaceSlotted = false } = {}) {
  return {
    ...boardFormat(graph, { runs, locks: {}, acks: {}, stops, pinned: null, unslotted: [], seed: 0 }),
    liveSlot,
    liveGroupId,
    movementSlot,
    liveRaceSlotted,
    formats: FORMATS,
  };
}

const NOBODY = { pilotBestConsecutive: {}, pilotBest: {}, totalsByPilot: {} };
const ids = (board) => board.rows.map((row) => row.pilotId);

test("the live board is the running group's ranking, with the race in progress joined to it", () => {
  // Pilot 23 is flying round 2 and has just set the best window of the event.
  const live = {
    pilotBestConsecutive: { 23: { bestConsecMs: 90000 } },
    pilotBest: { 23: { lapMs: 29000 } },
    totalsByPilot: { 23: { laps: 3 } },
  };
  const { liveBoard, boards } = buildBoards({
    inputs: inputs(roundOne(), { liveSlot: { id: "qualifying:2:4", group: "qualifying" }, liveGroupId: "qualifying" }),
    live,
  });
  assert.strictEqual(liveBoard.title, "Qualifying");
  assert.deepStrictEqual(liveBoard.sections, [{ label: "Qualifying", figure: "time", figureLabel: "3 LAP" }]);
  const top = liveBoard.rows[0];
  assert.deepStrictEqual([top.pilotId, top.position, top.inCurrentRace, top.placesGained, top.laps], ["23", 1, true, 22, 6]);
  assert.strictEqual(liveBoard.rows[1].placesGained, -1, "everyone it passed lost a place");
  assert.ok(liveBoard.paceClusters.length > 0);
  assert.strictEqual(ids(boards.qualifying)[0], "23", "the named board it feeds moves too");
  assert.deepStrictEqual(liveBoard.seededInto[0], { code: "A", pilotIds: ids(liveBoard).slice(0, 6) }, "and is heading for the A final");
  assert.deepStrictEqual(boards.qualifying.seededInto, liveBoard.seededInto);
});

// The race in progress joins qualifying on the boards, but must not complete it: the run-down
// of who is in which final would be said when the last heat went green.
test("seeding counts the races recorded, not the race in progress", () => {
  const runs = roundOne();
  delete runs["qualifying:1:4"];
  const live = { pilotBestConsecutive: { 20: { bestConsecMs: 99000 } }, pilotBest: {}, totalsByPilot: { 20: { laps: 3 } } };
  const flying = buildBoards({
    inputs: inputs(runs, { stops: STOPPED, liveSlot: { id: "qualifying:1:4", group: "qualifying" }, liveGroupId: "qualifying" }),
    live,
  });
  assert.strictEqual(flying.seeding[0].complete, false);
  const recorded = buildBoards({ inputs: inputs(roundOne(), { stops: STOPPED }), live: NOBODY });
  assert.strictEqual(recorded.seeding[0].complete, true);
});

test("a points final ranks on points, and its gaps are points to make up", () => {
  const runs = roundOne();
  runs["final-A:1:0"] = raceRun([1, 2, 3, 4, 5, 6], 10);
  runs["final-A:2:0"] = raceRun([2, 1, 3, 4, 5, 6], 11);
  runs["final-A:3:0"] = raceRun([2, 3, 1, 4, 5, 6], 12);
  const { liveBoard } = buildBoards({
    inputs: inputs(runs, { stops: STOPPED, liveGroupId: "final-A", movementSlot: "final-A:3:0", liveRaceSlotted: true }),
    live: NOBODY,
  });
  assert.deepStrictEqual(liveBoard.sections, [{ label: "A Final", figure: "points", figureLabel: "POINTS" }]);
  assert.deepStrictEqual(ids(liveBoard).slice(0, 3), ["2", "1", "3"]);
  assert.deepStrictEqual(
    liveBoard.rows.slice(0, 3).map((row) => [row.scoringDisplay, row.leaderGapDisplay, row.gapAheadDisplay, row.status]),
    [["27", "0", "0", null], ["22", "-5", "-5", null], ["17", "-10", "-5", null]]
  );
  assert.deepStrictEqual(liveBoard.paceClusters, [], "pace is a time");
  // Before the third run pilots 1 and 2 were level on 17 and pilot 1 led on the tie break.
  assert.deepStrictEqual(liveBoard.rows.slice(0, 2).map((row) => row.placesGained), [1, -1]);
});

test("a board of one side of a class filter is titled with the ranking and the classes, past a reroute", () => {
  const split = JSON.parse(JSON.stringify(graph));
  const from = (node, out) => ({ in: [{ node, out }] });
  const add = (id, type, ins, more) => (split.nodes[id] = { id, type, title: id, x: 0, y: 0, ins, ...more });
  add("filter", "classFilter", from("event-result", "out"), { classes: ["Pro"] });
  add("bend", "reroute", from("filter", "match"));
  add("pro", "board", from("bend", "out"), { name: "pro" });
  add("others", "board", from("filter", "rest"), { name: "others" });
  add("unwired", "board", {}, { name: "unwired", title: "Board" });
  const { boards } = buildBoards({ inputs: { ...inputs(roundOne()), graph: split }, live: NOBODY });
  assert.deepStrictEqual(["pro", "others", "unwired"].map((name) => boards[name].title), ["Event result, Pro", "Event result, Other classes", "Board"]);
});

test("the event result stacks its finals, each section with its own figure", () => {
  const runs = roundOne();
  runs["final-A:1:0"] = raceRun([1, 2, 3, 4, 5, 6], 10);
  runs["final-B:1:0"] = raceRun([7, 8, 9, 10, 11, 12], 11);
  const board = buildBoards({ inputs: inputs(runs, { stops: STOPPED }), live: NOBODY }).boards["event-result"];
  assert.strictEqual(board.title, "Event result");
  assert.deepStrictEqual(board.sections.map((s) => [s.label, s.figureLabel]), [["A Final", "POINTS"], ["B Final", "POINTS"]]);
  assert.deepStrictEqual(board.rows.slice(5, 8).map((row) => [row.pilotId, row.position, row.section]), [
    ["6", 6, "A Final"],
    ["7", 7, "B Final"],
    ["8", 8, "B Final"],
  ]);
  assert.strictEqual(board.rows[6].leaderGapDisplay, "0", "each final leads its own section");
});

test("a pilot level on points with the leader is 0 behind", () => {
  const runs = { ...roundOne(), "final-A:1:0": raceRun([1, 2, 3, 4, 5, 6], 10), "final-A:2:0": raceRun([2, 1, 3, 4, 5, 6], 11) };
  const { liveBoard } = buildBoards({ inputs: inputs(runs, { stops: STOPPED, liveGroupId: "final-A" }), live: NOBODY });
  assert.strictEqual(liveBoard.rows[0].points, liveBoard.rows[1].points);
  assert.deepStrictEqual([liveBoard.rows[1].leaderGapDisplay, liveBoard.rows[1].gapAheadDisplay], ["0", "0"]);
});

// A leaderboard is said to be "at the end of" this race, so it can't be one the board doesn't count.
test("each board is as at the last race that counts towards it, and a final's at none before its first", () => {
  const runs = roundOne();
  const before = buildBoards({ inputs: inputs(runs, { stops: STOPPED, liveGroupId: "final-B" }), live: NOBODY });
  assert.strictEqual(before.liveBoard.asAt, null);
  assert.deepStrictEqual(before.boards.qualifying.asAt, { nameInRound: "Heat 5", roundName: "Round 1" });

  runs["final-B:1:0"] = raceRun([7, 8, 9, 10, 11, 12], 10);
  const after = buildBoards({ inputs: inputs(runs, { stops: STOPPED, liveGroupId: "final-A" }), live: NOBODY });
  assert.strictEqual(after.liveBoard.asAt, null, "the B Final isn't the A Final's");
  assert.strictEqual(after.boards["event-result"].asAt.nameInRound, "B Final");
  assert.deepStrictEqual(after.boards.qualifying.asAt, before.boards.qualifying.asAt);
});

test("every board carries each pilot's event-wide top speed and pit stops, and whether anyone has one", () => {
  const runs = roundOne();
  const standings = { totalsByPilot: { 3: { topSpeedKph: 131.2, pitStopCount: 2, pitStopMs: 9500 } } };
  const board = buildBoards({ inputs: inputs(runs), standings, live: NOBODY }).boards.qualifying;
  const figures = (pilotId) => {
    const row = board.rows.find((r) => r.pilotId === pilotId);
    return [row.topSpeedKph, row.pitStopCount, row.pitStopMs];
  };
  assert.deepStrictEqual(figures("3"), [131.2, 2, 9500]);
  assert.deepStrictEqual(figures("4"), [null, 0, 0]);
  assert.deepStrictEqual([board.hasTopSpeed, board.hasPitStops], [true, true]);

  const without = buildBoards({ inputs: inputs(runs), standings: { totalsByPilot: {} }, live: NOBODY }).boards.qualifying;
  assert.deepStrictEqual([without.hasTopSpeed, without.hasPitStops], [false, false], "hidden until someone has a reading");
});

// The pilots behind the winner rank on summed positions, which a count of wins does not
// measure, so there is no gap to show.
test("a final run until someone has won twice shows each pilot's wins, and no gaps", () => {
  const rules = { title: "Final", rankingMode: "race_result", raceDistance: 3, repeats: "untilWon", combine: "wins", wins: 2 };
  const runs = { "group:1:0": raceRun([3, 1, 2, 4], 1), "group:2:0": raceRun([1, 3, 4, 2], 2), "group:3:0": raceRun([3, 2, 4, 1], 3) };
  const board = buildBoards({
    inputs: {
      ...boardFormat(oneGroupFormat(1, rules), { runs, locks: {}, acks: {}, stops: {}, pinned: null, unslotted: [], seed: 0 }),
      liveGroupId: "group",
      formats: { group: { rankingMode: "race_result", scoringLaps: 3, raceDistance: 3 } },
    },
    live: NOBODY,
  }).liveBoard;
  assert.deepStrictEqual(board.sections, [{ label: "Final", figure: "wins", figureLabel: "WINS" }]);
  assert.deepStrictEqual(
    board.rows.map((row) => [row.pilotId, row.scoringDisplay, row.leaderGapDisplay, row.gapAheadDisplay, row.deltaDisplay, row.status]),
    [
      ["3", "2", "-", "-", "-", null],
      ["1", "1", "-", "-", "-", null],
      ["2", "0", "-", "-", "-", null],
      ["4", "0", "-", "-", "-", null],
    ]
  );
  assert.deepStrictEqual(board.paceClusters, [], "pace is a time");
});

test("a race-result group waits for the flag instead of joining the race in progress", () => {
  const runs = roundOne();
  runs["final-B:1:0"] = raceRun([7, 8, 9, 10, 11, 12], 10);
  const live = { pilotBestConsecutive: {}, pilotBest: { 12: { lapMs: 30000 } }, totalsByPilot: { 12: { laps: 2 } } };
  const options = { stops: STOPPED, liveSlot: { id: "final-B:2:0", group: "final-B" }, liveGroupId: "final-B" };
  const flying = buildBoards({ inputs: inputs(runs, options), live }).liveBoard;
  const still = buildBoards({ inputs: inputs(runs, options), live: NOBODY }).liveBoard;
  assert.deepStrictEqual(flying.rows.map((row) => [row.pilotId, row.points, row.laps]), still.rows.map((row) => [row.pilotId, row.points, row.laps]));
});

test("a race already counted in its slot is not added again from the feed", () => {
  const runs = roundOne();
  const live = { pilotBestConsecutive: { 1: { bestConsecMs: 100100 } }, pilotBest: { 1: { lapMs: 33030 } }, totalsByPilot: { 1: { laps: 3 } } };
  const { liveBoard } = buildBoards({
    inputs: inputs(runs, { liveSlot: { id: "qualifying:2:0", group: "qualifying" }, liveGroupId: "qualifying", movementSlot: "qualifying:1:0", liveRaceSlotted: true }),
    live,
  });
  assert.strictEqual(liveBoard.rows.find((row) => row.pilotId === "1").laps, 3);
});

test("without a format there are no boards", () => {
  assert.deepStrictEqual(buildBoards({ standings: { rankingMode: "consecutive", scoringLaps: 2 } }), {
    liveBoard: null,
    boards: {},
    brackets: [],
    teamBoards: {},
    seeding: [],
    throughPlaces: null,
  });
});

// A zero would say "held station". With no race to measure on there is no movement at all.
test("with no movement heat nobody has moved", () => {
  const { liveBoard, boards } = buildBoards({ inputs: inputs(roundOne(), { liveGroupId: "qualifying" }), live: NOBODY });
  assert.strictEqual(liveBoard.rows.length, 23);
  assert.ok(liveBoard.rows.every((row) => row.placesGained === null && row.baselinePosition === null));
  assert.ok(boards.qualifying.rows.every((row) => row.placesGained === null));
});

test("a finished race's board is its group's, measured without it", () => {
  const runs = roundOne();
  runs["qualifying:2:4"] = { seq: 6, entries: [{ pilotId: 23, position: 1, laps: 3, bestConsecMs: 90000, bestLapMs: 29000, totalTimeMs: 90000 }] };
  const board = raceBoard(inputs(runs, { movementSlot: "qualifying:2:4", liveRaceSlotted: true }));
  assert.strictEqual(board.title, "Qualifying");
  assert.deepStrictEqual([board.rows[0].pilotId, board.rows[0].position, board.rows[0].placesGained], ["23", 1, 22]);
  assert.strictEqual(board.rows[1].placesGained, -1);
  assert.strictEqual(raceBoard(inputs(runs)), null, "a race in no slot counted towards nothing");
});

// A substitute, say: not an entrant, so the board had no place for them before the race.
test("a pilot who flies without a seat arrives on the board with the race", () => {
  const runs = roundOne();
  runs["qualifying:2:0"] = { seq: 6, entries: [{ pilotId: 99, position: 1, laps: 3, bestConsecMs: 95000, bestLapMs: 31000, totalTimeMs: 95000 }] };
  const board = raceBoard(inputs(runs, { movementSlot: "qualifying:2:0", liveRaceSlotted: true }));
  const sub = board.rows.find((row) => row.pilotId === "99");
  assert.deepStrictEqual([sub.position, sub.placesGained, sub.enteredBoard], [1, null, true]);
  assert.strictEqual(board.rows[1].placesGained, -1, "and costs the leader their place");
});

// Round 7, Heat 2/6 (2) of the Sept 2026 event, which is what sent us looking. A viewer reads
// a +2 beside a -1 and expects them to net out, but the pilots are nowhere near each other on
// the board. Here pilot 3 improves from 3rd to 1st, passing only the two above; pilot 22 had
// no window before and arrives 5th, displacing everyone below; pilot 20 flies the same heat,
// sets no better window, and loses one place to the arrival -- not two.
test("a heat's movements do not net out, because the board is the whole group", () => {
  const runs = roundOne();
  runs["qualifying:1:4"].entries.find((e) => e.pilotId === 22).bestConsecMs = null;
  runs["qualifying:2:0"] = {
    seq: 6,
    entries: [
      { pilotId: 3, position: 1, laps: 3, bestConsecMs: 99000, bestLapMs: 32000, totalTimeMs: 99000 },
      { pilotId: 22, position: 2, laps: 3, bestConsecMs: 100450, bestLapMs: 33400, totalTimeMs: 100450 },
      { pilotId: 20, position: 3, laps: 3, bestConsecMs: 103000, bestLapMs: 34000, totalTimeMs: 103000 },
    ],
  };
  const board = raceBoard(inputs(runs, { movementSlot: "qualifying:2:0", liveRaceSlotted: true }));
  const byId = Object.fromEntries(board.rows.map((row) => [row.pilotId, row]));
  assert.deepStrictEqual([byId[3].position, byId[3].placesGained], [1, 2], "3rd to 1st");
  assert.deepStrictEqual([byId[1].placesGained, byId[2].placesGained], [-1, -1], "the two it passed");
  assert.deepStrictEqual([byId[4].placesGained, byId[4].position], [0, 4], "above the arrival, untouched");
  assert.deepStrictEqual([byId[22].position, byId[22].placesGained, byId[22].enteredBoard], [5, null, true]);
  assert.strictEqual(byId[20].placesGained, -1, "displaced by the arrival, not by pilot 3");
  assert.strictEqual(byId[20].enteredBoard, false);
});

// Round two of qualifying, everyone a second slower but pilot 6 in heat 2 and pilot 23 in heat 5,
// who set the two best windows.
function roundTwo(runs, heats = 5) {
  Object.values(HAND)
    .slice(0, heats)
    .forEach((pilots, li) => {
      runs[`qualifying:2:${li}`] = {
        seq: 10 + li,
        entries: pilots.map((id, i) => {
          const ms = { 6: 95000, 23: 90000 }[id] ?? 101000 + id * 100;
          return { pilotId: id, position: i + 1, laps: 3, bestConsecMs: ms, bestLapMs: 33000, totalTimeMs: ms };
        }),
      };
    });
  return runs;
}

test("a round's last race brings its group's board, moved over the whole round", () => {
  const first = roundBoard(inputs(roundOne(), { movementSlot: "qualifying:1:4", liveRaceSlotted: true }));
  assert.deepStrictEqual([first.round, first.title, first.rows.length], [1, "Qualifying", 23]);
  assert.deepStrictEqual(first.rows[0], { pilotId: "1", position: 1, placesGained: null, enteredBoard: true });

  assert.strictEqual(roundBoard(inputs(roundTwo(roundOne(), 4), { movementSlot: "qualifying:2:3", liveRaceSlotted: true })), null, "a race still to run");
  const second = roundBoard(inputs(roundTwo(roundOne()), { movementSlot: "qualifying:2:4", liveRaceSlotted: true }));
  assert.strictEqual(second.round, 2);
  assert.deepStrictEqual(
    second.rows.slice(0, 3).map((row) => [row.pilotId, row.position, row.placesGained]),
    [
      ["23", 1, 22],
      ["6", 2, 4],
      ["1", 3, -2],
    ],
    "over the round: pilot 6, who led before heat 5, is up from 6th, not down from 1st"
  );
});

test("a group's first race alone is no board of its own to tell, after the race or at its round's end", () => {
  const runs = roundOne();
  runs["final-A:1:0"] = raceRun([1, 2, 3, 4, 5, 6], 10);
  const first = inputs(runs, { stops: STOPPED, movementSlot: "final-A:1:0", liveRaceSlotted: true });
  assert.deepStrictEqual([raceBoard(first), roundBoard(first)], [null, null]);
  runs["final-A:2:0"] = raceRun([2, 1, 3, 4, 5, 6], 11);
  const second = inputs(runs, { stops: STOPPED, movementSlot: "final-A:2:0", liveRaceSlotted: true });
  assert.strictEqual(raceBoard(second).rows.length, 6);
  assert.strictEqual(roundBoard(second).round, 2);
  assert.strictEqual(roundBoard(inputs(runs)), null, "a race in no slot");
});

test("seeding's cuts: how far each pilot below a final's seats is from the last of them, best final first", () => {
  const { seeding, boards } = buildBoards({ inputs: inputs(roundOne()), live: NOBODY });
  const [entry] = seeding;
  assert.strictEqual(entry.complete, false, "a projection until the ranking is complete");
  assert.deepStrictEqual(entry.cuts.map((cut) => [cut.title, cut.place]).slice(0, 2), [["A Final", 6], ["B Final", 12]]);
  const { rows } = boards.qualifying;
  const [first] = entry.cuts[0].behind;
  assert.strictEqual(String(first.pilotId), String(rows[6].pilotId), "the first outside is seventh");
  assert.strictEqual(first.place, 7);
  assert.strictEqual(first.gapMs, rows[6].scoringMs - rows[5].scoringMs);
  assert.strictEqual(String(entry.cuts[0].pilotId), String(rows[5].pilotId));
});

test("a race outside a bracket, and a final, have no places through", () => {
  const live = (id, group) => buildBoards({ inputs: inputs(roundOne(), { liveSlot: { id, group } }), live: NOBODY }).throughPlaces;
  assert.strictEqual(live("qualifying:2:4", "qualifying"), null);
  assert.strictEqual(live("final-A:1:0", "final-A"), null);
});

test("a category's leaderboard is ranked among its own pilots: places, gaps and movement", () => {
  // Pilot 23 comes from the back of the field to win, passing everyone.
  const live = { pilotBestConsecutive: { 23: { bestConsecMs: 90000 } }, pilotBest: { 23: { lapMs: 29000 } }, totalsByPilot: { 23: { laps: 3 } } };
  const { liveBoard } = buildBoards({
    inputs: inputs(roundOne(), { liveSlot: { id: "qualifying:2:4", group: "qualifying" }, liveGroupId: "qualifying" }),
    live,
  });
  const [, second, , fourth] = liveBoard.rows;
  const own = [second.pilotId, fourth.pilotId, "23"];
  const board = boardAmong(liveBoard, (id) => own.includes(id));
  assert.deepStrictEqual(ids(board), ["23", second.pilotId, fourth.pilotId]);
  assert.deepStrictEqual(board.rows.map((row) => row.position), [1, 2, 3]);
  assert.deepStrictEqual(board.rows.map((row) => row.placesGained), [2, -1, -1]);
  assert.strictEqual(board.rows[2].gapAheadMs, fourth.scoringMs - second.scoringMs, "the gap is to the category's pilot ahead");
  assert.deepStrictEqual(board.seededInto, [], "the finals are filled from everyone's ranking");

  const led = boardAmong(liveBoard, (id) => id !== "23");
  assert.deepStrictEqual([led.rows[0].leaderGapDisplay, led.rows[0].status], ["0.000", "record"], "whoever leads the category leads its board");
  assert.ok(led.paceClusters.every((cluster) => !cluster.pilotIds.includes("23")));
});

test("a category's result keeps the finals its pilots flew in, and leaves out the others", () => {
  const runs = { ...roundOne(), "final-A:1:0": raceRun([1, 2, 3, 4, 5, 6], 10), "final-B:1:0": raceRun([7, 8, 9, 10, 11, 12], 11) };
  const result = buildBoards({ inputs: inputs(runs, { stops: STOPPED }), live: NOBODY }).boards["event-result"];
  const among = (...own) => boardAmong(result, (id) => own.includes(id));
  assert.deepStrictEqual(among("3", "8").rows.map((row) => [row.pilotId, row.position, row.section]), [["3", 1, "A Final"], ["8", 2, "B Final"]]);
  assert.deepStrictEqual(among("8", "9").sections.map((section) => section.label), ["B Final"]);
  assert.deepStrictEqual(among().rows, []);
});
