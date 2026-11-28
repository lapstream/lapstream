const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { raceFrame, entrant } = require("./raceFrameFixture");
const { createFrameRecorder } = require("./frameRecorder");

// A race's saved laps follow the feed while the race is on it, through `recordRaceProgress`
// (every frame) and `recordRaceFinish` (the checkered), which every source records through.
//
// What it is for: the feed corrects a lap it has already sent only by sending different
// numbers next frame. For a mid-list void it drops the lap and renumbers the ones after it,
// so the end state gives nothing away, and a saved row that never changed would keep a lap
// that never happened -- standing as the event's fastest lap for the rest of the day.

const { run, query, raceStore } = scratchStore("feed-laps-");

const event = raceStore.ensureActiveEvent();
run("DELETE FROM sessions");
run(
  `INSERT INTO sessions (id, eventId, name, orderNumber, isActive)
   VALUES (1, @eventId, 'Quals', 1, 1)`,
  { eventId: event.id }
);

// A race frame, in the shape the sources hand to the store. Each test races its own heat
// (`order`), so they don't share laps.
function frame({ state = "racing", order, drivers }) {
  return raceFrame({ className: "Pro", label: `Heat ${order}/6`, heat: order, state }, drivers);
}

// `ensurePilot` matches against the roster and never creates a pilot, so each one is seeded
// first, as at a real event.
function seedPilot(lid) {
  run("INSERT OR IGNORE INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nick)", {
    id: lid,
    name: `Test Pilot ${lid}`,
    code: `P${lid}`,
    nick: `P${lid}`,
  });
}

// A pilot whose timing system scored `scored` of the laps it lists.
const driver = (lid, scored, times) => {
  seedPilot(lid);
  return entrant(lid, `P${lid}`, times, {
    name: `Test Pilot${lid}`,
    scoredLaps: scored,
    totalSeconds: null,
    laps: times.map((seconds, i) => ({ number: i + 1, seconds, counts: i < scored })),
  });
};

const recorder = createFrameRecorder(raceStore);
const progress = (f) => recorder.record(f);
const finish = (f) => recorder.record(f, { finishing: true });
const savedLaps = (heatId, pilotId) =>
  query("SELECT lapNumber, lapTime FROM laps WHERE heatId = @heatId AND pilotId = @pilotId ORDER BY lapNumber", {
    heatId,
    pilotId,
  }).map((lap) => [lap.lapNumber, Number(lap.lapTime.toFixed(3))]);
const changesFor = (heatId) =>
  raceStore.getHeatResults(heatId).history.at(-1).changes.map((c) => [c.name, c.lapNumber, c.fromMs, c.toMs]);

let voidHeatId;

test("a mid-list void is followed, and each change is logged", () => {
  // The real sequence from poll-2026-08-30T09-23-26.ndjson frame 419, pilot 339: a 13.844s
  // mis-trigger was removed, its time absorbed into the lap that followed
  // (13.844 + 31.892 = 45.736), and everything after it renumbered.
  const heat = progress(frame({ order: 1, drivers: [driver(339, 4, [13.843968, 31.891968, 27.798016, 28.537856])] }));
  voidHeatId = heat.id;
  assert.deepStrictEqual(changesFor(voidHeatId), [], "a first frame changes nothing");

  progress(frame({ order: 1, drivers: [driver(339, 3, [45.735936, 27.798016, 28.537856])] }));

  assert.deepStrictEqual(savedLaps(voidHeatId, 339), [
    [1, 45.736],
    [2, 27.798],
    [3, 28.538],
  ]);
  assert.deepStrictEqual(changesFor(voidHeatId), [
    ["P339", 1, 13844, 45736],
    ["P339", 2, 31892, 27798],
    ["P339", 3, 27798, 28538],
    ["P339", 4, 28538, null],
  ]);
  const row = raceStore.getHeatResults(voidHeatId).results[0];
  assert.strictEqual(Number((row.bestLapMs / 1000).toFixed(3)), 27.798, "the phantom lap is gone");
});

test("a lap flown after the renumbering is kept", () => {
  // The feed's next lap is numbered 4 -- the number the dropped lap had. A store that never
  // rewrote a lap number it already held would have thrown this one away.
  progress(frame({ order: 1, drivers: [driver(339, 4, [45.735936, 27.798016, 28.537856, 29.1])] }));
  assert.deepStrictEqual(savedLaps(voidHeatId, 339).at(-1), [4, 29.1]);
  assert.strictEqual(raceStore.getHeatResults(voidHeatId).results[0].laps, 4);
  assert.strictEqual(changesFor(voidHeatId).length, 4, "a new lap is not a change");
});

test("a staging frame never touches saved laps", () => {
  // A staging frame lists every pilot with no laps. Followed, it would wipe the race.
  progress(frame({ order: 1, state: "staging", drivers: [driver(339, 0, [])] }));
  assert.strictEqual(savedLaps(voidHeatId, 339).length, 4);
  assert.strictEqual(changesFor(voidHeatId).length, 4);
});

test("an edit after the checkered is followed while the race is still on the feed", () => {
  // 30 Aug 13:10: the race director credited a pilot 3 laps four minutes after the
  // checkered, with the race still on the feed. A retime in that window is followed too.
  const drivers = (secondLap) => [driver(700, 2, [30.0, secondLap])];
  const heat = progress(frame({ order: 2, drivers: drivers(28.0) }));
  finish(frame({ order: 2, state: "finished", drivers: drivers(28.0) }));
  progress(frame({ order: 2, state: "finished", drivers: drivers(26.5) }));

  assert.deepStrictEqual(savedLaps(heat.id, 700), [
    [1, 30],
    [2, 26.5],
  ]);
  assert.deepStrictEqual(changesFor(heat.id), [["P700", 2, 28000, 26500]]);
});

test("a void the feed can't place keeps both laps, and the heat is marked", () => {
  // Frame 65 of poll-2026-08-30T12-47-53.ndjson, driver 187: Laps 2 -> 1 with both laps still
  // listed. Nothing says which lap went, so both are kept and the heat asks for an import.
  const heat = progress(frame({ order: 3, drivers: [driver(187, 2, [12.091968, 22.502016])] }));
  const voided = [driver(187, 1, [12.091968, 22.502016])];
  progress(frame({ order: 3, drivers: voided }));
  finish(frame({ order: 3, state: "finished", drivers: voided }));

  assert.strictEqual(savedLaps(heat.id, 187).length, 2, "no lap is guessed at");
  assert.deepStrictEqual(changesFor(heat.id), []);
  assert.strictEqual(raceStore.getHeat(heat.id).lapCountMismatches, 1);

  // A published result is the answer, so the mark goes. It belongs to the slot the race fills.
  raceStore.fillSlot(raceStore.getHeat(heat.id).eventId, "quals:1:0", heat.id);
  raceStore.saveResultVersion(raceStore.slotOfHeat(heat.id), {
    source: "manual",
    entries: [{ pilotId: 187, scoredLaps: 1, laps: [{ lapTime: 22.502 }] }],
  });
  assert.strictEqual(raceStore.getHeat(heat.id).lapCountMismatches, 0);
});

