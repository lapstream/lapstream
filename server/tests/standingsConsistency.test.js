const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");

// The consistency band chart the lineup boards draw: ten bands of a pilot's laps against
// their own best, 5% wide, worst first.
//
// What is worth guarding is not the arithmetic but the CONTRACT the overlay depends on,
// because the overlay lays the array out in order and reverses nothing:
//   - index 0 is the worst band and index 9 the tightest
//   - index 0 is open-ended, so a crash lap is counted rather than dropped
//   - bands 8 and 9 together are `lapConsistencyPct`, which is what lets the chart replace
//     the figure without the two disagreeing about the same pilot
// Get any of those backwards and the chart still renders, mirrored or short of laps, which
// is exactly the kind of fault a screenshot does not obviously show.

const { run, raceStore } = scratchStore("standings-consistency-");

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run(
  `INSERT INTO sessions (id, eventId, name, orderNumber, isActive)
   VALUES (1, @eventId, 'Qualifying', 1, 1)`,
  { eventId: event.id }
);

const PILOTS = { STEADY: 201, SCRAPPY: 202, ROOKIE: 203 };
Object.entries(PILOTS).forEach(([name, id]) =>
  run("INSERT INTO pilots (id, name, code) VALUES (@id, @name, @name)", { id, name })
);

let nextHeatId = 1;
function seedHeat(lapsByPilot) {
  const heatId = nextHeatId++;
  run(
    `INSERT INTO heats (id, eventId, sessionId, heatNumber, label)
     VALUES (@heatId, @eventId, 1, @heatId, @label)`,
    { heatId, eventId: event.id, label: `Heat ${heatId}` }
  );
  Object.entries(lapsByPilot).forEach(([name, laps]) => {
    laps.forEach((lapTime, idx) =>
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
  });
  return heatId;
}

function totalsFor(name) {
  return raceStore.getStandings(event.id, 1).totalsByPilot[String(PILOTS[name])];
}

test("bands run worst to best and the right-hand pair is the consistency figure", () => {
  // Best 20.000, so the bands are 1.000 wide. Laid out to land one lap in a known place:
  // 20.000 -> band 9 (0-5%), 20.900 -> band 9, 21.500 -> band 8 (5-10%),
  // 24.400 -> band 5 (20-25%), 40.000 -> band 0 (100% off, open-ended).
  seedHeat({ STEADY: [20.0, 20.9, 21.5, 24.4, 40.0] });

  const totals = totalsFor("STEADY");
  const counts = totals.lapConsistencyBands.map((band) => band.count);
  assert.deepStrictEqual(counts, [1, 0, 0, 0, 0, 1, 0, 0, 1, 2]);

  // Every lap lands somewhere: nothing is dropped off either end.
  assert.strictEqual(
    counts.reduce((sum, count) => sum + count, 0),
    5
  );

  // The two right-hand bands ARE the 10% figure, counted the same way.
  const onPace = counts[8] + counts[9];
  assert.strictEqual(Math.round(totals.lapConsistencyPct), Math.round((onPace / 5) * 100));

  // Heights are scaled against this pilot's own tallest band, not against the field.
  const ratios = totals.lapConsistencyBands.map((band) => band.ratio);
  assert.strictEqual(Math.max(...ratios), 1);
  assert.strictEqual(ratios[9], 1);
  assert.strictEqual(ratios[8], 0.5);
  assert.strictEqual(ratios[1], 0);
});

test("a lap far off the pace lands in the open band rather than off the chart", () => {
  // Three times their best. 5% bands would stop at 50% without the open end, and the lap
  // would vanish -- reporting a pilot as steadier than they flew.
  seedHeat({ SCRAPPY: [18.0, 18.5, 54.0, 90.0] });

  const counts = totalsFor("SCRAPPY").lapConsistencyBands.map((band) => band.count);
  assert.strictEqual(counts[0], 2);
  assert.strictEqual(
    counts.reduce((sum, count) => sum + count, 0),
    4
  );
});

test("under three laps there is no shape to draw", () => {
  // The same floor the figure uses: with two laps one of them IS the best, so the chart
  // can only ever show one bar at each end.
  seedHeat({ ROOKIE: [22.0, 26.0] });

  const totals = totalsFor("ROOKIE");
  assert.strictEqual(totals.lapConsistencyBands, null);
  assert.strictEqual(totals.lapConsistencyPct, null);
});
