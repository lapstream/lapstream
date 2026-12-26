const test = require("node:test");
const assert = require("node:assert");
const createMockAdapter = require("../services/adapters/mockAdapter");
const { createRaceStoreStub } = require("./mockRaceStore");
const { boardFormat, oneGroupFormat } = require("./formatFixture");
const { createStore, defaultState } = require("../services/normalizedStore");

// What the stand-in store answers from (mockRaceStore.js), so none of this touches a DB.
// Reconfigured per test.
const store = {};

function resetStore(overrides = {}) {
  Object.assign(
    store,
    {
      activeEvent: { id: 5 },
      sessionId: 9,
      pilots: {},
      standings: { pilots: [] },
      boardInputs: null,
      timingPoints: [],
      lineups: [],
      heats: [],
      progress: [],
      finishes: [],
    },
    overrides
  );
}

const TICK_MS = 1500;

// The adapter only races real pilots now, so tests that don't name a roster get one
// of these DB-shaped stand-ins. Names are deliberately out of id order:
// computeDisplayOrder sorts on name for pilots with no video frequency (real pilots
// never carry one), which keeps roster order distinct from id order and ranking.
const MOCK_NAMES = ["Mike", "Alpha", "Sierra", "Bravo", "Romeo", "Charlie", "Papa", "Delta"];
function makePilot(id) {
  return {
    id,
    name: MOCK_NAMES[(id - 1) % MOCK_NAMES.length] || `Pilot ${id}`,
    nickname: `P${id}`,
    code: `P${String(id).padStart(2, "0")}`,
    teamId: id,
    teamName: `Team ${id}`,
    teamColor: null,
    logoExt: "png",
  };
}

// Drive the adapter deterministically: capture the interval callback it registers
// and step Date.now by hand, so a run is reproducible tick-for-tick.
function runMockRace({
  seed = 42,
  splits = 3,
  pilotCount = 6,
  ticks = 120,
  raceLaps = 10,
  lineups = null,
  throughStore = false,
}) {
  // No line-ups named: one race of `pilotCount` DB-shaped pilots.
  if (lineups) store.lineups = lineups;
  else {
    store.lineups = [Array.from({ length: pilotCount }, (_, i) => i + 1)];
    for (const id of store.lineups[0]) {
      if (!store.pilots[id]) store.pilots[id] = makePilot(id);
    }
  }

  const realNow = Date.now;
  const realSetInterval = global.setInterval;
  const realClearInterval = global.clearInterval;
  const realLog = console.log;

  let nowMs = 1_000_000;
  let tickFn = null;
  const frames = [];

  Date.now = () => nowMs;
  global.setInterval = (fn) => {
    tickFn = fn;
    return 0;
  };
  global.clearInterval = () => {};
  console.log = () => {}; // adapter logs its seed on start

  try {
    // `throughStore` swaps the recording stub for the real store, so a frame is what
    // an overlay would actually receive *after* setState's merge. That distinction
    // matters: the merge leaves a key the adapter never emits sitting at its default
    // forever instead of failing, which is how missing derived values went unnoticed.
    const realStore = throughStore ? createStore() : null;
    const normalizedStore = {
      setState: (...patches) => {
        const result = realStore ? realStore.setState(...patches) : patches[0];
        // Every emitted array/object is rebuilt per tick, so the patch is a safe snapshot.
        frames.push({
          laps: result.laps,
          pilots: result.pilots,
          totalsByPilot: result.totalsByPilot,
          derived: result.derived,
          // `session` carries the race start anchor the live-graphics position record
          // needs; without it here a missing anchor is invisible to these tests.
          session: result.session,
          raceFlags: result.raceFlags,
        });
        return result;
      },
      setStatus: () => {},
      getState: () => (realStore ? realStore.getState() : null),
    };

    const adapter = createMockAdapter({
      normalizedStore,
      raceStore: createRaceStoreStub(store),
      ws: { broadcast: () => {} },
      state: { getLatest: () => null, setLatest: () => {} },
      options: {
        mockUpdateMs: TICK_MS,
        mockSplitCount: splits,
        mockRaceLaps: raceLaps,
        mockSeed: seed,
      },
    });

    adapter.start(); // performs one tick immediately
    // tickFn stays null when the adapter refuses to start (no race to run).
    for (let i = 1; i < ticks && tickFn; i += 1) {
      nowMs += TICK_MS;
      tickFn();
    }
    adapter.stop();
  } finally {
    Date.now = realNow;
    global.setInterval = realSetInterval;
    global.clearInterval = realClearInterval;
    console.log = realLog;
  }

  return frames;
}

// Ground truth, reconstructed from the emitted payload alone.
//
// Pilots do NOT all start at the same instant: the mock models the qualifying (lap_only)
// shape, where each pilot's lap 1 begins at their own first crossing -- whenever they
// chose to start a timed run -- and their lap times are measured from that moment.
// Summing them therefore gives time spent racing on that pilot's own stopwatch.
//
// This checks the ranking on exactly that basis, because it is the basis the ranking
// uses. Whether it is the RIGHT basis is a real open question -- see the caveat in
// lapModel.js -- but a test that assumed the answer would be asserting a convention
// the code does not implement.
//
// Pilots still on the grid are excluded and asserted separately: with no crossings at
// all there is no order to check among them.
function truthFromFrame(frame, splits) {
  const lapsByPilot = {};
  (frame.laps || []).forEach((lap) => {
    (lapsByPilot[String(lap.pilotId)] ||= []).push(lap);
  });

  const positions = frame.derived?.positionByPilot || {};
  const truth = {};
  Object.entries(lapsByPilot).forEach(([pilotId, laps]) => {
    if (positions[pilotId]?.awaitingStart) return;
    const completed = laps.filter((lap) => typeof lap.lapTimeMs === "number");
    const current = laps.find((lap) => typeof lap.lapTimeMs !== "number");
    const sectorsBanked = current?.sectors || [];
    truth[pilotId] = {
      laps: completed.length,
      sectors: sectorsBanked.length,
      distance: completed.length + sectorsBanked.length / splits,
      lastCrossingMs:
        completed.reduce((sum, lap) => sum + lap.lapTimeMs, 0) +
        sectorsBanked.reduce((sum, sector) => sum + (sector.sectorTimeMs || 0), 0),
    };
  });
  return truth;
}

// Pilots the feed says are still on the grid / not yet on a timed run.
function gridPilots(frame) {
  const positions = frame.derived?.positionByPilot || {};
  return Object.keys(positions).filter((id) => positions[id]?.awaitingStart);
}

function expectedOrder(truth) {
  return Object.entries(truth)
    .sort((a, b) => {
      if (a[1].distance !== b[1].distance) return b[1].distance - a[1].distance;
      return a[1].lastCrossingMs - b[1].lastCrossingMs;
    })
    .map(([pilotId]) => pilotId);
}

function reportedOrder(frame) {
  return Object.entries(frame.totalsByPilot || {})
    .sort((a, b) => (a[1]?.position ?? 999) - (b[1]?.position ?? 999))
    .map(([pilotId]) => pilotId);
}

// Regression guard. Two ways this has broken before, both of which this catches:
//   - ranking mid-lap pilots by time spent in the current lap, which inverts the
//     order (the earliest finisher has been in their new lap the longest);
//   - tie-breaking on tick-quantized observation times, which ties pilots who
//     crossed in the same tick and silently falls back to pilot id order.
for (const splits of [2, 3, 5]) {
  for (const seed of [1, 42, 12345]) {
    test(`mock adapter ranks pilots by crossing order (splits=${splits}, seed=${seed})`, () => {
      resetStore();
      const frames = runMockRace({ seed, splits, ticks: 120 });
      assert.ok(frames.length > 0, "adapter should emit state");

      frames.forEach((frame, idx) => {
        const truth = truthFromFrame(frame, splits);
        if (!Object.keys(truth).length) return;
        const racing = new Set(Object.keys(truth));
        const reported = reportedOrder(frame);
        // A pilot on the grid must rank behind every pilot on track. Ties at zero
        // used to fall through to pilot-id order, which handed the lead to a pilot
        // who had not moved while a pilot mid-lap sat below them.
        const grid = new Set(gridPilots(frame));
        if (grid.size) {
          const lastRacing = reported.findLastIndex((id) => racing.has(id));
          const firstGrid = reported.findIndex((id) => grid.has(id));
          assert.ok(
            firstGrid === -1 || firstGrid > lastRacing,
            `tick ${idx}: a pilot on the grid outranks a pilot on track
` +
              JSON.stringify({ reported, grid: [...grid] }, null, 2)
          );
        }
        assert.deepStrictEqual(
          reported.filter((id) => racing.has(id)),
          expectedOrder(truth),
          `tick ${idx}: positions disagree with crossing order\n` +
            JSON.stringify(truth, null, 2)
        );
      });
    });
  }
}

test("mock adapter runs a full race to the finish with correct ordering", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, ticks: 400 });
  const finalFrame = frames.at(-1);
  const finalTruth = truthFromFrame(finalFrame, 3);

  assert.ok(
    Object.values(finalTruth).some((entry) => entry.laps >= 10),
    "expected at least one pilot to complete the race"
  );
  // A pilot who never left the grid has no crossings and so no place in the crossing
  // order; they are asserted to finish behind everyone who raced instead.
  const racing = new Set(Object.keys(finalTruth));
  const reported = reportedOrder(finalFrame);
  assert.deepStrictEqual(
    reported.filter((id) => racing.has(id)),
    expectedOrder(finalTruth)
  );
  const grid = new Set(gridPilots(finalFrame));
  if (grid.size) {
    const lastRacing = reported.findLastIndex((id) => racing.has(id));
    const firstGrid = reported.findIndex((id) => grid.has(id));
    assert.ok(
      firstGrid === -1 || firstGrid > lastRacing,
      "a pilot who never started finished ahead of a pilot who raced"
    );
  }
});

test("mock adapter reports progress once a pilot banks a sector, before any lap completes", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, ticks: 120 });

  const frame = frames.find((candidate) => {
    const truth = truthFromFrame(candidate, 3);
    return Object.values(truth).some((entry) => entry.laps === 0 && entry.sectors > 0);
  });
  assert.ok(frame, "expected a tick where a pilot has sectors but no completed lap");

  const truth = truthFromFrame(frame, 3);
  Object.entries(truth).forEach(([pilotId, entry]) => {
    if (entry.laps === 0 && entry.sectors > 0) {
      assert.strictEqual(
        frame.derived?.hasProgressByPilot?.[pilotId],
        true,
        `pilot ${pilotId} banked a sector but is not marked as having progress`
      );
    }
  });
});

// The roster is the next race's line-up, from the pilots' records, matched back to them by
// callsign, so overlays resolve real headshots/teams and edits in the pilot admin show up.
const DB_PILOTS = {
  29: {
    id: 29,
    name: "Marco Vidal",
    nickname: "Squall",
    code: "VIN",
    teamId: 15,
    teamName: "E7",
    teamColor: "#00aaff",
    logoExt: "png",
  },
  30: {
    id: 30,
    name: "Corvin",
    nickname: "Corvin",
    code: "KIL",
    teamId: 17,
    teamName: "Team Meridian",
    teamColor: "#ff8800",
    logoExt: "png",
  },
};

test("mock adapter races the next race's line-up using their canonical ids", () => {
  resetStore({ pilots: DB_PILOTS });
  const frames = runMockRace({ lineups: [[29, 30]], ticks: 30 });
  const pilots = [...frames.at(-1).pilots].sort((a, b) => a.id - b.id);

  assert.deepStrictEqual(pilots.map((p) => p.id), ["29", "30"], "roster should use canonical pilot ids");
  assert.deepStrictEqual(
    pilots.map((p) => [p.name, p.nickname]),
    [
      ["Marco Vidal", "Squall"],
      ["Corvin", "Corvin"],
    ],
    "named as our records name them, the callsign as the nickname"
  );
  assert.deepStrictEqual(pilots.map((p) => p.teamName), ["E7", "Team Meridian"]);
  assert.deepStrictEqual(Object.keys(frames.at(-1).totalsByPilot).sort(), ["29", "30"]);
});

// Seated in line-up order: the first seat takes R1, so the grid reads in seat order.
test("mock adapter keeps the line-up's seat order", () => {
  resetStore({ pilots: DB_PILOTS });
  const frames = runMockRace({ lineups: [[30, 29]], ticks: 10 });
  assert.deepStrictEqual(frames.at(-1).derived.displayOrder, ["30", "29"]);
});

test("mock adapter skips line-up pilots that no longer exist", () => {
  resetStore({ pilots: DB_PILOTS });
  const frames = runMockRace({ lineups: [[29, 999]], ticks: 10 });
  assert.deepStrictEqual(frames.at(-1).pilots.map((p) => p.id), ["29"]);
});

test("mock adapter refuses to start with no race to run", () => {
  resetStore({ pilots: DB_PILOTS });
  assert.strictEqual(runMockRace({ lineups: [], ticks: 10 }).length, 0, "nothing next in the running order");
  resetStore({ pilots: DB_PILOTS });
  assert.strictEqual(runMockRace({ lineups: [[998, 999]], ticks: 10 }).length, 0, "a line-up of nobody");
  resetStore({ pilots: DB_PILOTS, sessionId: null });
  assert.strictEqual(runMockRace({ lineups: [[29, 30]], ticks: 10 }).length, 0, "no active session");
  assert.deepStrictEqual(store.heats, [], "and no heat is made for it");
});

test("mock adapter exposes hasProgressByPilot on the top-level derived branch", () => {
  // The overlays read normalized.derived.hasProgressByPilot; the store merges
  // rather than replaces, so omitting the key leaves it permanently empty.
  resetStore();
  const frames = runMockRace({ seed: 7, splits: 3, ticks: 40 });
  const frame = frames.at(-1);

  assert.ok(
    frame.derived && typeof frame.derived.hasProgressByPilot === "object",
    "derived.hasProgressByPilot must be present"
  );
  assert.ok(
    Object.keys(frame.derived.hasProgressByPilot).length > 0,
    "derived.hasProgressByPilot must be populated"
  );
});

// The race is recorded by the feed's own path, as any timing system's is: its heat found by the race's
// number at the green flag, its laps with every frame, and its result at the checkered.
test("mock adapter's race is numbered and named from its slot", () => {
  resetStore();
  runMockRace({ seed: 1, splits: 3, pilotCount: 3, ticks: 3 });
  assert.deepStrictEqual(
    store.heats.map(({ sessionId, roundNumber, heatInRound, label }) => ({ sessionId, roundNumber, heatInRound, label })),
    [{ sessionId: 9, roundNumber: 1, heatInRound: 1, label: "Heat 1" }]
  );
});

test("mock adapter hands the store every lap so far, the one in progress last with the sectors banked", () => {
  resetStore();
  runMockRace({ seed: 1, splits: 3, pilotCount: 3, ticks: 300, raceLaps: 4 });
  const heatId = store.heats[0].id;
  assert.ok(store.progress.length > 0);
  assert.ok(store.progress.every((entry) => entry.heatId === heatId));
  let inProgress = 0;
  store.progress.forEach(({ entrants }) =>
    entrants.forEach((entrant) => {
      assert.deepStrictEqual(entrant.laps.map((lap) => lap.number), entrant.laps.map((_, idx) => idx + 1));
      assert.strictEqual(entrant.laps.filter((lap) => lap.counts).length, entrant.scoredLaps);
      entrant.laps.forEach((lap, idx) => {
        if (lap.seconds !== null) {
          assert.strictEqual(lap.sectors.length, 3, "a completed lap has every sector");
          return;
        }
        inProgress += 1;
        assert.strictEqual(idx, entrant.laps.length - 1, "only the last lap is in progress");
        assert.ok(lap.sectors.length < 3 && !lap.counts);
      });
    })
  );
  assert.ok(inProgress > 0, "laps in progress were sent");
});

test("mock adapter records the finish at the flag, with each pilot's result, and publishes the recap", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 5, ticks: 400, raceLaps: 3, throughStore: true });
  assert.strictEqual(store.finishes.length, 1, "once");
  const { heat, entrants } = store.finishes[0];
  assert.strictEqual(heat.id, store.heats[0].id);

  const flag = frames.findIndex((frame) => frame.session.finished);
  const order = Object.entries(frames[flag].totalsByPilot).sort((a, b) => a[1].position - b[1].position);
  assert.deepStrictEqual(
    entrants.map((entrant) => [String(entrant.pilotId), entrant.position]),
    order.map(([pilotId, totals]) => [pilotId, totals.position])
  );
  entrants.forEach((entrant) => {
    assert.strictEqual(entrant.scoredLaps, frames[flag].totalsByPilot[entrant.pilotId].laps);
    assert.strictEqual(entrant.laps.filter((lap) => lap.counts).length, entrant.scoredLaps);
  });
  assert.deepStrictEqual(entrants.filter((entrant) => entrant.didNotStart).map((entrant) => entrant.scoredLaps), [0], "the one left on the grid");
  // The speed traps and pit stops it invented live go into the store with the finish, or the
  // event-wide figures and the recap stay empty under the mock.
  const traps = entrants.flatMap((entrant) => entrant.speedTraps);
  const stops = entrants.flatMap((entrant) => entrant.pitStops);
  assert.ok(traps.length > 0, "a race with traps in it records them");
  traps.forEach((trap) => assert.ok(Number.isFinite(trap.kph) && trap.lapStart >= 1, JSON.stringify(trap)));
  stops.forEach((stop) => assert.ok(Number.isFinite(stop.seconds) && stop.lapStart >= 1, JSON.stringify(stop)));
  assert.deepStrictEqual(frames[flag].derived.lastRace, { heatId: heat.id }, "the recap changes at the flag");
  assert.strictEqual(frames[flag].derived.nextHeat, null, "and nothing is left to run");
});

test("mock adapter starts the next race after the results hold, and holds the last race when the order runs out", () => {
  resetStore();
  [1, 2, 3, 4, 5, 6].forEach((id) => (store.pilots[id] = makePilot(id)));
  const frames = runMockRace({ seed: 42, splits: 3, ticks: 700, raceLaps: 3, lineups: [[1, 2, 3], [4, 5, 6]], throughStore: true });
  assert.deepStrictEqual(store.heats.map((h) => [h.label, h.heatInRound]), [["Heat 1", 1], ["Heat 2", 2]]);
  assert.strictEqual(store.finishes.length, 2);

  const firstFlag = frames.findIndex((frame) => frame.session.finished);
  assert.strictEqual(frames[firstFlag].derived.nextHeat?.name, "R1 H2", "the next race is named at the flag");
  const second = frames.findIndex((frame) => frame.session.information === "Heat 2");
  // 15 seconds of results at 1.5 seconds a tick.
  assert.strictEqual(second - firstFlag, 10);
  assert.deepStrictEqual(frames[second].pilots.map((p) => p.id).sort(), ["4", "5", "6"]);
  assert.deepStrictEqual(Object.keys(frames[second].totalsByPilot).sort(), ["4", "5", "6"], "a fresh race");
  assert.deepStrictEqual(
    [frames[firstFlag - 1], frames[firstFlag], frames[second]].map((frame) => frame.raceFlags.state),
    ["racing", "finished", "racing"],
    "the flag follows the race, so each start is heard"
  );
  assert.ok(frames.at(-1).session.finished && frames.at(-1).session.information === "Heat 2", "the last race stays up");
});

test("mock adapter measures deltas against the event best, not this race's best", () => {
  resetStore({
    pilots: DB_PILOTS,
    // An earlier heat produced a 20s lap, far quicker than the mock's ~35s laps.
    standings: {
      pilots: [],
      totalsByPilot: { 99: { bestLapMs: 20000, bestConsecMs: 62000 } },
    },
  });
  const frames = runMockRace({ lineups: [[29, 30]], ticks: 120 });

  const withDeltas = frames.filter(
    (f) => Object.keys(f.derived?.pilotDelta || {}).length > 0
  );
  assert.ok(withDeltas.length > 0, "expected deltas once laps complete");

  withDeltas.forEach((frame) => {
    Object.entries(frame.derived.pilotDelta).forEach(([pilotId, entry]) => {
      const delta = entry.lapDeltaMs;
      assert.ok(
        Number.isFinite(delta) && delta > 0,
        `pilot ${pilotId} should trail the event best, got ${delta}`
      );
    });
  });
});

// The mock never emitted derived.gapsByPilot, so GAP and TO P1 rendered "-" for
// every pilot on the grid — the same merge-not-replace trap as hasProgressByPilot.
test("mock adapter publishes gaps so GAP and TO P1 can render", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 3, ticks: 60 });
  const frame = frames.at(-1);

  const gaps = frame.derived?.gapsByPilot || {};
  assert.ok(Object.keys(gaps).length > 0, "derived.gapsByPilot must be populated");

  const order = Object.entries(frame.totalsByPilot)
    .sort((a, b) => (a[1]?.position ?? 999) - (b[1]?.position ?? 999))
    .map(([pilotId]) => pilotId);

  order.forEach((pilotId) => {
    const entry = gaps[pilotId];
    assert.ok(entry, `pilot ${pilotId} missing a gap entry`);
    // This is exactly what pilot-grid.jsx reads for the two rows.
    assert.ok(entry.ahead?.display, `pilot ${pilotId} has no GAP display`);
    assert.ok(entry.leader?.display, `pilot ${pilotId} has no TO P1 display`);
  });

  assert.strictEqual(gaps[order[0]].leader.display, "0.000", "leader is level with itself");
});

// Gap displays are magnitudes: formatGapDisplay takes Math.abs, so the raw sign
// never reaches the screen and nothing in the frontend reads `.ms`.
//
// The raw value *can* invert transiently. Ranking is by progress (furthest along
// wins), but the time comparison happens at the last boundary both pilots crossed,
// and a pilot who is now behind may have reached that boundary first before being
// overtaken. It corrects itself at the next boundary. Where boundary counts are
// equal the invariant does hold, because the ranking tie-break uses exactly the same
// cumulative figure the gap does — so that is what is asserted here.
test("mock adapter renders well-formed gap displays throughout a race", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 4, ticks: 200 });
  const SPLITS = 3;
  const GAP_PATTERN = /^(0\.000|-\d+\.\d{3})$/;

  frames.forEach((frame, idx) => {
    const gaps = frame.derived?.gapsByPilot || {};
    const truth = truthFromFrame(frame, SPLITS);

    Object.entries(gaps).forEach(([pilotId, entry]) => {
      const leaderDisplay = entry.leader?.display;
      if (leaderDisplay && leaderDisplay !== "-") {
        assert.match(leaderDisplay, GAP_PATTERN, `tick ${idx}: pilot ${pilotId} leader gap`);
      }
      const aheadDisplay = entry.ahead?.display;
      if (aheadDisplay && aheadDisplay !== "-") {
        assert.match(aheadDisplay, GAP_PATTERN, `tick ${idx}: pilot ${pilotId} ahead gap`);
      }
    });

    // Where the leader and a trailing pilot have crossed the same number of
    // boundaries, the raw gap must not put the trailing pilot in front.
    const leaderId = Object.entries(frame.totalsByPilot)
      .find(([, totals]) => totals.position === 1)?.[0];
    if (!leaderId || !truth[leaderId]) return;
    const boundaries = (t) => t.laps * SPLITS + t.sectors;
    Object.entries(gaps).forEach(([pilotId, entry]) => {
      if (pilotId === leaderId) return;
      if (!truth[pilotId]) return;
      if (boundaries(truth[pilotId]) !== boundaries(truth[leaderId])) return;
      const leaderMs = entry.leader?.ms;
      if (!Number.isFinite(leaderMs)) return;
      assert.ok(
        leaderMs >= 0,
        `tick ${idx}: pilot ${pilotId} level on boundaries but gap ${leaderMs}`
      );
    });
  });
});

// Ground truth for lap/sector bests, rebuilt from the laps the adapter emitted.
// Deliberately independent of raceDeltas so a change there cannot make these
// assertions agree with a regression.
function bestsFromFrame(frame) {
  const bestLapByPilot = {};
  const bestBySector = {};
  const bestByPilot = {};
  let raceBestMs = null;

  (frame.laps || []).forEach((lap) => {
    const pilotId = String(lap.pilotId);
    if (typeof lap.lapTimeMs === "number") {
      if (!bestLapByPilot[pilotId] || lap.lapTimeMs < bestLapByPilot[pilotId]) {
        bestLapByPilot[pilotId] = lap.lapTimeMs;
      }
      if (raceBestMs === null || lap.lapTimeMs < raceBestMs) raceBestMs = lap.lapTimeMs;
    }
    (lap.sectors || []).forEach((sector) => {
      const idx = sector.idx || sector.sectorNumber;
      const time = sector.sectorTimeMs;
      if (!idx || typeof time !== "number") return;
      if (!bestBySector[idx] || time < bestBySector[idx]) bestBySector[idx] = time;
      bestByPilot[pilotId] ||= {};
      if (!bestByPilot[pilotId][idx] || time < bestByPilot[pilotId][idx]) {
        bestByPilot[pilotId][idx] = time;
      }
    });
  });

  return { bestLapByPilot, bestBySector, bestByPilot, raceBestMs };
}

// The regression this exists for: the mock used to omit the sector bests, the lap bests
// and the top-level displayOrder entirely. Because setState merges,
// they stayed at their defaultState values rather than failing, so sector badges
// never left the "regular" tone and personal-best highlighting never fired — but
// only under the mock, which is the main testing vehicle. Asserting through the real store is the point: a
// stub that records patches cannot tell "never emitted" from "emitted as default".
test("mock adapter publishes every derived key the overlays read", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 4, ticks: 120, throughStore: true });
  const frame = frames.at(-1);
  const derived = frame.derived || {};

  assert.ok(
    Object.values(derived.sectorBoard?.byPilot || {}).some((row) => row.sectors.some((s) => s.status)),
    "no sector split carries a tone: sector badge colours cannot be exercised"
  );
  assert.ok(derived.sectorRecords?.sectors?.length > 0, "no sector records: the records card cannot be exercised");
  assert.ok(
    (frame.laps || []).some((lap) => lap.status === "pilot-best"),
    "no lap is toned as a pilot's best: lap highlighting cannot be exercised"
  );
  assert.ok(
    Array.isArray(derived.displayOrder) && derived.displayOrder.length === 4,
    `displayOrder should list every pilot, got ${JSON.stringify(derived.displayOrder)}`
  );

  // Live track graphics. Same trap as the bests above: the store merges, so a key the
  // mock never emits sits at its default and the overlay renders a motionless idle
  // state rather than failing.
  assert.notDeepStrictEqual(
    derived.paceByPilot,
    defaultState.derived.paceByPilot,
    "paceByPilot still at its default: markers would have no speed to move at"
  );
  assert.notDeepStrictEqual(
    derived.positionByPilot,
    defaultState.derived.positionByPilot,
    "positionByPilot still at its default: markers would have nowhere to be"
  );
  assert.strictEqual(
    Object.keys(derived.positionByPilot || {}).length,
    4,
    "every pilot needs a position record, or a missing one keeps a stale marker"
  );
  Object.entries(derived.paceByPilot || {}).forEach(([pilotId, pace]) => {
    assert.ok(
      Number.isFinite(pace?.estimateMs) && pace.estimateMs > 0,
      `pilot ${pilotId} has no usable pace estimate: ${JSON.stringify(pace)}`
    );
  });

  // Event records and battles. Same trap again: the store merges, so a key the mock never
  // emits sits at its default and the widget built on it renders an empty holding state
  // rather than failing.
  assert.ok(
    derived.eventRecords?.fastestLap?.pilotId,
    `eventRecords.fastestLap missing a holder: ${JSON.stringify(derived.eventRecords)}`
  );
  assert.ok(
    Number.isFinite(derived.eventRecords?.fastestConsec?.ms) &&
      derived.eventRecords.fastestConsec.laps.length === derived.eventRecords.fastestConsec.count,
    `eventRecords.fastestConsec must break down into its own laps: ${JSON.stringify(derived.eventRecords?.fastestConsec)}`
  );
  assert.strictEqual(
    derived.eventRecords.fastestLap.ms,
    derived.eventBest.lapMs,
    "the record's time and the benchmark it sets must be one figure, not two derivations"
  );
  assert.strictEqual(derived.eventRecords.fastestConsec.ms, derived.eventBest.consecMs);
  // Not "pilots - 1": a pilot who has not registered any progress is in no fight, so the
  // run of battles ends where the field does. What must hold is that they start at the
  // front and run consecutively -- a gap would mean a position nobody is contesting
  // sitting between two that are.
  const battlePositions = (derived.battles || []).map((battle) => battle.position);
  assert.ok(battlePositions.length >= 2, `expected position fights, got ${JSON.stringify(derived.battles)}`);
  assert.deepStrictEqual(
    battlePositions,
    battlePositions.map((_, idx) => idx + 1),
    "battles are listed by the position being contested, from the front"
  );
  (derived.battles || []).forEach((battle) => {
    assert.ok(
      Number.isFinite(battle.gapMs) && battle.gapMs >= 0,
      `a battle gap must be a magnitude: ${JSON.stringify(battle)}`
    );
  });

  // Without a race start anchor the position record cannot place a marker mid-segment,
  // so the mock must publish one -- otherwise the graphics path is never exercised.
  assert.ok(
    Number.isFinite(frame.session?.startTime),
    `mock must publish a numeric session.startTime, got ${JSON.stringify(frame.session?.startTime)}`
  );
  Object.entries(derived.positionByPilot || {}).forEach(([pilotId, pos]) => {
    assert.ok(
      Number.isFinite(pos?.sinceMs) && pos.sinceMs >= 0,
      `pilot ${pilotId} has no usable sinceMs: ${JSON.stringify(pos)}`
    );
  });
});

test("mock adapter publishes totalRaceTimeByPilot for a heads-up session", () => {
  resetStore({ standings: { pilots: [], rankingMode: "race_result", startType: "heads_up", raceDistance: 3, distanceOpen: false, scoringLaps: 3 } });
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 3, ticks: 200, raceLaps: 3 });
  const frame = frames.at(-1);
  const total = frame.derived?.totalRaceTimeByPilot || {};

  assert.strictEqual(Object.keys(total).length, 3, "one entry per pilot");
  Object.values(total).forEach((t) => {
    assert.ok(Number.isFinite(t.ms) && t.ms > 0, `total race time should be a duration: ${JSON.stringify(t)}`);
    assert.match(t.display, /^\d+(:\d{2})?\.\d{3}$/, `display should be m:ss.mmm or ss.mmm: ${t.display}`);
    assert.strictEqual(typeof t.finished, "boolean");
  });
  assert.strictEqual(frame.session.startType, "heads_up");
  // The gap graph's gaps come with it: a point at each of the three splits, and someone at 0
  // at every timing point.
  const { pointsPerLap, capMs, byPilot } = frame.derived.gapHistory;
  const lines = Object.values(byPilot);
  assert.strictEqual(lines.length, 3);
  assert.strictEqual(pointsPerLap, 3);
  assert.ok(capMs > 0);
  const reached = new Set(lines.flat().map((p) => `${p.lap}:${p.point}`));
  assert.strictEqual(reached.size, 9, "three laps of three timing points");
  reached.forEach((key) =>
    assert.ok(lines.some((points) => points.some((p) => `${p.lap}:${p.point}` === key && p.ms === 0)), `point ${key} has a leader`)
  );
});

test("mock adapter leaves totalRaceTimeByPilot empty for lap_only", () => {
  resetStore({ standings: { pilots: [], rankingMode: "consecutive", startType: "lap_only", scoringLaps: 3, raceDistance: null, distanceOpen: true } });
  const frames = runMockRace({ seed: 1, splits: 3, pilotCount: 3, ticks: 80 });
  assert.deepStrictEqual(frames.at(-1).derived.totalRaceTimeByPilot, {});
  assert.strictEqual(frames.at(-1).derived.gapHistory, null);
});

test("mock adapter settles a heads-up finisher's result, with their place, through the store", () => {
  resetStore({ standings: { pilots: [], rankingMode: "race_result", startType: "heads_up", raceDistance: 3, distanceOpen: false, scoringLaps: 3 } });
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 3, ticks: 200, raceLaps: 3, throughStore: true });
  const last = frames.at(-1);
  assert.strictEqual(last.session.finished, true, "the race ran to the flag");

  const settled = Object.entries(last.derived.finishByPilot);
  assert.ok(settled.some(([, finish]) => finish.place === 1), "the winner is settled, in 1st");
  settled.forEach(([pilotId, finish]) => {
    assert.strictEqual(last.derived.lapProgressByPilot[pilotId].finished, true, "finishers only");
    assert.strictEqual(finish.place, last.derived.positionByPilot[pilotId].racePosition);
    assert.strictEqual(finish.laps, 3);
    assert.match(finish.display, /^\d+(:\d{2})?\.\d{3}$/);
  });
  // The store replaces the gap graph's gaps whole, so they arrive as the adapter built them.
  assert.strictEqual(Object.keys(last.derived.gapHistory.byPilot).length, 3);
});

// The format's distance can be shorter than `mockRaceLaps`. A lap past it never runs, so
// the mock must not start one: an empty lap reads as "sector 1 in progress" at the flag.
test("mock adapter starts no lap past the format's distance", () => {
  resetStore({ standings: { pilots: [], rankingMode: "race_result", startType: "heads_up", raceDistance: 3, distanceOpen: false, scoringLaps: 3 } });
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 3, ticks: 200, raceLaps: 10, throughStore: true });
  assert.strictEqual(frames.at(-1).session.finished, true, "the race ran to the flag");
  const beyond = frames.flatMap((frame) => (frame.laps || []).filter((lap) => lap.idx > 3));
  assert.deepStrictEqual(beyond, [], "no lap 4 was ever published");
});

// With more than three pilots the mock leaves one on the grid. The flag waits for everyone who
// started; the one who didn't is the only DNF.
test("mock adapter flags a heads-up race once every starter finishes, and the non-starter is a DNF", () => {
  resetStore({ standings: { pilots: [], rankingMode: "race_result", startType: "heads_up", raceDistance: 3, distanceOpen: false, scoringLaps: 3 } });
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 5, ticks: 300, raceLaps: 3, throughStore: true });
  const flag = frames.findIndex((frame) => frame.session.finished);
  assert.ok(flag > 0, "the race reached the flag");
  const settled = Object.values(frames[flag].derived.finishByPilot);
  assert.strictEqual(settled.length, 5, "everyone settles at the flag");
  assert.deepStrictEqual(
    settled.filter((finish) => finish.dnf).map((finish) => [finish.laps, finish.display]),
    [[0, null]],
    "only the non-starter, with no laps"
  );
  assert.ok(settled.filter((finish) => !finish.dnf).every((finish) => finish.laps === 3));
});

test("mock adapter names its race after the heat it is running", () => {
  resetStore();
  const frames = runMockRace({ seed: 1, splits: 3, pilotCount: 3, ticks: 3, throughStore: true });
  const { dbId, round, heat, information } = frames.at(-1).session;
  assert.deepStrictEqual({ dbId, round, heat, information }, { dbId: 9, round: 1, heat: 1, information: "Heat 1" });
});

// Timed as timing systems time each kind of race. Qualifying: each pilot's
// lap 1 runs from their own start, sent once they reach the line. Heads-up: there is only the
// common start, and lap 1 runs from it, the run from the grid included. The same seed races the
// same laps either way, so the laps after the first match.
test("mock adapter times qualifying from each pilot's own start, and a heads-up race from the tone", () => {
  const race = (startType) => {
    const rankingMode = startType === "heads_up" ? "race_result" : "consecutive";
    resetStore({ standings: { pilots: [], rankingMode, startType, raceDistance: 3, distanceOpen: false, scoringLaps: 3 } });
    runMockRace({ seed: 42, splits: 3, pilotCount: 3, ticks: 200, raceLaps: 3 });
    return store.progress.map(({ entrants }) => new Map(entrants.map((entrant) => [entrant.pilotId, entrant])));
  };
  const qualifying = race("lap_only");
  const headsUp = race("heads_up");
  const GREEN = 1_000_000; // runMockRace's first tick

  assert.strictEqual(qualifying.at(-1).size, 3, "every pilot is compared, each by our id");
  assert.ok([...qualifying[0].values()].every((entrant) => entrant.startedAtMs === null), "no own start before the line");
  qualifying.at(-1).forEach((entrant, pilotId) => {
    const runUpMs = entrant.startedAtMs - GREEN;
    assert.ok(runUpMs >= 1500 && runUpMs <= 8000, `pilot ${pilotId} reached the line ${runUpMs}ms after the green`);
    const [lap1, lap2] = headsUp.at(-1).get(pilotId).laps;
    assert.ok(Math.abs(lap1.seconds - (entrant.laps[0].seconds + runUpMs / 1000)) < 1e-9, "heads-up lap 1 includes the run from the grid");
    assert.ok(Math.abs(lap1.sectors[0].seconds - (entrant.laps[0].sectors[0].seconds + runUpMs / 1000)) < 1e-9, "in its first sector");
    if (entrant.laps[1]?.seconds != null) assert.strictEqual(lap2.seconds, entrant.laps[1].seconds, "and the laps after it are the same");
  });
  assert.ok(headsUp.every((frame) => [...frame.values()].every((entrant) => entrant.startedAtMs === null)), "a heads-up race has only the common start");
});

test("mock adapter settles every qualifier at the flag, and nobody before it", () => {
  resetStore({ standings: { pilots: [], rankingMode: "consecutive", startType: "lap_only", scoringLaps: 3, raceDistance: null, distanceOpen: true } });
  const frames = runMockRace({ seed: 1, splits: 3, pilotCount: 3, ticks: 300, raceLaps: 4, throughStore: true });
  const flag = frames.findIndex((frame) => frame.session.finished);
  assert.ok(flag > 0, "the heat reached the flag");

  frames.slice(0, flag).forEach((frame) => assert.deepStrictEqual(frame.derived.finishByPilot, {}));
  const settled = frames[flag].derived.finishByPilot;
  assert.strictEqual(Object.keys(settled).length, 3, "every pilot at once");
  Object.values(settled).forEach((finish) => {
    assert.strictEqual(finish.place, null, "no finishing order in qualifying");
    assert.strictEqual(finish.laps, 3);
  });
});

// Every split on the sector board carries the tone its time earns against the emitted laps:
// the field's best (nothing is stored under the mock, so the race's) is the record, then the
// pilot's own best. An inversion would paint a record tone on an ordinary split.
function assertSplitTones(frame, truth, tick) {
  Object.entries(frame.derived?.sectorBoard?.byPilot || {}).forEach(([pilotId, row]) => {
    // The freshest split: the last timed sector of the pilot's latest lap with one.
    let latest = null;
    (frame.laps || [])
      .filter((lap) => String(lap.pilotId) === pilotId)
      .forEach((lap) => (lap.sectors || []).forEach((s) => typeof s.sectorTimeMs === "number" && (latest = s.idx)));
    assert.strictEqual(row.latestSectorIdx, latest, `tick ${tick}: pilot ${pilotId} latest sector`);
    row.sectors.forEach((s) => {
      let expected = null;
      if (s.sectorTimeMs !== null) {
        if (s.sectorTimeMs <= truth.bestBySector[s.idx]) expected = "event-record";
        else if (s.sectorTimeMs <= truth.bestByPilot[pilotId]?.[s.idx]) expected = "pilot-best";
        else expected = "regular";
      }
      assert.strictEqual(s.status, expected, `tick ${tick}: pilot ${pilotId} sector ${s.idx} at ${s.sectorTimeMs}`);
    });
  });
}

// Each lap's tone against the same truth: nothing is stored under the mock, so the race's
// fastest lap is the event record, then the pilot's own best.
function assertLapTones(frame, truth, tick) {
  (frame.laps || []).forEach((lap) => {
    let expected = null;
    if (typeof lap.lapTimeMs === "number") {
      if (lap.lapTimeMs <= truth.raceBestMs) expected = "event-record";
      else if (lap.lapTimeMs <= truth.bestLapByPilot[lap.pilotId]) expected = "pilot-best";
      else expected = "regular";
    }
    assert.strictEqual(lap.status, expected, `tick ${tick}: pilot ${lap.pilotId} lap ${lap.idx} at ${lap.lapTimeMs}`);
  });
}

test("mock adapter's lap and split tones match the laps it emitted", () => {
  resetStore();
  const frames = runMockRace({ seed: 7, splits: 3, pilotCount: 4, ticks: 150, throughStore: true });

  frames.forEach((frame, idx) => {
    const truth = bestsFromFrame(frame);
    if (truth.raceBestMs === null) return; // nobody has completed a lap yet
    assertLapTones(frame, truth, idx);
    assertSplitTones(frame, truth, idx);
  });
});

// The same with five sectors and a full grid, every tick from the first timing point.
test("mock adapter's split tones hold on a five-sector, six-pilot race", () => {
  resetStore();
  const frames = runMockRace({ seed: 12345, splits: 5, pilotCount: 6, ticks: 200, throughStore: true });
  frames.forEach((frame, idx) => assertSplitTones(frame, bestsFromFrame(frame), idx));
});

// displayOrder is roster order, not ranking: it must not move when positions change.
// computeDisplayOrder sorts on video frequency first and falls back to name, which is how
// a race director reads a grid. The mock seats its pilots on Raceband, so the frequency
// rule is the one under test here.
test("mock adapter orders the roster by channel, not by position", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 6, ticks: 150, throughStore: true });
  const first = frames.at(0).derived.displayOrder;
  const last = frames.at(-1).derived.displayOrder;

  const pilots = frames.at(-1).pilots || [];
  assert.ok(
    pilots.every((p) => Number.isFinite(p.videoFrequency)),
    "the mock must seat pilots on real channels, or this is testing the name fallback"
  );
  const byFrequency = pilots
    .slice()
    .sort((a, b) => a.videoFrequency - b.videoFrequency)
    .map((p) => String(p.id));
  assert.deepStrictEqual(last, byFrequency, "displayOrder should follow video frequency");
  assert.deepStrictEqual(last, first, "displayOrder must be stable as positions change");

  // Guard the premise: the roster order must not coincide with the ranking, or the
  // test would pass without distinguishing the two.
  const positionOrder = Object.entries(frames.at(-1).totalsByPilot)
    .sort((a, b) => a[1].position - b[1].position)
    .map(([pilotId]) => pilotId);
  assert.notDeepStrictEqual(last, positionOrder, "test is not distinguishing roster order from ranking");
});

// Sectors are continuous -- with N sectors, one timing point IS the start/finish line, so
// crossing it ends sector N of one lap and starts sector 1 of the next in the same
// instant. A pilot on track is therefore always inside exactly one sector, which must
// read "-" while the other N-1 show the freshest time recorded for them. Getting this
// wrong is invisible in a screenshot and only shows up across ticks.
test("mock adapter's sector board always leaves exactly one sector current", () => {
  resetStore();
  const frames = runMockRace({ seed: 42, splits: 3, pilotCount: 3, ticks: 200, raceLaps: 3, throughStore: true });

  let sawRunning = false;
  let sawFinished = false;
  let settled = false;

  frames.forEach((frame, idx) => {
    const board = frame.derived?.sectorBoard;
    if (!board || !board.sectorCount) return;
    // The count is provisional until a lap completes, so only assert it once settled.
    if (board.sectorCount === 3) settled = true;
    assert.ok(board.sectorCount <= 3, `tick ${idx}: sector count ${board.sectorCount} exceeds the track's`);
    assert.ok(settled ? board.sectorCount === 3 : true, `tick ${idx}: count regressed after settling`);

    Object.entries(board.byPilot).forEach(([pilotId, entry]) => {
      const current = entry.sectors.filter((sec) => sec.isCurrent);

      if (entry.currentSectorIdx === null) {
        sawFinished = true;
        assert.strictEqual(current.length, 0, `tick ${idx}: nobody is on track once finished`);
        return;
      }
      sawRunning = true;
      assert.strictEqual(current.length, 1, `tick ${idx}: pilot ${pilotId} must be in exactly one sector`);
      assert.strictEqual(current[0].idx, entry.currentSectorIdx, `tick ${idx}: current row mismatch`);
      assert.strictEqual(current[0].sectorTimeMs, null, `tick ${idx}: the current sector has no time yet`);
    });
  });

  assert.ok(sawRunning, "the race should have had pilots on track");
  assert.ok(sawFinished, "the race should have finished, releasing the current sector");
  assert.ok(settled, "the sector count should have settled at 3 once a lap completed");
});

// The dash must MOVE, one sector at a time and in order, wrapping past start/finish.
// A board that never advances would satisfy the invariant above while being useless.
test("mock adapter's current sector advances in order and wraps at the line", () => {
  resetStore();
  const frames = runMockRace({ seed: 7, splits: 3, pilotCount: 2, ticks: 200, raceLaps: 3, throughStore: true });

  const seen = [];
  frames.forEach((frame) => {
    const entry = frame.derived?.sectorBoard?.byPilot?.["1"];
    if (!entry || entry.currentSectorIdx === null) return;
    if (seen.at(-1) !== entry.currentSectorIdx) seen.push(entry.currentSectorIdx);
  });

  assert.ok(seen.length >= 4, `expected the current sector to move, saw ${JSON.stringify(seen)}`);
  seen.slice(1).forEach((sector, i) => {
    const previous = seen[i];
    const expected = previous === 3 ? 1 : previous + 1;
    assert.strictEqual(sector, expected, `sector went ${previous} -> ${sector}; sequence ${JSON.stringify(seen)}`);
  });

  // A sector that is not current keeps its last recorded time rather than blanking.
  const late = frames.at(-20)?.derived?.sectorBoard?.byPilot?.["1"];
  if (late && late.currentSectorIdx !== null) {
    const others = late.sectors.filter((sec) => !sec.isCurrent);
    assert.ok(
      others.every((sec) => typeof sec.sectorTimeMs === "number"),
      `non-current sectors should retain a time: ${JSON.stringify(late.sectors)}`
    );
  }
});

// Markers move sector by sector once the timing points placed match the sectors timed: the mock must
// publish what they move from, through the real store, and agree with its own sector board.
test("mock adapter publishes each pilot's crossings and sector estimates once the timers match", () => {
  resetStore({ timingPoints: ["a", "b"] });
  const frames = runMockRace({ seed: 3, splits: 3, pilotCount: 3, ticks: 200, raceLaps: 3, throughStore: true });

  const inUse = frames.map((frame) => frame.derived?.sectorTiming?.inUse === true);
  const firstOn = inUse.indexOf(true);
  assert.ok(firstOn > 0, "not before a lap proves the count, in the event's first race");
  assert.ok(inUse.slice(firstOn).every(Boolean), "and on from then");

  let checked = 0;
  frames.slice(firstOn).forEach((frame, idx) => {
    Object.entries(frame.derived.sectorBoard.byPilot).forEach(([pilotId, row]) => {
      if (row.currentSectorIdx === null) return;
      const crossings = frame.derived.positionByPilot[pilotId].recentCrossings;
      assert.ok(crossings.length >= 1 && crossings.length <= 4, `tick ${idx}: ${crossings.length} recent crossings`);
      assert.strictEqual(crossings.at(-1).point, row.currentSectorIdx - 1, `tick ${idx}: pilot ${pilotId}'s last crossing and current sector disagree`);
      const pace = frame.derived.paceByPilot[pilotId];
      assert.strictEqual(pace.sectorEstimatesMs.length, 3);
      assert.ok(Math.abs(pace.sectorEstimatesMs.reduce((a, b) => a + b, 0) - pace.estimateMs) <= 3, `tick ${idx}: sectors don't add up to the lap`);
      checked += 1;
    });
  });
  assert.ok(checked > 50, `only ${checked} pilot frames checked`);
});

test("mock adapter moves markers lap by lap when the timing points placed don't match the sectors", () => {
  resetStore({ timingPoints: ["a"] });
  const last = runMockRace({ seed: 3, splits: 3, pilotCount: 2, ticks: 120, raceLaps: 3, throughStore: true }).at(-1);
  assert.deepStrictEqual(last.derived.sectorTiming, { sectors: 3, timingPoints: 1, inUse: false });
  Object.values(last.derived.positionByPilot).forEach((pos) => assert.strictEqual(pos.recentCrossings, null));
  Object.values(last.derived.paceByPilot).forEach((pace) => assert.strictEqual(pace.sectorEstimatesMs, null));
});

// The marker trail is measured from the mock's own crossings, which reach the feed at its
// next tick: a delay of up to a tick, however many laps in, since the laps it publishes add
// up to its own clock.
test("mock adapter measures its marker trail from how late its crossings reach the feed", () => {
  resetStore();
  const frames = runMockRace({ seed: 5, splits: 3, pilotCount: 4, ticks: 120, raceLaps: 3, throughStore: true });
  assert.strictEqual(frames[0].derived.markerTrailMs, 1000, "the default until a crossing arrives");
  const last = frames.at(-1).derived.markerTrailMs;
  assert.notStrictEqual(last, 1000);
  assert.ok(last > 0 && last <= TICK_MS, `a trail of ${last}ms`);
});

// Its race joins the group the format is running live, beside the pilots who flew that
// group's earlier races -- the two ways a board could look plausible but be wrong. Pilot 99
// flew an earlier race: a 62s 3-lap window, quicker than the mock's ~35s laps can string
// together, so they should lead.
test("the mock's race joins the group the event's format is running", () => {
  resetStore({
    pilots: DB_PILOTS,
    boardInputs: {
      ...boardFormat(oneGroupFormat(1), {
        runs: { "group:1:0": { heatId: 1, seq: 1, entries: [{ pilotId: 99, position: 1, laps: 3, bestConsecMs: 62000, bestLapMs: 20000, totalTimeMs: 62000 }] } },
        locks: {},
        acks: {},
        stops: {},
        pinned: null,
        unslotted: [],
        seed: 0,
      }),
      liveSlot: { id: "group:2:0", group: "group" },
      liveGroupId: "group",
      movementSlot: null,
      liveRaceSlotted: false,
      formats: { group: { rankingMode: "consecutive", scoringLaps: 3, raceDistance: null } },
    },
  });
  const frames = runMockRace({ lineups: [[29, 30]], ticks: 120 });

  const ranked = frames.filter((f) => (f.derived?.liveBoard?.rows || []).length > 1);
  assert.ok(ranked.length > 0, "expected the race on the board once laps complete");
  const ranking = ranked[ranked.length - 1].derived.liveBoard.rows;
  assert.strictEqual(ranking[0].pilotId, "99", "a pilot from an earlier race holds their place");
  assert.strictEqual(ranking[0].deltaDisplay, "0.000", "the leader is level with itself");
  assert.ok(ranking.some((entry) => entry.inCurrentRace), "and the pilots flying are on it too");
  assert.deepStrictEqual(
    ranking.map((entry) => entry.position),
    ranking.map((_, idx) => idx + 1),
    "positions are applied in array order, so an overlay never re-ranks"
  );
  ranking.filter((entry) => entry.achieved).slice(1).forEach((entry) => {
    assert.ok(entry.deltaMs > 0 && entry.deltaDisplay.startsWith("+"), `${entry.pilotId} trails the leader, got ${entry.deltaDisplay}`);
  });
});
