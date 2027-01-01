const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");
const { drawFor, tracedTrack } = require("./tracedTrack");

const { run, query, raceStore } = scratchStore("race-control-splits-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { virtualInProcess, VIRTUAL_SETUP } = require("../services/timing/timers");
const { calledAlways } = require("../services/timing/timerIdentity");
const { FPVGATE_SHAPE, LAPRF_SHAPE, MEASURE_MS, NAETIME_SHAPE, blankSetup } = require("../services/timing/timerSetup");
const { raceFromLog } = require("../services/timing/raceFromLog");
const { linesOf, readRaceLog } = require("../services/timing/raceLog");
const { createFinishedRaces } = require("../services/timing/finishedRaces");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

// Race control with split timers (docs/design/split-timing.md): they divide its laps into sectors and
// change nothing else of a race, whatever becomes of them.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Finals', 1, 1)", { eventId: event.id });
const PILOTS = [601, 602, 603];
const CHANNELS = [5658, 5732, 5843];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
const START = Date.parse("2026-12-26T10:00:00Z");
const LAPS = 3;

// Split timers for race control, the virtual LapRF standing in for each. The second is set up as an
// FPVGate, so its levels are nothing like the others'.
const split = (key, name, fields = {}) => ({ key, identity: calledAlways(name), make: virtualInProcess, shape: LAPRF_SHAPE, setup: VIRTUAL_SETUP, onSetup: () => {}, stopped: false, ...fields });
const fpvgateVirtual = (options) => {
  const made = virtualInProcess(options);
  made.timer.setExitBelow = () => {};
  return made;
};
const SPLITS = [split("virtual 2", "First split"), split("fpvgate 10.0.0.2", "Second split", { make: fpvgateVirtual, shape: FPVGATE_SHAPE, setup: blankSetup(FPVGATE_SHAPE) })];
const withFirst = (fields) => [{ ...SPLITS[0], ...fields }, SPLITS[1]];

// Race control with `splits`, its first race staged and the transmitters on.
function staged(splits, options = {}) {
  query("SELECT id FROM heats").forEach(({ id }) => raceStore.deleteHeat(id));
  saveFormat(raceStore, event.id, handDrawnFormat(1, [PILOTS], { rankingMode: "race_result", raceDistance: LAPS, repeats: 2, countdown: "beeps", channelsMhz: CHANNELS }));
  const made = scratchRaceControl(test, { raceStore, start: START, splits, ...options });
  const race = driven(made);
  race.source.start();
  race.later(10000);
  return race;
}

function driven({ source, store, clock, logDir }) {
  const later = (ms) => clock.runUntil(clock.now() + ms);
  return {
    source,
    store,
    clock,
    logDir,
    later,
    until(done, what) {
      for (let seconds = 0; seconds < 400 && !done(); seconds += 1) later(1000);
      assert.ok(done(), what);
    },
    command: (kind) => source.command({ kind }),
    status: () => source.raceControl(),
    bar: () => store.getState().raceControl,
    // Each pilot's laps on the overlays, each as its sectors' times.
    laps: () => Object.fromEntries(PILOTS.map((id) => [id, store.getState().laps.filter((lap) => lap.pilotId === String(id)).map((lap) => lap.sectors.map((sector) => sector.sectorTimeMs))])),
    log: () => readRaceLog(path.join(logDir, `${source.raceControl().raceId}.ndjson`)).lines,
  };
}

const racing = (race) => {
  race.command("start");
  race.until(() => race.status().state === "racing", "the tone");
  return race;
};
const toTheEnd = (race) => race.until(() => race.status().state === "ended", "everyone finishes");
const resultsOf = (race) => race.status().results.map(({ pilotId, position, scoredLaps, totalSeconds, bestSeconds }) => [pilotId, position, scoredLaps, totalSeconds, bestSeconds]);
const savedSectors = (heatId) => query("SELECT l.pilotId, l.lapNumber, s.sectorIndex, s.timeMs FROM lap_sectors s JOIN laps l ON l.id = s.lapId WHERE l.heatId = @heatId ORDER BY 1, 2, 3", { heatId });
const cancelled = (race) => race.source.stop();

test("the same race with split timers and without: the same laps and result, each lap with its sectors", () => {
  const plain = racing(staged([]));
  toTheEnd(plain);
  const without = resultsOf(plain);
  assert.ok(Object.values(plain.laps()).flat().every((lap) => lap.length === 0));
  cancelled(plain);

  const race = racing(staged(SPLITS));
  toTheEnd(race);
  assert.deepStrictEqual(resultsOf(race), without);
  const laps = race.store.getState().laps;
  assert.strictEqual(laps.length, PILOTS.length * LAPS);
  assert.ok(laps.every((lap) => lap.sectors.length === 3));
  const full = laps.filter((lap) => lap.sectors.every((sector) => sector.sectorTimeMs !== null));
  assert.ok(full.length > laps.length / 2, "most laps are through every split");
  full.forEach((lap) => assert.strictEqual(Math.round(lap.sectors.reduce((sum, sector) => sum + sector.sectorTimeMs, 0)), Math.round(lap.lapTimeMs)));

  const { heatId } = race.status();
  race.later(20000);
  race.command("finalise");
  assert.strictEqual(savedSectors(heatId).length, PILOTS.length * LAPS * 3, "recorded with the laps");
  const read = createFinishedRaces({ raceStore, raceLogDir: () => race.logDir }).get(heatId);
  assert.deepStrictEqual(read.splits.map(({ split: number, crossings }) => [number, crossings.length > 0]), [[1, true], [2, true]], "and read back from the race's log");
  cancelled(race);
});

// The event's track map, with timing points called `ids` in course order, or with none, no map.
const LOOP = [[0.1, 0.1], [0.9, 0.1], [0.9, 0.9], [0.1, 0.9]];
const drawn = (...ids) => drawFor(raceStore, event.id, tracedTrack(ids.length ? LOOP : [], ids.map((id, idx) => ({ id, at: [0.2 + 0.1 * idx, 0.1] }))));

test("a race is staged with each split timer's timing point, and staged again when the map changes", () => {
  drawn("a", "b", "c");
  const race = staged([{ ...SPLITS[0], timingPoint: "a" }, { ...SPLITS[1], timingPoint: "c" }]);
  const pointsStaged = () => race.log().find(({ kind }) => kind === "race").race.splits.map(({ timingPoint }) => timingPoint);
  assert.deepStrictEqual(pointsStaged(), ["a", "c"]);
  drawn("a");
  race.source.databaseChanged();
  assert.deepStrictEqual(pointsStaged(), ["a", null], "its point is gone");
  cancelled(race);
  drawn();
});

test("once a split timer has moved, the race after starts new records for the sectors either side of it alone", () => {
  drawn("a", "c");
  const race = racing(staged([{ ...SPLITS[0], timingPoint: "a" }, { ...SPLITS[1], timingPoint: "c" }]));
  toTheEnd(race);
  race.later(20000);
  race.command("finalise");
  const records = () => race.store.getState().derived.sectorRecords.sectors.map(({ ms }) => ms);
  const before = records();
  assert.ok(before.length === 3 && before.every(Number.isFinite));
  assert.strictEqual(race.status().state, "staged", "the race after is staged on the same splits");
  drawn("empty", "a-2nd", "c");
  race.source.databaseChanged();
  assert.deepStrictEqual(records(), [null, null, before[2]]);
  cancelled(race);
  drawn();
});

test("a pilot part of the way round is shown there, in nobody's lap count", () => {
  const race = racing(staged(SPLITS));
  race.until(() => race.store.getState().laps.some((lap) => lap.lapTimeMs === null), "someone passes a split");
  const flying = race.store.getState().laps.find((lap) => lap.lapTimeMs === null);
  assert.strictEqual(race.store.getState().totalsByPilot[flying.pilotId].laps, 0);
  assert.strictEqual(race.store.getState().derived.sectorBoard.byPilot[flying.pilotId].currentSectorIdx, 2);
  assert.ok(race.status().results.every(({ bestSeconds }) => bestSeconds === null), "nor their best lap");
  cancelled(race);
});

test("each split timer's seats are its own, at its own levels, and one short of timer slots says who has no times there", () => {
  const two = { ...VIRTUAL_SETUP, timerSlots: VIRTUAL_SETUP.timerSlots.map((timerSlot, idx) => ({ ...timerSlot, threshold: 900, inUse: idx === 1 || idx === 4 })) };
  const race = staged(withFirst({ setup: two }));
  assert.strictEqual(race.status().state, "staged");
  const [first, second] = race.status().splits;
  assert.deepStrictEqual(first.seats, [{ pilotId: 601, timerSlot: 2 }, { pilotId: 602, timerSlot: 5 }]);
  assert.deepStrictEqual(second.seats.map((seat) => seat.timerSlot), [1, 2, 3]);
  assert.deepStrictEqual([first.thresholds[2].at(-1).value, second.thresholds[1].at(-1).value], [900, FPVGATE_SHAPE.timerSlotFields[0].initial]);
  assert.deepStrictEqual(race.bar().splits.map(({ split: number, name, stopped, level, pilotsWithoutTimes }) => [number, name, stopped, level, pilotsWithoutTimes]), [
    [1, "First split", false, "live", [603]],
    [2, "Second split", false, "live", []],
  ]);
  cancelled(race);
});

test("a channel changed before the start retunes every timer", () => {
  const race = staged(SPLITS);
  const at = race.clock.now();
  raceStore.giveChannels(event.id, "group", 0, [{ pilotId: 602, frequencyMhz: CHANNELS[2] }, { pilotId: 603, frequencyMhz: CHANNELS[1] }]);
  race.source.databaseChanged();
  const tuned = race.log().filter((line) => line.command === "frequency" && line.atMs >= at);
  assert.deepStrictEqual(tuned.map((line) => [line.split ?? null, line.timerSlot, line.mhz]), [null, 1, 2].flatMap((timer) => [[timer, 2, CHANNELS[2]], [timer, 3, CHANNELS[1]]]));
  cancelled(race);
});

test("a split timer stopped mid-race leaves gaps and changes nothing else; started again it carries on, still in its place", () => {
  const plain = racing(staged([]));
  toTheEnd(plain);
  const without = resultsOf(plain);
  cancelled(plain);

  const race = racing(staged(SPLITS));
  const lapsDone = () => Math.min(...race.status().results.map((result) => result.scoredLaps));
  race.until(() => lapsDone() >= 1, "everyone flies a lap");
  race.source.setTimerStopped("virtual 2", true);
  assert.deepStrictEqual(race.bar().splits.map(({ split: number, stopped }) => [number, stopped]), [[1, true], [2, false]]);
  assert.throws(() => race.source.timerSetup("virtual 2"), /This timer is stopped/);
  const stoppedAt = race.clock.now();
  race.until(() => lapsDone() >= 2, "and another");
  race.source.setTimerStopped("virtual 2", false);
  assert.ok(race.status().splits[0].crossings.every((crossing) => crossing.crossedAtMs <= stoppedAt));
  toTheEnd(race);

  assert.deepStrictEqual(resultsOf(race), without);
  assert.ok(race.status().splits[0].crossings.some((crossing) => crossing.crossedAtMs > stoppedAt), "it times again");
  const gaps = Object.values(race.laps()).flat().filter(([first, second, third]) => first === null && second === null && third !== null);
  assert.ok(gaps.length > 0, "the laps flown meanwhile have no first split, and the second is still the second");
  assert.deepStrictEqual(race.log().filter((line) => line.kind === "split").map((line) => [line.split, line.state]), [[1, "stopped"], [1, "working"]]);
  cancelled(race);
});

test("the track map's markers run past a split timer stopped mid-race, and use it again once it sees each pilot", () => {
  drawn("a", "b", "c");
  const race = racing(staged([{ ...SPLITS[0], timingPoint: "a" }, { ...SPLITS[1], timingPoint: "c" }]));
  const correctedAt = () => PILOTS.map((id) => race.store.getState().derived.positionByPilot[id].timingPoints.join());
  const everyoneAt = (ids) => correctedAt().every((at) => at === ids);
  assert.ok(everyoneAt("a,c"), "from the tone, past the point with no timer");
  race.until(() => race.status().results.every((result) => result.scoredLaps >= 1), "everyone flies a lap");
  race.source.setTimerStopped("virtual 2", true);
  assert.ok(everyoneAt("c"), correctedAt());
  race.source.setTimerStopped("virtual 2", false);
  assert.ok(everyoneAt("c"), "it hasn't seen anybody yet");
  race.until(() => !everyoneAt("c"), "it sees somebody");
  assert.ok(correctedAt().includes("c"), "each marker by its own pilot");
  race.until(() => everyoneAt("a,c"), "it sees everybody");
  cancelled(race);
  drawn();
});

test("with every split timer stopped, laps have no sectors at all, rather than empty ones", () => {
  const race = racing(staged(SPLITS.map((entry) => ({ ...entry, stopped: true }))));
  toTheEnd(race);
  assert.ok(Object.values(race.laps()).flat().every((lap) => lap.length === 0));
  assert.strictEqual(race.store.getState().derived.sectorBoard.sectorCount, 0);
  cancelled(race);
});

test("a race picked up after race control stopped has the sectors flown, and its split timers tuned to it again", () => {
  const race = racing(staged(SPLITS));
  race.until(() => race.status().results.some((result) => result.scoredLaps >= 1), "someone flies a lap");
  const was = { laps: race.laps(), splits: race.status().splits };

  // Left where it was, as a crash leaves it. The second split timer is another one by the time it's back.
  const again = driven(scratchRaceControl(test, { raceStore, start: race.clock.now() + 3000, raceLogDir: () => race.logDir, splits: [SPLITS[0], { ...SPLITS[1], key: "fpvgate 10.0.0.9" }] }));
  again.source.start();
  assert.strictEqual(again.status().state, "racing");
  assert.deepStrictEqual(again.laps(), was.laps);
  assert.deepStrictEqual(again.status().splits.map((part) => [part.split, part.seats, part.crossings]), was.splits.map((part) => [part.split, part.seats, part.crossings]));
  toTheEnd(again);
  const [first, second] = again.status().splits;
  assert.ok(first.crossings.length > was.splits[0].crossings.length, "the one still there goes on timing");
  assert.strictEqual(second.crossings.length, was.splits[1].crossings.length, "one put in its place isn't in this race");
  cancelled(again);
});

test("a split timer that goes silent mid-race is one check, live and read back, and the race goes on", () => {
  let silent = false;
  const make = (options) => virtualInProcess({ ...options, onLine: (line) => silent || options.onLine(line) });
  const race = racing(staged(withFirst({ make })));
  const quietOnes = (checks) => checks.filter((check) => check.kind === "split-quiet").map(({ split: number, quiet }) => [number, quiet.map(({ untilMs }) => untilMs !== null)]);
  race.later(5000);
  silent = true;
  race.later(14000);
  assert.deepStrictEqual(quietOnes(race.status().checks), []);
  race.later(2000);
  assert.deepStrictEqual(quietOnes(race.status().checks), [[1, [false]]], "still going on");
  assert.deepStrictEqual(race.bar().checks.map(({ kind, split: number }) => [kind, number]), [["split-quiet", 1]], "the bar is told by itself");
  assert.deepStrictEqual([race.bar().timer.level, race.bar().splits[0].level], ["live", "quiet"]);
  silent = false;
  race.later(2000);
  assert.deepStrictEqual(quietOnes(race.status().checks), [[1, [true]]]);
  toTheEnd(race);
  const [live] = race.status().checks.filter((check) => check.kind === "split-quiet");
  const { heatId } = race.status();
  race.later(10000);
  race.command("finalise");
  const read = createFinishedRaces({ raceStore, raceLogDir: () => race.logDir }).get(heatId);
  assert.deepStrictEqual(read.checks.find((check) => check.kind === "split-quiet"), live);
  assert.strictEqual(read.results.every(({ scoredLaps }) => scoredLaps === LAPS), true);
  cancelled(race);
});

test("a split timer stopped before the race was staged isn't quiet in it, live or read back", () => {
  const race = racing(staged(withFirst({ stopped: true })));
  toTheEnd(race);
  const quietOnes = (checks) => checks.filter((check) => check.kind === "split-quiet");
  assert.deepStrictEqual(quietOnes(race.status().checks), []);
  const { heatId } = race.status();
  race.later(10000);
  race.command("finalise");
  assert.deepStrictEqual(quietOnes(createFinishedRaces({ raceStore, raceLogDir: () => race.logDir }).get(heatId).checks), []);
  cancelled(race);
});

// The pilot `pilotId`'s passes of the race's first split, each as [lap, atMs].
const firstSplit = (page, pilotId) => page.splits[0].score.pilots.find((pilot) => pilot.pilotId === pilotId).passes;

test("a split changed by the race director alters that lap's sectors and nothing else, during the race and once finalised", () => {
  const race = racing(staged(SPLITS));
  toTheEnd(race);
  const without = resultsOf(race);
  const pilotId = PILOTS.find((id) => firstSplit(race.status(), id).some(({ lap }) => lap === 2));
  const pass = firstSplit(race.status(), pilotId).find(({ lap }) => lap === 2);
  const sectorsNow = (page) => page.sectors.find((entry) => entry.pilotId === pilotId && entry.lap === 2).seconds;
  const [first, second, third] = sectorsNow(race.status());

  // Moved a second later, by hand, then taken away.
  race.source.command({ kind: "change", ops: [{ op: "stop", split: 1, crossingId: pass.crossingId }, { op: "add-lap", split: 1, pilotId, atMs: pass.atMs + 1000, how: "hand" }] });
  assert.deepStrictEqual(sectorsNow(race.status()).map((seconds, idx) => Math.round((seconds - [first, second, third][idx]) * 1000)), [1000, -1000, 0]);
  const laps = race.laps()[pilotId][1];
  assert.deepStrictEqual(laps.map(Math.round), sectorsNow(race.status()).map((seconds) => Math.round(seconds * 1000)), "the overlays have it too");
  assert.deepStrictEqual(resultsOf(race), without);
  race.later(20000);
  const { heatId } = race.status();
  race.command("finalise");

  const finished = createFinishedRaces({ raceStore, raceLogDir: () => race.logDir });
  const moved = firstSplit(finished.get(heatId), pilotId).find(({ lap }) => lap === 2);
  const removed = finished.change(heatId, { ops: [{ op: "remove-lap", split: 1, handLapId: moved.handLapId }] });
  assert.deepStrictEqual(sectorsNow(removed), [null, null, third]);
  assert.deepStrictEqual(resultsOf({ status: () => removed }), without);
  const saved = savedSectors(heatId).filter((row) => row.pilotId === pilotId && row.lapNumber === 2);
  assert.deepStrictEqual(saved.map(({ timeMs }) => timeMs === null), [true, true, false], "and recorded with the lap");
  assert.deepStrictEqual(sectorsNow(finished.change(heatId, { undo: true })), [first + 1, second - 1, third].map((seconds) => Math.round(seconds * 1000) / 1000));
  cancelled(race);
});

test("a threshold sent on a split timer is the pilot's on every timer, one stopped by itself once it starts", () => {
  const race = staged(SPLITS);
  const send = (value, fields = {}) => race.source.command({ kind: "threshold", split: 2, pilotId: 601, value, ...fields });
  const now = (timerSlot = 1) => [race.status(), ...race.status().splits].map(({ thresholds }) => thresholds[timerSlot].at(-1).value);
  const { defaultThreshold, lowest, highest } = race.status().customThresholds.find(({ split: number, pilotId }) => number === 2 && pilotId === 601);
  assert.throws(() => send(lowest - 1), new RegExp(`from ${lowest} to ${highest}`), "in that timer's own range");
  assert.throws(() => send(lowest, { split: 3 }), /isn't on that timer/);
  race.source.setTimerStopped("virtual 2", true);
  send(lowest);
  assert.deepStrictEqual([now()[0], now()[2]], [400, lowest], "as low as it goes on one is as low as it goes on the others");
  race.source.setTimerStopped("virtual 2", false);
  assert.deepStrictEqual(now(), [400, 400, lowest]);
  assert.deepStrictEqual(now(2), [800, 800, defaultThreshold], "nobody else's has changed");
  cancelled(race);
});

test("a change of profile puts every timer on its levels, one stopped by itself too, and says which need measuring again", async () => {
  const sent = [];
  const fpvgate = (options) => {
    const made = fpvgateVirtual(options);
    const { setGain } = made.timer;
    made.timer.setGain = (receiver, gain) => (sent.push(gain), setGain(receiver, gain));
    return made;
  };
  const withLevel = (setup, threshold, fields = {}) => ({ ...setup, ...fields, timerSlots: setup.timerSlots.map((timerSlot) => ({ ...timerSlot, threshold })) });
  // What is saved for each timer now, by its place.
  let saved = {};
  const splits = SPLITS.map((given, idx) => ({ ...given, ...(idx === 1 && { make: fpvgate }), savedSetup: () => saved[idx + 1], onSetup: (setup) => (saved[idx + 1] = setup) }));
  const race = staged(splits, { savedTimerSetup: () => saved[0] });
  const key = "fpvgate 10.0.0.2";
  saved = { 0: VIRTUAL_SETUP, 1: VIRTUAL_SETUP, 2: blankSetup(FPVGATE_SHAPE) };
  race.source.useSavedSetups();
  const measuring = race.source.measureBackgrounds(key);
  assert.throws(() => race.source.useSavedSetups(), /Wait until the backgrounds have been measured/);
  race.later(MEASURE_MS);
  assert.strictEqual((await measuring).measureAgain, false);

  const before = saved;
  race.source.setTimerStopped("virtual 2", true);
  saved = { 0: withLevel(before[0], 600), 1: withLevel(before[1], 550), 2: withLevel(before[2], 80, { receivers: [{ gain: 45 }] }) };
  race.source.useSavedSetups();
  assert.strictEqual(race.status().state, "staged");
  assert.deepStrictEqual([race.status().thresholds[1].at(-1).value, race.status().splits[1].thresholds[1].at(-1).value, sent.at(-1)], [600, 80, 45]);
  assert.strictEqual(race.source.timerSetup(key).measureAgain, true, "its gain moves its backgrounds");
  race.source.setTimerStopped("virtual 2", false);
  assert.strictEqual(race.status().splits[0].thresholds[1].at(-1).value, 550, "the one stopped is on its new level once it starts");

  saved = before;
  race.source.useSavedSetups();
  assert.strictEqual(race.source.timerSetup(key).measureAgain, false, "back at the gain it was measured at");
  racing(race);
  assert.throws(() => race.source.useSavedSetups(), /can't change the profile while a race/);
  cancelled(race);
});

test("a re-run takes the levels saved since for its split timers too, and its log has them", () => {
  const race = staged(SPLITS);
  racing(race);
  race.command("end");
  const key = SPLITS[0].key;
  const was = race.status().splits[0].thresholds[1].at(-1).value;
  const { timerSlots, receivers } = race.source.timerSetup(key);
  race.source.saveTimerSetup({ receivers, timerSlots: timerSlots.map(({ inUse, threshold }) => ({ inUse, threshold: threshold + 100 })) }, key);
  assert.strictEqual(race.status().splits[0].thresholds[1].at(-1).value, was);
  race.command("re-run");
  assert.strictEqual(race.status().splits[0].thresholds[1].at(-1).value, was + 100);
  racing(race);
  assert.strictEqual(raceFromLog(race.log()).race.splits[0].lineup[0].threshold, was + 100);
  cancelled(race);
});

test("a change of profile that changes who sets a timer's levels waits until the race flown is finalised, changing nothing", () => {
  const automatic = blankSetup(NAETIME_SHAPE);
  const naetime = (options) => {
    const made = virtualInProcess(options);
    return { ...made, timer: { ...made.timer, setExitBelow: () => {}, setLevelsSetBy: () => {} } };
  };
  let saved = automatic;
  const race = staged([split("timer 9", "NaeTime", { make: naetime, shape: NAETIME_SHAPE, setup: automatic, savedSetup: () => saved })]);
  toTheEnd(racing(race));
  saved = { ...automatic, levelsSetBy: "race-control" };
  assert.throws(() => race.source.useSavedSetups(), /Finalise the race before/);
  assert.strictEqual(race.source.timerSetup("timer 9").levelsSetBy, "timer");
  race.later(20000);
  race.command("finalise");
  race.source.useSavedSetups();
  assert.strictEqual(race.source.timerSetup("timer 9").levelsSetBy, "race-control");
  cancelled(race);
});

test("every timer's signal goes to the pages listening, and is read back from the race's log", () => {
  const race = staged(SPLITS);
  const heard = [];
  race.source.listen((event, data) => event === "signal" && heard.push(data), () => {});
  racing(race);
  race.later(2000);
  assert.ok(heard.some(({ readings, splits }) => readings.length && splits.length === 2 && splits.every((timer) => timer.readings.length)));
  const { readings, splits } = createFinishedRaces({ raceStore, raceLogDir: () => race.logDir }).signal(race.status().heatId);
  assert.ok(readings.length);
  assert.deepStrictEqual(splits.map((timer) => [timer.split, timer.readings.length > 0]), [[1, true], [2, true]]);
  cancelled(race);
});

test("every timer's lines are in the race's log, those of a split timer marked with which", () => {
  const race = racing(staged(SPLITS));
  toTheEnd(race);
  const lines = race.log();
  const crossingsIn = (some) => some.filter((line) => line.kind === "crossing").length;
  assert.strictEqual(crossingsIn(linesOf(lines)), race.status().crossings.length);
  race.status().splits.forEach((part) => assert.strictEqual(crossingsIn(linesOf(lines, part.split)), part.crossings.length));
  assert.deepStrictEqual(lines.find((line) => line.kind === "race").race.splits.map(({ split: number, key, lineup }) => [number, key, lineup.length]), [[1, "virtual 2", 3], [2, "fpvgate 10.0.0.2", 3]]);
  cancelled(race);
});

test("a split timer's setup changes as the start/finish timer's does, each its own", async () => {
  const saved = [];
  const race = staged(withFirst({ onSetup: (setup) => saved.push(setup) }));
  const setup = race.source.timerSetup("virtual 2");
  race.source.saveTimerSetup({ ...setup, timerSlots: setup.timerSlots.map((timerSlot) => ({ ...timerSlot, threshold: 1000 })) }, "virtual 2");
  assert.strictEqual(saved.at(-1).timerSlots[0].threshold, 1000);
  assert.deepStrictEqual([race.status().state, race.status().splits[0].thresholds[1].at(-1).value, race.status().thresholds[1].at(-1).value], ["staged", 1000, 800], "the staged race starts at it");
  assert.throws(() => race.source.timerSetup("laprf 10.0.0.7"), /no such split timer/);

  const measured = race.source.measureBackgrounds("virtual 2");
  race.later(6000);
  assert.ok((await measured).timerSlots.every((timerSlot) => timerSlot.measuredAtMs !== null), "measured with the transmitters on at the start, which it doesn't see");
  cancelled(race);
});
