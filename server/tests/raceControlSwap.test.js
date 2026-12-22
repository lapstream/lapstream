const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("race-control-swap-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { VIRTUAL_SETUP } = require("../services/timing/timers");
const { readNdjson } = require("../services/timing/raceLog");
const { createFinishedRaces } = require("../services/timing/finishedRaces");
const { handDrawnFormat } = require("./formatFixture");

// Swapping a timer slot (docs/design/race-control.md, "Swapping a timer slot"): one set aside on
// the Timing page is skipped at staging, seat n taking the nth timer slot in use; mid-race a pilot
// moves onto a spare, the timer re-tuned to match, their crossings counting from the spare from
// that moment; undone, the move ends there, the spare's crossings till then still theirs; and the
// race read back from its log keeps it.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Heats', 1, 1)", { eventId: event.id });
const PILOTS = [501, 502, 503];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [PILOTS], { rankingMode: "race_result", raceDistance: 3, repeats: 2, countdown: "beeps", channelsMhz: [5658, 5732, 5843] }));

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
const move = (pilotId, to) => source.command({ kind: "change", ops: [{ op: "move", pilotId, to }], by: "Robin" });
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
  assert.throws(() => move(502, 6), /once the tone has sounded/);
});

test("mid-race a pilot moves onto a spare: the spare tuned to their channel at their threshold, the timer slot left parked", () => {
  source.command({ kind: "threshold", timerSlot: 3, value: 950 });
  // The made-up pilots switch on 3.5 s after staging; one not on at the tone misses the start.
  later(5000);
  source.command({ kind: "start" });
  until(() => status().state === "racing", "the tone sounds");
  later(40000);
  const at = clock.now();
  move(502, 6);
  assert.deepStrictEqual(timerSince(at), [
    [3, null],
    [6, 5732],
    [6, 950],
  ]);
  assert.deepStrictEqual(seatOf(502).timerSlot, 6);
  assert.deepStrictEqual(
    seatOf(502).stints.map(({ timerSlot, fromMs, untilMs }) => [timerSlot, fromMs, untilMs]),
    [
      [3, null, at],
      [6, at, null],
    ]
  );
  assert.deepStrictEqual(status().race.spares, [5, 7, 8], "timer slot 3 isn't a spare once left, nor 6 once taken");
  assert.deepStrictEqual(status().thresholds[6].at(-1).value, 950);
  assert.throws(() => source.command({ kind: "threshold", timerSlot: 3, value: 900 }), /Nobody in this race is on timer slot 3/);
});

test("undone mid-race, the move ends there: the pilot back on their timer slot, and the spare's crossings till then still theirs", () => {
  const movedAt = clock.now();
  const onTimerSlot = (timerSlot) => status().crossings.filter((crossing) => crossing.timerSlot === timerSlot);
  until(() => onTimerSlot(6).length > 0, "a pass on the spare");
  const undoneAt = clock.now();
  source.command({ kind: "change", undo: true, by: "Robin" });
  assert.deepStrictEqual(timerSince(undoneAt), [
    [3, 5732],
    [3, 950],
    [6, null],
  ]);
  assert.deepStrictEqual(
    seatOf(502).stints.map(({ timerSlot, fromMs, untilMs }) => [timerSlot, fromMs, untilMs]),
    [
      [3, null, movedAt],
      [6, movedAt, undoneAt],
      [3, undoneAt, null],
    ]
  );
  assert.deepStrictEqual(status().race.spares, [5, 6, 7, 8], "timer slot 6 free again");
  const passes = () => status().score.pilots.find((scored) => scored.pilotId === 502).passes;
  const counted = (timerSlot) => passes().some((pass) => onTimerSlot(timerSlot).some((crossing) => crossing.id === pass.crossingId));
  assert.ok(counted(6), "the pass on the spare counts for them");
});

test("moved again, the pilot finishes on the new spare", () => {
  later(1000);
  move(502, 7);
  until(() => status().score.pilots.find((scored) => scored.pilotId === 502).finishedAtMs !== null, "pilot 502 finishes");
  source.command({ kind: "end" });
  const pilot = status().score.pilots.find((scored) => scored.pilotId === 502);
  assert.strictEqual(pilot.passes.length, 4, "a holeshot and three laps, each timed once");
  const onSpare = status().crossings.filter((crossing) => crossing.timerSlot === 7);
  assert.ok(onSpare.length > 0 && pilot.passes.some((pass) => onSpare.some((crossing) => crossing.id === pass.crossingId)), "the spare's crossings count for them");
  assert.throws(() => move(503, 8), /only while the race is racing/);
});

// The race ended, run again and flown until pilot 502 has crossed the line.
const flyAgain = () => {
  source.command({ kind: "re-run" });
  const at = { seat: seatOf(502).timerSlot, seen: null };
  // The made-up pilots fly on after the race: back on the pads by now, whatever they had left.
  later(5 * 60000);
  at.seen = !status().checks.some((check) => check.kind === "not-seen" && check.pilotId === 502);
  source.command({ kind: "start" });
  until(() => status().state === "racing", "the tone sounds");
  later(60000);
  const { passes } = status().score.pilots.find((scored) => scored.pilotId === 502);
  return { ...at, passes: passes.length };
};

test("run again, the pilot stays on the spare they were moved to, and is timed there, until the move is undone", () => {
  const again = flyAgain();
  assert.deepStrictEqual([again.seat, again.seen], [7, true]);
  assert.ok(again.passes > 0, "timed on the spare");
  assert.deepStrictEqual(status().changes.map(({ by, ops }) => [by, ops.map((op) => op.op)]), [["Robin", ["move"]]], "nothing else of the first attempt's");

  source.command({ kind: "end" });
  source.command({ kind: "change", undo: true, by: "Robin" });
  const back = flyAgain();
  assert.deepStrictEqual([back.seat, back.seen], [3, true]);
  assert.ok(back.passes > 0, "timed on the timer slot they were moved back to, though the race had ended");
  assert.deepStrictEqual(status().changes, []);

  move(502, 7);
  source.command({ kind: "end" });
});

test("finalised and read back from its log, the race keeps the move", () => {
  later(5000);
  const live = status();
  source.command({ kind: "finalise" });
  const finished = createFinishedRaces({ raceStore, raceLogDir: () => logDir, now: () => clock.now() });
  const read = finished.get(live.heatId);
  assert.deepStrictEqual(read.score.pilots, live.score.pilots);
  assert.deepStrictEqual(
    read.race.seats.map((seat) => seat.timerSlot),
    [1, 7, 4]
  );
  assert.throws(() => finished.change(live.heatId, { ops: [{ op: "move", pilotId: 501, to: 5 }] }), /only while the race is racing/);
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
  source.command({ kind: "start" });
  until(() => status().state === "racing", "the tone sounds");
  assert.throws(() => move(501, 5), /There's no spare timer slot/);
});
