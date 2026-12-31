const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("race-control-move-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { VIRTUAL_SETUP } = require("../services/timing/timers");
const { readNdjson } = require("../services/timing/raceLog");
const { createFinishedRaces } = require("../services/timing/finishedRaces");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

// Moving a pilot to a spare timer slot (docs/design/race-control.md, "Moving a pilot to a spare
// timer slot"): one set aside on the Timing page is skipped at staging, seat n taking the nth timer
// slot in use; before the start a pilot moves onto a spare, the timer tuned to match, and is timed
// there in that race and its re-runs; once it has started nobody moves; and the race read back from
// its log has them where they flew.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Heats', 1, 1)", { eventId: event.id });
const PILOTS = [501, 502, 503];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
saveFormat(raceStore, event.id, handDrawnFormat(1, [PILOTS], { rankingMode: "race_result", raceDistance: 3, repeats: 2, countdown: "beeps", channelsMhz: [5658, 5732, 5843] }));

raceStore.updateEvent(event.id, { checkPads: true });

const START = Date.parse("2026-11-22T10:00:00Z");
// Timer slot 2 set aside, as one giving trouble would be.
const setAside = { ...VIRTUAL_SETUP, timerSlots: VIRTUAL_SETUP.timerSlots.map((timerSlot, idx) => ({ ...timerSlot, inUse: idx !== 1 })) };
const { source, clock, logDir } = scratchRaceControl(test, { raceStore, start: START, timerSetup: setAside });
const later = (ms) => clock.runUntil(clock.now() + ms);
// Moves the clock on a second at a time until `done()`, failing as `what` after 5 minutes.
const until = (done, what) => {
  for (let seconds = 0; seconds < 300 && !done(); seconds += 1) later(1000);
  assert.ok(done(), what);
};
const status = () => source.raceControl();
const seatOf = (pilotId) => status().race.seats.find((seat) => seat.pilotId === pilotId);
const move = (pilotId, timerSlot) => source.command({ kind: "seat", pilotId, timerSlot });
const timerSlots = () => status().race.seats.map((seat) => seat.timerSlot);
// The timer commands race control logged since `from`, as [timer slot, what].
const timerSince = (from) =>
  readNdjson(path.join(logDir, `${status().raceId}.ndjson`))
    .lines.filter((line) => line.kind === "timer" && line.atMs >= from)
    .map(({ command, timerSlot, mhz, value }) => [timerSlot, command === "threshold" ? value : mhz]);

test("seats skip a timer slot set aside, and every other timer slot in use without a seat is a spare", () => {
  source.start();
  assert.deepStrictEqual(
    status().race.seats.map(({ pilotId, timerSlot }) => [pilotId, timerSlot]),
    [
      [501, 1],
      [502, 3],
      [503, 4],
    ]
  );
  assert.deepStrictEqual(status().race.spares, [5, 6, 7, 8]);
  assert.deepStrictEqual(timerSince(START).slice(0, 5), [2, 5, 6, 7, 8].map((timerSlot) => [timerSlot, null]), "every timer slot without a seat parked, timer slot 2 too");
});

test("before the start a pilot moves onto a spare: it is tuned to their channel at its own threshold, and the one left is parked and spare", () => {
  const at = clock.now();
  move(502, 6);
  assert.deepStrictEqual(timerSince(at).slice(-3), [
    [3, null],
    [6, 5732],
    [6, 800],
  ]);
  assert.deepStrictEqual([seatOf(502).timerSlot, seatOf(502).movedFrom, seatOf(501).movedFrom], [6, 3, null]);
  assert.deepStrictEqual(status().race.spares, [3, 5, 7, 8]);
  source.command({ kind: "threshold", pilotId: 502, value: 640 });
  assert.strictEqual(status().thresholds[6].at(-1).value, 640);

  move(502, 3);
  assert.deepStrictEqual([seatOf(502).timerSlot, seatOf(502).movedFrom], [3, null], "back where they were staged");
  assert.strictEqual(status().thresholds[3].at(-1).value, 640, "a custom threshold goes with the pilot, not the timer slot");
  source.command({ kind: "threshold", pilotId: 502, value: 800 });

  assert.throws(() => move(502, 1), /Timer slot 1 isn't a spare: the spares are 5, 6, 7, 8/);
  assert.throws(() => move(502, 2), /Timer slot 2 isn't a spare/, "one set aside isn't offered");
  assert.throws(() => move(999, 5), /Pilot 999 isn't in this race/);
});

test("a race staged again, as its settings changed, keeps the pilot where they were moved, unless that timer slot has gone from use", () => {
  move(502, 6);
  const setup = source.timerSetup();
  const edited = (change) => ({ timerSlots: setup.timerSlots.map(({ inUse, threshold }, idx) => ({ inUse, threshold, ...change(idx + 1) })), receivers: setup.receivers });
  source.saveTimerSetup(edited((timerSlot) => (timerSlot === 6 ? { threshold: 950 } : {})));
  assert.deepStrictEqual([timerSlots(), status().thresholds[6].at(-1).value], [[1, 6, 4], 950]);
  source.saveTimerSetup(edited((timerSlot) => (timerSlot === 6 ? { inUse: false } : {})));
  assert.deepStrictEqual(timerSlots(), [1, 3, 4]);
  source.saveTimerSetup(edited(() => ({})));
});

// The race flown from staged until every pilot has finished, then ended.
const fly = () => {
  // The made-up pilots switch on 3.5 s after staging, or fly on after a race: on the pads by now.
  later(5 * 60000);
  const seen = !status().checks.some((check) => check.kind === "not-seen");
  source.command({ kind: "start" });
  until(() => status().state === "racing", "the tone sounds");
  until(() => status().state === "ended", "every pilot finishes");
  const { passes } = status().score.pilots.find((scored) => scored.pilotId === 502);
  const crossings = new Map(status().crossings.map((crossing) => [crossing.id, crossing.timerSlot]));
  return { seen, passes: passes.length, on: [...new Set(passes.map((pass) => crossings.get(pass.crossingId)))] };
};

test("moved, the pilot is seen and timed on the spare, and nobody moves from the start until a re-run", () => {
  move(502, 6);
  later(5000);
  source.command({ kind: "start" });
  assert.throws(() => move(502, 7), /only before the start, not while a race is armed/);
  until(() => status().state === "racing", "the tone sounds");
  assert.throws(() => move(502, 7), /only before the start, not while a race is racing/);
  source.command({ kind: "end" });
  assert.throws(() => move(502, 7), /only before the start, not while a race is ended/);

  source.command({ kind: "re-run" });
  assert.strictEqual(seatOf(502).timerSlot, 6, "kept for the re-run");
  assert.deepStrictEqual(fly(), { seen: true, passes: 4, on: [6] }, "a holeshot and three laps");
});

test("moved again for a re-run, the pilot is timed there, and the race read back from its log has them there", () => {
  source.command({ kind: "re-run" });
  move(502, 7);
  assert.deepStrictEqual(fly(), { seen: true, passes: 4, on: [7] });
  later(5000);
  const live = status();
  source.command({ kind: "finalise" });
  const finished = createFinishedRaces({ raceStore, raceLogDir: () => logDir, now: () => clock.now() });
  const read = finished.get(live.heatId);
  assert.deepStrictEqual(read.score.pilots, live.score.pilots);
  assert.deepStrictEqual(read.race.seats.map((seat) => [seat.timerSlot, seat.movedFrom]), [[1, null], [7, 3], [4, null]]);
  assert.deepStrictEqual(timerSlots(), [1, 3, 4], "the next race is staged on the usual timer slots");
});

test("a setup leaving the staged race a seat with no timer slot in use is refused, keeping the old", () => {
  assert.strictEqual(status().state, "staged", "the second race");
  const setup = source.timerSetup();
  const edit = { timerSlots: setup.timerSlots.map(({ threshold }, idx) => ({ inUse: idx < 2, threshold })), receivers: setup.receivers };
  assert.throws(() => source.saveTimerSetup(edit), (error) => error.status === 409 && /seat 3 has no timer slot: only 2 of the timer's are in use/.test(error.message));
  assert.deepStrictEqual(
    source.timerSetup().timerSlots.map((timerSlot) => timerSlot.inUse),
    setAside.timerSlots.map((timerSlot) => timerSlot.inUse)
  );
  assert.deepStrictEqual(
    status().race.seats.map((seat) => seat.timerSlot),
    [1, 3, 4],
    "still staged as it was"
  );
});

test("every timer slot out of use but the ones seated: no spare, and moving is refused saying so", () => {
  const setup = source.timerSetup();
  source.saveTimerSetup({ timerSlots: setup.timerSlots.map(({ threshold }, idx) => ({ inUse: [0, 2, 3].includes(idx), threshold })), receivers: setup.receivers });
  assert.deepStrictEqual(status().race.spares, []);
  assert.throws(() => move(501, 5), /There's no spare timer slot/);
});
