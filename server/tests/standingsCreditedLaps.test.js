const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");

// The race director can CREDIT a pilot a lap the timing system missed. A feed carries that
// award in its scored lap count alone -- no lap is ever added to the list, and no time for it exists anywhere, not even on the official results page.
// Counting rows in `laps` therefore undercounts exactly the pilots who were corrected,
// and ranking is laps-then-time.
//
// Both cases below are real, from poll-2026-08-30T12-47-53.ndjson, and every expected
// figure is the officially published result rather than something this codebase derived.
//
//   Bracket (Losers) 2-2 -- Sam "Zap" Riley, credited 3, two laps timed
//   Bracket (Losers) 1-2 -- the same pilot, credited 3, NOTHING timed
//
// The second is the harder one: with no lap rows at all he did not appear in the
// standings even as a name, and he won that heat.

const { run, raceStore } = scratchStore("standings-credited-");
const { oneGroupFormat } = require("./formatFixture");

const PILOTS = { SPIRALS: 101, BIGSPLASH: 102, ZAP: 103, MOXIE: 104, JX: 105, DRQ: 106 };

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run(
  `INSERT INTO sessions (id, eventId, name, orderNumber, isActive)
   VALUES (1, @eventId, 'Mains', 1, 1)`,
  { eventId: event.id }
);
Object.entries(PILOTS).forEach(([name, id]) =>
  run("INSERT INTO pilots (id, name, code) VALUES (@id, @name, @name)", { id, name })
);
raceStore.saveFormatVersion(event.id, oneGroupFormat(1, { rankingMode: "race_result", raceDistance: 3 }));

// Seeds one heat and counts it in the format's race. `timed` is the lap times the feed
// actually published; `credited` is the official scored count, which may exceed them.
function seedHeat({ heatId, label, drivers }) {
  run(
    `INSERT INTO heats (id, eventId, sessionId, heatNumber, label)
     VALUES (@heatId, @eventId, 1, @heatId, @label)`,
    { heatId, eventId: event.id, label }
  );
  Object.entries(drivers).forEach(([name, { timed, credited, totalTime }]) => {
    timed.forEach((lapTime, idx) =>
      run(
        `INSERT INTO laps (pilotId, heatId, lapTime, lapNumber)
         VALUES (@pilotId, @heatId, @lapTime, @lapNumber)`,
        {
          pilotId: PILOTS[name],
          heatId,
          lapTime,
          lapNumber: idx + 1,
        }
      )
    );
    run(
      `INSERT INTO results (pilotId, heatId, totalTime, bestLap, scoredLaps)
       VALUES (@pilotId, @heatId, @totalTime, @bestLap, @scoredLaps)`,
      {
        pilotId: PILOTS[name],
        heatId,
        totalTime: totalTime ?? timed.reduce((sum, t) => sum + t, 0),
        bestLap: timed.length ? Math.min(...timed) : null,
        scoredLaps: credited,
      }
    );
  });
  raceStore.fillSlot(event.id, "group:1:0", heatId);
}

// The heat's pilots in finishing order, each with their figures from the event standings.
// Only one heat is seeded at a time, so the event's figures are that heat's.
function orderedBoard(heatId) {
  const totals = raceStore.getStandings(event.id, 1).totalsByPilot;
  const seconds = (ms) => (ms === null ? null : Number((ms / 1000).toFixed(3)));
  return raceStore.getHeatResults(heatId).results.map((result) => {
    const figures = totals[result.pilotId];
    return {
      name: result.name,
      laps: figures.laps,
      lapsTimed: figures.lapsTimed,
      totalTime: seconds(result.totalTimeMs),
      avgLap: seconds(figures.avgLapMs),
      bestConsec: seconds(figures.bestConsecMs),
    };
  });
}

test("a credited lap counts for position without diluting the pace figures", () => {
  seedHeat({
    heatId: 10,
    label: "Bracket (Losers) 2-2",
    drivers: {
      SPIRALS: { timed: [28.969, 25.275, 25.726], credited: 3 },
      BIGSPLASH: { timed: [30.09, 26.026, 25.736], credited: 3 },
      // Lap 1 of 60.410 is two laps merged by a missed detection at the line; the RD credited the lap back.
      ZAP: { timed: [60.41, 25.576], credited: 3 },
      MOXIE: { timed: [27.197, 66.236, 31.442], credited: 3 },
    },
  });

  assert.deepStrictEqual(orderedBoard(10), [
    // Official: P1 3/1:19.970, P2 3/1:21.852, P3 3/1:25.986, P4 3/2:04.875
    { name: "SPIRALS", laps: 3, lapsTimed: 3, totalTime: 79.97, avgLap: 26.657, bestConsec: 79.97 },
    { name: "BIGSPLASH", laps: 3, lapsTimed: 3, totalTime: 81.852, avgLap: 27.284, bestConsec: 81.852 },
    // Third, not fourth: counting his two lap rows put him below a pilot 39s slower.
    // The published average is 42.993 -- 85.986 over TWO timed laps, not three credited
    // ones -- and his "Top 3 Consecutive" cell is blank, because two laps make no window.
    { name: "ZAP", laps: 3, lapsTimed: 2, totalTime: 85.986, avgLap: 42.993, bestConsec: null },
    { name: "MOXIE", laps: 3, lapsTimed: 3, totalTime: 124.875, avgLap: 41.625, bestConsec: 124.875 },
  ]);
});

test("a pilot credited a result with no laps at all is ranked, not dropped", () => {
  run("DELETE FROM laps");
  run("DELETE FROM results");
  run("DELETE FROM heats");

  seedHeat({
    heatId: 11,
    label: "Bracket (Losers) 1-2",
    drivers: {
      // Won it on a hand-entered 3/1:22.000 with `LapsData` completely empty.
      ZAP: { timed: [], credited: 3, totalTime: 82.0 },
      SPIRALS: { timed: [32.184, 29.079, 31.011], credited: 3 },
      JX: { timed: [42.014, 31.602], credited: 2 },
      DRQ: { timed: [32.725], credited: 1 },
    },
  });

  const board = orderedBoard(11);
  // Official: P1 ZAP 3/1:22.000, P2 SPIRALS 3/1:32.275, P3 JX 2/1:13.617, P4 DRQ 1/32.725
  assert.deepStrictEqual(
    board.map((row) => [row.name, row.laps, row.totalTime]),
    [
      ["ZAP", 3, 82.0],
      ["SPIRALS", 3, 92.274],
      ["JX", 2, 73.616],
      ["DRQ", 1, 32.725],
    ]
  );
  // No timed lap means no pace figure to report -- but it must not mean no placing.
  assert.strictEqual(board[0].lapsTimed, 0);
  assert.strictEqual(board[0].avgLap, null);
});

test("a scored count is never allowed to drop laps we hold times for", () => {
  run("DELETE FROM laps");
  run("DELETE FROM results");
  run("DELETE FROM heats");

  // A void arrives as `Laps` dropping while the lap stays in `LapsData` (observed at
  // frame 65 of the same capture). Step 1 cannot tell WHICH lap went -- position does not
  // identify it -- so it must not act on the count, or it would silently discard a real
  // lap and a real time. Saying which lap went is a typed-in or imported result's job.
  seedHeat({
    heatId: 12,
    label: "Bracket (Losers) 1-1",
    drivers: { ZAP: { timed: [12.092, 22.502], credited: 1 } },
  });

  const [row] = orderedBoard(12);
  assert.strictEqual(row.laps, 2, "credited count below the rows we hold must not win");
  assert.strictEqual(row.lapsTimed, 2);
});

test("no scored count at all falls back to counting lap rows", () => {
  run("DELETE FROM laps");
  run("DELETE FROM results");
  run("DELETE FROM heats");

  // Heats persisted before migration 21, and any source that does not publish a count.
  seedHeat({
    heatId: 13,
    label: "Legacy heat",
    drivers: { SPIRALS: { timed: [28.969, 25.275, 25.726], credited: null } },
  });

  const [row] = orderedBoard(13);
  assert.strictEqual(row.laps, 3);
  assert.strictEqual(row.lapsTimed, 3);
  assert.strictEqual(row.totalTime, 79.97);
});

// Windows will not unlink a SQLite file whose handle is still open, so close before
// removing -- and never fail the run over a temp directory that could not be swept.
