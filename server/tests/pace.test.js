const test = require("node:test");
const assert = require("node:assert");
const {
  PACE_STALE_FACTOR,
  computePaceByPilot,
  computePositionByPilot,
  median,
} = require("../services/raceDeltas");
const { buildCrossings } = require("../services/lapModel");

// Sector board stub. The position record takes the lap/sector wrap from here rather
// than reimplementing it, so tests supply it directly.
function board(pilotId, lap, sector) {
  return { sectorCount: 3, byPilot: { [pilotId]: { currentLapIdx: lap, currentSectorIdx: sector } } };
}

// One heat of event history, as `standings.timedLapsByPilot` lists it: lap 1 first.
function heat(heatId, seconds, sessionId = 1) {
  return seconds.map((s, i) => ({ heatId, sessionId, lapNumber: i + 1, lapTimeMs: s * 1000 }));
}

// The race in progress, as Laps.
function race(seconds) {
  return seconds.map((s, i) => ({ idx: i + 1, lapTimeMs: s * 1000 }));
}

// One pilot's position after a single `lapTimeMs` lap, `elapsedMs` into a race that started at
// 1000ms, against a 20s estimate. `more` adds or overrides arguments.
function afterOneLap(lapTimeMs, elapsedMs, more = {}) {
  return computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([{ idx: 1, lapTimeMs, sectors: [] }]) },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 2, 1),
    raceStartMs: 1000,
    nowMs: 1000 + elapsedMs,
    ...more,
  }).a;
}

// The default lap 1 allowance, for a race with no session history to measure one from.
const ALLOWANCE = 1500;

test("median takes the middle value, averaging the two middles when even", () => {
  assert.strictEqual(median([3, 1, 2]), 2);
  assert.strictEqual(median([4, 1, 2, 3]), 2.5);
  assert.strictEqual(median([]), null);
  assert.strictEqual(median(null), null);
  assert.strictEqual(median([1, null, 3, undefined, NaN]), 2, "non-finite values are ignored");
});

test("the usual lap is a median of flying laps, so a crash lap barely moves it", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, [33, 30, 92, 31]) } });
  assert.strictEqual(pace.a.usualMs, 31000, "the 92s recovery lap is not the median");
  assert.strictEqual(pace.a.sampleCount, 3, "lap 1 is not a flying lap");
});

test("lap 1 is left out of the usual lap and given the allowance instead", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, [45, 30, 30, 30]) } });
  assert.strictEqual(pace.a.usualMs, 30000, "the 45s standing start is not in it");
  assert.strictEqual(pace.a.estimateMs, 30000 + ALLOWANCE, "lap 1 of the next race");
});

test("the estimate is centred, not padded", () => {
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: { a: heat(1, [32, 30, 30, 30]) },
    raceLapsByPilot: { a: race([31.5, 30]) },
  });
  assert.strictEqual(pace.a.estimateMs, 30000, "a pilot on their usual pace is predicted their usual lap");
});

test("recent heats count more, so a pilot who warms up is followed", () => {
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: { a: [...heat(1, [42, 40, 40, 40]), ...heat(2, [32, 30, 30, 30])] },
  });
  assert.strictEqual(pace.a.usualMs, 30000, "an equal-weight median of the six would be 35s");
});

test("a lap leans half on the pilot's last one", () => {
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: { a: heat(1, [32, 30, 30, 30]) },
    raceLapsByPilot: { a: race([31.5, 28]) },
  });
  assert.strictEqual(pace.a.estimateMs, (30000 + 28000) / 2);
});

test("the lap after lap 1 leans on lap 1 less the allowance", () => {
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: { a: heat(1, [32, 30, 30, 30]) },
    raceLapsByPilot: { a: race([33.5]) },
  });
  assert.strictEqual(pace.a.estimateMs, (30000 + 33500 - ALLOWANCE) / 2);
});

test("a last lap with a problem in it does not count toward the next", () => {
  const slow = 30 * PACE_STALE_FACTOR + 1;
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: { a: heat(1, [32, 30, 30, 30]) },
    raceLapsByPilot: { a: race([31.5, slow]) },
  });
  assert.strictEqual(pace.a.estimateMs, 30000, "the usual lap alone");
});

test("the lap 1 allowance is measured from this session's earlier races", () => {
  const eventLapsByPilot = {
    // Finals (session 2): lap 1 runs 3s over laps 2 and 3.
    b: [...heat(5, [33, 30, 30], 2), ...heat(6, [33, 30, 30], 2)],
    // Qualifying (session 1): 1s over, and 2s for a.
    c: [...heat(1, [31, 30, 30], 1), ...heat(2, [31, 30, 30], 1)],
    a: heat(1, [32, 30, 30, 30], 1),
  };
  const finals = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot, sessionId: 2 });
  const qualifying = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot, sessionId: 1 });
  const fresh = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot, sessionId: 3 });
  assert.strictEqual(finals.a.estimateMs - finals.a.usualMs, 3000);
  assert.strictEqual(qualifying.a.estimateMs - qualifying.a.usualMs, 1000, "the median of 1s, 1s and 2s");
  assert.strictEqual(fresh.a.estimateMs - fresh.a.usualMs, ALLOWANCE, "a session with no races yet");
});

test("the race in progress counts once, though its laps are also in the standings", () => {
  // Heat 9 is running: the standings hold its laps so far as well as the race does.
  const history = { a: [...heat(1, [42, 40, 40, 40]), ...heat(9, [32, 30, 30])] };
  const live = { a: race([32, 30, 30]) };
  const deduped = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: history, raceLapsByPilot: live, liveHeatId: 9 });
  const once = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { a: heat(1, [42, 40, 40, 40]) }, raceLapsByPilot: live });
  assert.deepStrictEqual(deduped.a, once.a);
});

test("cascade: a pilot's own laps win once they have three flying laps", () => {
  const pace = computePaceByPilot({
    pilotIds: ["a", "b"],
    eventLapsByPilot: { a: heat(1, [22, 20, 20, 20]), b: heat(2, [42, 40, 40, 40]) },
    directorEstimateMs: 30000,
  });
  assert.strictEqual(pace.a.source, "pilot");
  assert.strictEqual(pace.a.sampleCount, 3);
  assert.strictEqual(pace.a.usualMs, 20000, "not pulled toward the slower pilot");
});

test("cascade: one or two flying laps blend toward the field", () => {
  // A fluke lap must not set a marker's speed for a whole heat.
  const field = { other: heat(1, [32, 30, 30, 30]) };
  const one = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { ...field, a: heat(2, [22, 20]) } });
  const two = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: { ...field, a: heat(2, [22, 20, 20]) } });
  assert.strictEqual(one.a.source, "blended");
  assert.strictEqual(one.a.usualMs, 25000, "half their own, half the field's");
  assert.strictEqual(two.a.usualMs, 22500, "three-quarters their own");
});

test("cascade: no flying laps of their own falls through to the field", () => {
  const pace = computePaceByPilot({
    pilotIds: ["newcomer"],
    eventLapsByPilot: { a: heat(1, [32, 30, 30, 30]) },
    directorEstimateMs: 99000,
  });
  assert.strictEqual(pace.newcomer.source, "field");
  assert.strictEqual(pace.newcomer.usualMs, 30000);
});

test("cascade: before anyone has a flying lap, the lap 1s flown so far less the allowance", () => {
  // The first minute of an event: markers must move whether or not the director entered
  // an estimate.
  const pace = computePaceByPilot({
    pilotIds: ["a", "b"],
    raceLapsByPilot: { a: race([21.5]), b: [] },
    directorEstimateMs: 40000,
  });
  assert.strictEqual(pace.b.source, "first-laps");
  assert.strictEqual(pace.b.usualMs, 21500 - ALLOWANCE);
  assert.strictEqual(pace.b.estimateMs, 21500, "b is still on lap 1");
});

test("cascade: the director's estimate is used only when nobody has flown", () => {
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    eventLapsByPilot: {},
    directorEstimateMs: 30000,
  });
  assert.strictEqual(pace.a.source, "director");
  assert.strictEqual(pace.a.usualMs, 30000, "taken as entered");
  assert.strictEqual(pace.a.estimateMs, 30000 + ALLOWANCE);
});

test("with no data and no director's estimate the estimate is null rather than invented", () => {
  const pace = computePaceByPilot({ pilotIds: ["a"], eventLapsByPilot: {} });
  assert.strictEqual(pace.a.estimateMs, null);
  assert.strictEqual(pace.a.usualMs, null);
  assert.strictEqual(pace.a.source, null);
});

test("the first pilot of an event to fly keeps their own pace, not a null blend", () => {
  // There is no field to blend against yet; blending would throw the only real data away.
  const pace = computePaceByPilot({
    pilotIds: ["a"],
    raceLapsByPilot: { a: race([22, 20]) },
    directorEstimateMs: 40000,
  });
  assert.strictEqual(pace.a.source, "pilot");
  assert.strictEqual(pace.a.usualMs, 20000);
});

test("previousLapStartAtMs is when the last completed lap began, on the lap-start clock", () => {
  const at = (laps) =>
    computePositionByPilot({
      pilotIds: ["a"],
      crossingsByPilot: { a: buildCrossings(laps) },
      paceByPilot: { a: { estimateMs: 30000 } },
      raceStartMs: 1000,
      nowMs: 100000,
    }).a;
  assert.strictEqual(at([]).previousLapStartAtMs, null, "no lap completed yet");
  assert.strictEqual(at(race([20])).previousLapStartAtMs, 1000, "lap 1 began at the start");
  const two = at(race([20, 22]));
  assert.strictEqual(two.previousLapStartAtMs, 21000);
  assert.strictEqual(two.lapStartAtMs, 43000);
});

test("position takes its lap and sector from the sector board, not its own wrap rule", () => {
  const crossings = buildCrossings([{ idx: 1, lapTimeMs: 20000, sectors: [] }]);
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: crossings },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 2, 1),
    raceStartMs: 1000,
    nowMs: 1000 + 25000,
  });
  assert.strictEqual(pos.a.lap, 2);
  assert.strictEqual(pos.a.sector, 1);
  assert.strictEqual(pos.a.lastCrossingRaceMs, 20000);
  assert.strictEqual(pos.a.lastCrossingAtMs, 21000, "race-relative plus the anchor");
  assert.strictEqual(pos.a.sinceMs, 5000);
});

test("a pilot with no crossings yet reports none rather than a phantom position", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([]) },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 1, 1),
    raceStartMs: 1000,
    nowMs: 1000 + 5000,
  });
  assert.strictEqual(pos.a.crossings, 0);
  assert.strictEqual(pos.a.lastCrossingRaceMs, null);
  assert.strictEqual(pos.a.lastCrossingAtMs, null);
  assert.strictEqual(pos.a.sinceMs, 5000, "measured from the race start, so lap 1 animates");
});

test("without a race start anchor, timing fields are null instead of guessed", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([{ idx: 1, lapTimeMs: 20000, sectors: [] }]) },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 2, 1),
    raceStartMs: null,
    nowMs: 50000,
  });
  assert.strictEqual(pos.a.sinceMs, null);
  assert.strictEqual(pos.a.lastCrossingAtMs, null);
  assert.strictEqual(pos.a.stale, false, "unknown is not stale");
  assert.strictEqual(pos.a.lastCrossingRaceMs, 20000, "race-relative still works");
});

test("sinceMs clamps at zero rather than going negative", () => {
  // Happens when the feed's lap durations exceed elapsed race time -- a wrong anchor or
  // feed latency. Zero means "just arrived at this timing point", which keeps the marker
  // monotonic; a negative value would drive it backwards.
  const pos = afterOneLap(60000, 50000);
  assert.strictEqual(pos.sinceMs, 0);
  assert.strictEqual(pos.stale, false);
});

test("a pilot goes stale past the threshold and not before", () => {
  const crossings = buildCrossings([{ idx: 1, lapTimeMs: 20000, sectors: [] }]);
  const at = (sinceMs) =>
    computePositionByPilot({
      pilotIds: ["a"],
      crossingsByPilot: { a: crossings },
      paceByPilot: { a: { estimateMs: 20000 } },
      sectorBoard: board("a", 2, 1),
      raceStartMs: 0,
      nowMs: 20000 + sinceMs,
    }).a.stale;

  const threshold = 20000 * PACE_STALE_FACTOR;
  assert.strictEqual(at(threshold - 1), false);
  assert.strictEqual(at(threshold + 1), true, "past 1.5x the estimate the marker is ghosted");
});

// Commentary's "off the pace" in a heads-up race. Way off is the stale threshold itself, so
// the grade and the ghosted marker never disagree.
test("the live pace grade climbs as a lap drags on, and way off is stale", () => {
  const at = (sinceMs, more) => afterOneLap(20000, 20000 + sinceMs, more);
  const sinces = [20000, 23001, 26001, 30001];
  assert.deepStrictEqual(sinces.map((since) => at(since).paceGrade), [null, "off", "far", "way"]);
  sinces.forEach((since) => assert.strictEqual(at(since).stale, at(since).paceGrade === "way"));
  assert.strictEqual(at(30001, { lapProgressByPilot: { a: { finished: true } } }).paceGrade, null, "a finisher is done");
});

// Commentary's "off the pace" in qualifying, where a pilot who has landed must never be called.
test("the lap just completed is graded against the usual lap, and lap 1 never is", () => {
  const lastLapGrade = (seconds) =>
    computePaceByPilot({
      pilotIds: ["a"],
      eventLapsByPilot: { a: heat(1, [22, 20, 20, 20, 20]) },
      raceLapsByPilot: { a: race(seconds) },
      liveHeatId: 2,
    }).a.lastLapGrade;
  assert.strictEqual(lastLapGrade([]), null);
  assert.strictEqual(lastLapGrade([40]), null, "lap 1 includes the start");
  assert.deepStrictEqual([20, 23.5, 27, 31].map((s) => lastLapGrade([22, s])), [null, "off", "far", "way"]);
});

test("a pilot with no estimate never goes stale", () => {
  // Nothing to measure against, so asserting staleness would be a guess.
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([{ idx: 1, lapTimeMs: 20000, sectors: [] }]) },
    paceByPilot: {},
    sectorBoard: board("a", 2, 1),
    raceStartMs: 0,
    nowMs: 10 * 60 * 1000,
  });
  assert.strictEqual(pos.a.stale, false);
});

test("every requested pilot gets an entry, even with no data at all", () => {
  // The store merges, so a pilot missing from a snapshot map keeps a stale value.
  const pace = computePaceByPilot({ pilotIds: ["a", "b"], eventLapsByPilot: { a: [20000] } });
  const pos = computePositionByPilot({
    pilotIds: ["a", "b"],
    crossingsByPilot: {},
    paceByPilot: pace,
    sectorBoard: null,
    raceStartMs: null,
    nowMs: null,
  });
  assert.deepStrictEqual(Object.keys(pace).sort(), ["a", "b"]);
  assert.deepStrictEqual(Object.keys(pos).sort(), ["a", "b"]);
  assert.strictEqual(pos.b.lap, null);
});

// --- segmentStartAtMs and the finished exemption --------------------------------
//
// Both exist because of bugs found driving the mock through the real overlay maths:
// markers sat frozen on the start line for the whole of lap 1, and every finisher was
// ghosted a lap and a half after taking the flag.

test("segmentStartAtMs is the race start before a pilot's first crossing", () => {
  // An overlay animating from `lastCrossingAtMs` alone has nothing to work with on lap 1,
  // because the crossing has not happened yet. That froze every marker on the line.
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([]) },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 1, 1),
    raceStartMs: 1000,
    nowMs: 1000 + 5000,
  });
  assert.strictEqual(pos.a.lastCrossingAtMs, null, "there genuinely is no crossing yet");
  assert.strictEqual(pos.a.segmentStartAtMs, 1000, "but the segment began at the race start");
});

test("segmentStartAtMs follows the last crossing once there is one", () => {
  const pos = afterOneLap(20000, 25000);
  assert.strictEqual(pos.segmentStartAtMs, 21000);
  assert.strictEqual(pos.segmentStartAtMs, pos.lastCrossingAtMs);
});

test("segmentStartAtMs is null without an anchor, like the other absolute fields", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([{ idx: 1, lapTimeMs: 20000, sectors: [] }]) },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 2, 1),
    raceStartMs: null,
    nowMs: 50000,
  });
  assert.strictEqual(pos.a.segmentStartAtMs, null);
});

test("a finished pilot is never flagged stale", () => {
  // Finishing means no more crossings, so a purely elapsed-based rule ghosts every
  // finisher shortly after they take the flag. They are done, not missing.
  const args = {
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([{ idx: 1, lapTimeMs: 20000, sectors: [] }]) },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 2, 1),
    raceStartMs: 0,
    nowMs: 20000 + 10 * 60 * 1000, // ten minutes past their last crossing
  };

  const running = computePositionByPilot({ ...args, lapProgressByPilot: { a: { finished: false } } });
  assert.strictEqual(running.a.stale, true, "still racing and long overdue: stale");

  const done = computePositionByPilot({ ...args, lapProgressByPilot: { a: { finished: true } } });
  assert.strictEqual(done.a.stale, false, "finished: not stale, however long ago");
  assert.strictEqual(done.a.finished, true);
});

// --- the sector timer stall -----------------------------------------------------
//
// Observed on a real run: every marker paused roughly a third of the way through each
// lap on a 3-sector track. Marker position is `completedLaps` plus a fraction of a WHOLE
// lap, so the fraction's clock has to run from the start of the lap. Anchoring it to the
// last crossing resets it at each sector timer while the lap count stays put, collapsing
// the predicted position and stalling the marker until the curve climbs back.

// Three equal sectors summing to the lap time, as a real feed reports them.
function sectorLap(idx, lapTimeMs) {
  const each = lapTimeMs / 3;
  return {
    idx,
    lapTimeMs,
    sectors: [1, 2, 3].map((i) => ({ idx: i, lapIdx: idx, sectorTimeMs: each })),
  };
}

// A lap in progress: sectors banked but no lap time yet.
function partialLap(idx, sectorsDone, sectorMs) {
  return {
    idx,
    lapTimeMs: null,
    sectors: Array.from({ length: sectorsDone }, (_, i) => ({
      idx: i + 1, lapIdx: idx, sectorTimeMs: sectorMs,
    })),
  };
}

test("lapStartAtMs does NOT advance when a pilot crosses a mid-lap sector timer", () => {
  const at = (sectorsDone) =>
    computePositionByPilot({
      pilotIds: ["a"],
      crossingsByPilot: { a: buildCrossings([partialLap(1, sectorsDone, 10000)]) },
      paceByPilot: { a: { estimateMs: 30000 } },
      sectorBoard: board("a", 1, sectorsDone + 1),
      raceStartMs: 1000,
      nowMs: 1000 + sectorsDone * 10000,
    }).a;

  assert.strictEqual(at(0).lapStartAtMs, 1000, "lap 1 starts at the race start");
  assert.strictEqual(at(1).lapStartAtMs, 1000, "sector 1 crossed: still the same lap");
  assert.strictEqual(at(2).lapStartAtMs, 1000, "sector 2 crossed: still the same lap");

  // The segment anchor DOES move at every sector timer. That difference is the whole point of
  // publishing both, and animating from the wrong one is what caused the stall.
  assert.strictEqual(at(1).segmentStartAtMs, 11000);
  assert.strictEqual(at(2).segmentStartAtMs, 21000);
});

test("lapStartAtMs advances by exactly one lap at the lap line", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([sectorLap(1, 30000), partialLap(2, 1, 10000)]) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 2, 2),
    raceStartMs: 1000,
    nowMs: 1000 + 40000,
  });
  assert.strictEqual(pos.a.lapStartAtMs, 31000, "lap 2 began when lap 1 finished");
  assert.strictEqual(pos.a.completedLaps, 1);
});

test("completedLaps and lapStartRaceMs come from the same pass and cannot disagree", () => {
  // Sourcing the count from the feed's totals and the anchor from the lap records lets
  // them update on different ticks, which collapses the position for a frame.
  const laps = [sectorLap(1, 30000), sectorLap(2, 28000), partialLap(3, 2, 9000)];
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings(laps) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 3, 3),
    raceStartMs: 0,
    nowMs: 76000,
  });
  assert.strictEqual(pos.a.completedLaps, 2);
  assert.strictEqual(pos.a.lapStartRaceMs, 58000, "30000 + 28000, the two completed laps");
});

test("elapsed-in-lap rises monotonically across sector timers", () => {
  // The property the overlay actually depends on. Walk a 3-sector lap sector by sector and
  // check the elapsed clock never restarts.
  let previous = -1;
  for (let sectorsDone = 0; sectorsDone <= 2; sectorsDone += 1) {
    const nowMs = 1000 + sectorsDone * 10000 + 500;
    const pos = computePositionByPilot({
      pilotIds: ["a"],
      crossingsByPilot: { a: buildCrossings([partialLap(1, sectorsDone, 10000)]) },
      paceByPilot: { a: { estimateMs: 30000 } },
      sectorBoard: board("a", 1, sectorsDone + 1),
      raceStartMs: 1000,
      nowMs,
    });
    const elapsedInLap = nowMs - pos.a.lapStartAtMs;
    assert.ok(
      elapsedInLap > previous,
      `elapsed-in-lap went backwards at sector ${sectorsDone}: ${elapsedInLap} <= ${previous}`
    );
    previous = elapsedInLap;
  }
});

// --- awaitingStart, and the lap-1 anchor -----------------------------------------
//
// There is no holeshot / reaction-time figure in either format. In qualifying (lap_only) the feed reports
// each pilot's first scored crossing per pilot -- when they chose to start a timed run,
// 68-216s into the window across the 2026-08-30 captures -- and lap 1 is timed from
// there. In heads_up the grid launches on a common tone and lap 1 runs from `raceStartMs`.

test("lap_only: a pilot with a first crossing is racing, one without is awaitingStart", () => {
  const pos = computePositionByPilot({
    pilotIds: ["away", "grid"],
    crossingsByPilot: { away: buildCrossings([]), grid: buildCrossings([]) },
    paceByPilot: { away: { estimateMs: 30000 }, grid: { estimateMs: 30000 } },
    sectorBoard: board("away", 1, 1),
    raceStartMs: 1000,
    startType: "lap_only",
    firstCrossingAtByPilot: { away: 1000 + 45000 },
    firstCrossingSupported: true,
    nowMs: 1000 + 50000,
  });
  assert.strictEqual(pos.away.awaitingStart, false, "started a timed run");
  assert.strictEqual(pos.away.startedAtMs, 1000 + 45000);
  assert.strictEqual(pos.grid.awaitingStart, true, "never began a run");
  assert.strictEqual(pos.grid.startedAtMs, null);
  assert.ok(!("holeshotMs" in pos.away), "no reaction-time figure is published");
});

test("lap_only: lap 1 is anchored to the pilot's own first crossing", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([]) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 1, 1),
    raceStartMs: 1000,
    startType: "lap_only",
    firstCrossingAtByPilot: { a: 1000 + 90000 },
    firstCrossingSupported: true,
    nowMs: 1000 + 95000,
  });
  assert.strictEqual(pos.a.lapStartAtMs, 1000 + 90000, "lap 1 began at the first crossing");
});

test("lap_only: later laps run from the first crossing plus completed lap time", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([{ idx: 1, lapTimeMs: 30000, sectors: [] }]) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 2, 1),
    raceStartMs: 1000,
    startType: "lap_only",
    firstCrossingAtByPilot: { a: 1000 + 60000 },
    firstCrossingSupported: true,
    nowMs: 1000 + 100000,
  });
  assert.strictEqual(pos.a.lapStartAtMs, 1000 + 60000 + 30000, "lap 2 began one lap later");
});

test("lap_only: a feed that reports no first crossings gates nobody", () => {
  // The December 2025 relay captures never populate the driver-level start time. Gating
  // on a field the feed does not send would ghost the entire grid for the whole race.
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([]) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 1, 1),
    raceStartMs: 1000,
    startType: "lap_only",
    firstCrossingAtByPilot: {},
    firstCrossingSupported: false,
    nowMs: 1000 + 5000,
  });
  assert.strictEqual(pos.a.awaitingStart, false, "unsupported feed must not gate");
  assert.strictEqual(pos.a.lapStartAtMs, 1000, "and falls back to the race start");
});

test("a pilot with laps is never awaitingStart", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([{ idx: 1, lapTimeMs: 30000, sectors: [] }]) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 2, 1),
    raceStartMs: 1000,
    startType: "lap_only",
    firstCrossingAtByPilot: {},
    firstCrossingSupported: true,
    nowMs: 1000 + 35000,
  });
  assert.strictEqual(pos.a.awaitingStart, false);
});

test("an awaitingStart pilot is exempt from stale", () => {
  // Both render as the same ghosted grey, but they are different claims: stale means "we
  // have lost this pilot", and anything reading the feed for that must not be told it
  // about a pilot who simply has not gone yet.
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([]) },
    paceByPilot: { a: { estimateMs: 20000 } },
    sectorBoard: board("a", 1, 1),
    raceStartMs: 1000,
    startType: "lap_only",
    firstCrossingAtByPilot: {},
    firstCrossingSupported: true,
    // Well past the stale threshold: without the exemption this would be flagged.
    nowMs: 1000 + 20000 * PACE_STALE_FACTOR + 5000,
  });
  assert.strictEqual(pos.a.awaitingStart, true);
  assert.strictEqual(pos.a.stale, false, "not missing, just not away yet");
});

test("heads_up: lap 1 runs from the common tone, not a per-pilot start", () => {
  const pos = computePositionByPilot({
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([]) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 1, 1),
    raceStartMs: 1000,
    startType: "heads_up",
    // Ignored for heads_up even if somehow present.
    firstCrossingAtByPilot: { a: 1000 + 5000 },
    firstCrossingSupported: true,
    nowMs: 1000 + 10000,
  });
  assert.strictEqual(pos.a.startedAtMs, null, "no per-pilot start in heads_up");
  assert.strictEqual(pos.a.lapStartAtMs, 1000, "lap 1 anchored to the tone");
});

test("heads_up: awaitingStart holds only through the grid grace, then releases", () => {
  const base = {
    pilotIds: ["a"],
    crossingsByPilot: { a: buildCrossings([]) },
    paceByPilot: { a: { estimateMs: 30000 } },
    sectorBoard: board("a", 1, 1),
    raceStartMs: 1000,
    startType: "heads_up",
    firstCrossingAtByPilot: {},
    firstCrossingSupported: false,
  };
  const atTone = computePositionByPilot({ ...base, nowMs: 1000 + 500 });
  assert.strictEqual(atTone.a.awaitingStart, true, "still on the grid right after the tone");
  const away = computePositionByPilot({ ...base, nowMs: 1000 + 8000 });
  assert.strictEqual(away.a.awaitingStart, false, "past the grace, assumed away");
});

// --- Track position -----------------------------------------------------------------
//
// The order on the circuit AS TIMED, which the pilot grid's badge and the pace cards state
// as fact. It answers "how far round is this pilot by the timing", NOT "who is winning": in
// a lap-only heat pilots launch when they choose. It never reads the pace estimate --
// that is the track graphics' interpretation between timing points.

const lapsOf = (...lapTimes) =>
  buildCrossings(lapTimes.map((lapTimeMs, i) => ({ idx: i + 1, lapTimeMs, sectors: [] })));

// A heads-up field on the common clock, which is all most of these tests need.
function headsUpPositions({ crossingsByPilot, lapProgressByPilot = {}, paceByPilot = {}, nowMs }) {
  return computePositionByPilot({
    pilotIds: Object.keys(crossingsByPilot),
    crossingsByPilot,
    paceByPilot,
    sectorBoard: null,
    lapProgressByPilot,
    raceStartMs: 0,
    startType: "heads_up",
    nowMs,
  });
}

test("track position ranks by laps, then by who reached the line first", () => {
  const pos = headsUpPositions({
    crossingsByPilot: {
      "one-lap-late": lapsOf(21000),
      "two-laps": lapsOf(20000, 20000),
      "one-lap-early": lapsOf(20500),
    },
    nowMs: 50000,
  });
  assert.strictEqual(pos["two-laps"].trackPosition, 1, "a whole lap up leads outright");
  assert.strictEqual(pos["one-lap-early"].trackPosition, 2, "same lap, at the line sooner");
  assert.strictEqual(pos["one-lap-late"].trackPosition, 3);
});

test("a split into the lap being flown counts, so a pass shows at the split", () => {
  const pos = headsUpPositions({
    crossingsByPilot: {
      // First to the line, but has not reached split 1 of lap 2.
      leader: buildCrossings([
        { idx: 1, lapTimeMs: 20000, sectors: [{ idx: 1, sectorTimeMs: 6000 }, { idx: 2, sectorTimeMs: 14000 }] },
        { idx: 2, lapTimeMs: null, sectors: [] },
      ]),
      // Half a second behind at the line, through split 1 at 25500.
      chaser: buildCrossings([
        { idx: 1, lapTimeMs: 20500, sectors: [{ idx: 1, sectorTimeMs: 6500 }, { idx: 2, sectorTimeMs: 14000 }] },
        { idx: 2, lapTimeMs: null, sectors: [{ idx: 1, sectorTimeMs: 5000 }] },
      ]),
    },
    nowMs: 26000,
  });
  assert.strictEqual(pos.chaser.trackPosition, 1);
  assert.strictEqual(pos.leader.trackPosition, 2);
});

test("the pace estimate never moves a position between timing points", () => {
  // Ten minutes since either crossed anything, and the pilot behind has the much faster
  // estimate. An estimated position would have them over the next line long ago.
  const pos = headsUpPositions({
    crossingsByPilot: { ahead: lapsOf(20000, 20000), behind: lapsOf(20000, 21000) },
    paceByPilot: { ahead: { estimateMs: 40000 }, behind: { estimateMs: 15000 } },
    nowMs: 41000 + 10 * 60 * 1000,
  });
  assert.strictEqual(pos.ahead.trackPosition, 1);
  assert.strictEqual(pos.behind.trackPosition, 2);
});

test("finishers keep the order they took the flag, however long after", () => {
  // There is no next lap after the flag, so nothing about a finisher moves. `b` is a
  // second behind at the line, with the faster pace estimate and the id that sorts
  // first; none of that may put them ahead.
  const pos = headsUpPositions({
    crossingsByPilot: { b: lapsOf(30000, 30000, 31000), a: lapsOf(30000, 30000, 30000) },
    lapProgressByPilot: {
      a: { totalLaps: 3, finished: true },
      b: { totalLaps: 3, finished: true },
    },
    paceByPilot: { a: { estimateMs: 31500 }, b: { estimateMs: 29400 } },
    nowMs: 10 * 60 * 1000,
  });
  assert.strictEqual(pos.a.trackPosition, 1);
  assert.strictEqual(pos.b.trackPosition, 2);
});

test("a crossing timed after the race distance does not move a finisher", () => {
  // `second` passes over the line on the way in to land, and the feed times it.
  const pos = headsUpPositions({
    crossingsByPilot: {
      winner: lapsOf(30000, 30000, 30000),
      second: lapsOf(30000, 30000, 31000, 15000),
    },
    lapProgressByPilot: {
      winner: { totalLaps: 3, finished: true },
      second: { totalLaps: 3, finished: true },
    },
    nowMs: 120000,
  });
  assert.strictEqual(pos.winner.trackPosition, 1);
  assert.strictEqual(pos.second.trackPosition, 2);
});

test("a missed split does not cost a pilot a lap", () => {
  const pos = headsUpPositions({
    crossingsByPilot: {
      // Lap 1's second split never registered, so its lap line is missing from `times`.
      missed: buildCrossings([
        { idx: 1, lapTimeMs: 20000, sectors: [{ idx: 1, sectorTimeMs: 10000 }] },
        { idx: 2, lapTimeMs: 20000, sectors: [{ idx: 1, sectorTimeMs: 10000 }, { idx: 2, sectorTimeMs: 10000 }] },
      ]),
      clean: buildCrossings([
        { idx: 1, lapTimeMs: 20500, sectors: [{ idx: 1, sectorTimeMs: 10000 }, { idx: 2, sectorTimeMs: 10500 }] },
        { idx: 2, lapTimeMs: 20500, sectors: [{ idx: 1, sectorTimeMs: 10000 }, { idx: 2, sectorTimeMs: 10500 }] },
      ]),
    },
    nowMs: 45000,
  });
  assert.strictEqual(pos.missed.trackPosition, 1, "two laps by 40000, ahead of two by 41000");
  assert.strictEqual(pos.clean.trackPosition, 2);
});

test("pilots level on every count share the place, whatever their ids", () => {
  const pos = headsUpPositions({
    crossingsByPilot: { z: lapsOf(20000), a: lapsOf(20000), m: lapsOf(21000) },
    nowMs: 25000,
  });
  assert.strictEqual(pos.a.trackPosition, 1);
  assert.strictEqual(pos.z.trackPosition, 1, "a dead heat at the line is a shared place");
  assert.strictEqual(pos.m.trackPosition, 3);
});

test("a pilot through no timing point yet has no position", () => {
  const pos = computePositionByPilot({
    pilotIds: ["waiting", "away"],
    crossingsByPilot: { waiting: buildCrossings([]), away: lapsOf(20000) },
    paceByPilot: { waiting: { estimateMs: 20000 }, away: { estimateMs: 20000 } },
    sectorBoard: board("away", 2, 1),
    lapProgressByPilot: {},
    raceStartMs: 0,
    firstCrossingAtByPilot: { away: 0 },
    firstCrossingSupported: true,
    nowMs: 25000,
  });
  assert.strictEqual(pos.waiting.trackPosition, null);
  assert.strictEqual(pos.away.trackPosition, 1);
});

test("lap_only: pilots on the same lap are compared in real time, not on their own stopwatches", () => {
  const pos = computePositionByPilot({
    pilotIds: ["early", "late"],
    crossingsByPilot: { early: lapsOf(25000), late: lapsOf(20000) },
    paceByPilot: {},
    sectorBoard: null,
    lapProgressByPilot: {},
    raceStartMs: 0,
    startType: "lap_only",
    firstCrossingAtByPilot: { early: 10000, late: 30000 },
    firstCrossingSupported: true,
    nowMs: 60000,
  });
  assert.strictEqual(pos.early.trackPosition, 1, "at the line at 35000");
  assert.strictEqual(pos.late.trackPosition, 2, "at the line at 50000, for all the quicker lap");
});

test("the race position is the track position, or in a judged race the judged one, from the first timing point", () => {
  const race = (placeByPilot) =>
    computePositionByPilot({
      pilotIds: ["ahead", "behind", "waiting"],
      crossingsByPilot: { ahead: lapsOf(20000, 20000), behind: lapsOf(21000), waiting: buildCrossings([]) },
      lapProgressByPilot: {},
      raceStartMs: 0,
      startType: "heads_up",
      nowMs: 45000,
      placeByPilot,
    });
  const plain = race(null);
  assert.deepStrictEqual(
    ["ahead", "behind", "waiting"].map((id) => [plain[id].trackPosition, plain[id].racePosition]),
    [[1, 1], [2, 2], [null, null]]
  );
  // `ahead` given two laps off: second in the race, still first on the circuit.
  const judged = race({ ahead: 2, behind: 1, waiting: 3 });
  assert.deepStrictEqual(
    ["ahead", "behind", "waiting"].map((id) => [judged[id].trackPosition, judged[id].racePosition]),
    [[1, 2], [2, 1], [null, null]],
    "blank before the first timing point, judged or not"
  );
});
