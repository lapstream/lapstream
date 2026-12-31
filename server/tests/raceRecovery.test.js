const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, query, raceStore } = scratchStore("race-recovery-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { servedVirtualLaprf, settle, START } = require("./virtualLaprfFixture");
const { createLaprfDriver } = require("../services/laprf/driver");
const { readRaceLog } = require("../services/timing/raceLog");
const { handDrawnFormat } = require("./formatFixture");

// A race picked back up after race control stopped in the middle of it: the server crashed, or
// Stop was clicked. A crash here is a source left as it was with its clock never moved again, and
// another started on the same database and race logs.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Finals', 1, 1)", { eventId: event.id });
const PILOTS = [501, 502];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
const CHANNELS = [5658, 5843];
const TIMED = { rankingMode: "consecutive", raceDistance: null, scoringLaps: 3, repeats: 3, timeLimitSeconds: 120, windowSeconds: 30, countdown: "beeps", channelsMhz: CHANNELS };
const TONE_AFTER_MS = 2000;
const CLOSES_AFTER_MS = (TIMED.timeLimitSeconds + TIMED.windowSeconds) * 1000;

const noHeats = () => heats().forEach(({ id }) => raceStore.deleteHeat(id));
const heats = () => query("SELECT id, raceLog, startedAt, finishedAt FROM heats ORDER BY id");

// Race control on a format of its own, its first race staged for 10 seconds and then started.
// `after(downMs)` is race control started again on the same logs that long after, the first left
// where it was.
function started(t, rules = TIMED) {
  noHeats();
  raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [PILOTS], rules));
  const first = scratchRaceControl(t, { raceStore, start: START });
  const on = ({ source, store, clock }) => ({ source, store, clock, status: () => source.raceControl(), later: (ms) => clock.runUntil(clock.now() + ms), command: (kind) => source.command({ kind }) });
  const race = on(first);
  race.source.start();
  race.later(10000);
  race.command("start");
  const after = (downMs, options = {}) => {
    const again = on(scratchRaceControl(t, { raceStore, start: race.clock.now() + downMs, customs: first.customs, raceLogDir: () => first.logDir, ...options }));
    again.source.start();
    return again;
  };
  const logLines = () => readRaceLog(path.join(first.logDir, heats()[0].raceLog)).lines;
  return { ...race, after, logDir: first.logDir, logLines };
}

const passesOf = (status) => Object.fromEntries(status.score.pilots.map((pilot) => [pilot.pilotId, pilot.passes.map((pass) => pass.atMs)]));

test("racing, with time left: the race carries on in the same heat with its laps, and takes new ones", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 70000);
  const was = race.status();
  const again = race.after(5000);
  const now = again.status();
  assert.deepStrictEqual([now.state, now.raceId, now.toneAtMs, now.heatId], ["racing", was.raceId, was.toneAtMs, was.heatId]);
  assert.deepStrictEqual(passesOf(now), passesOf(was), "every lap flown is still there");
  const { session } = again.store.getState();
  assert.deepStrictEqual([session.inProgress, session.heatDbId], [true, was.heatId], "and it is on the overlays");
  assert.deepStrictEqual(again.store.getState().raceControl.sounds, [], "nothing is played late");

  again.later(was.toneAtMs + CLOSES_AFTER_MS - again.clock.now());
  const over = again.status();
  assert.strictEqual(over.state, "ended");
  assert.strictEqual(again.store.getState().raceControl.sounds.find(({ sound }) => sound === "time").atMs, was.toneAtMs + TIMED.timeLimitSeconds * 1000, "the time limit is where it was");
  assert.ok(over.score.pilots[0].passes.length > was.score.pilots[0].passes.length, "the pilots flew on");
  assert.strictEqual(over.lapsMayBeMissing, true, "the virtual timer went with the server, so it says laps may be missing");
  assert.strictEqual(heats().length, 1);

  again.later(20000);
  again.command("finalise");
  assert.ok(heats()[0].finishedAt);
  assert.deepStrictEqual([again.status().state, again.status().race.slotKey === was.race.slotKey], ["staged", false], "and the next is staged");
});

test("racing, with its time run out meanwhile: it ended when its window closed, waiting for Finalise", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 70000);
  const was = race.status();
  const again = race.after(10 * 60000);
  const now = again.status();
  assert.deepStrictEqual([now.state, now.ended], ["ended", { by: "window", atMs: was.toneAtMs + CLOSES_AFTER_MS }]);
  assert.deepStrictEqual(passesOf(now), passesOf(was));
  assert.deepStrictEqual([now.lapsMayBeMissing, now.finaliseFromMs > again.clock.now()], [true, true], "the timer is given time to come back with what it held");
  again.later(20000);
  again.command("finalise");
  assert.ok(heats()[0].finishedAt);
});

test("ended and not finalised: still waiting for Finalise, with nothing said to be missing", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 100000);
  race.command("end");
  race.later(10000);
  const was = race.status();
  const again = race.after(60000);
  const now = again.status();
  assert.deepStrictEqual([now.state, now.ended, passesOf(now)], ["ended", was.ended, passesOf(was)]);
  assert.strictEqual(now.lapsMayBeMissing, false);
  again.command("finalise");
  assert.ok(heats()[0].finishedAt);
});

test("counting down: the race is ready to start again, from its staging", (t) => {
  const race = started(t);
  race.later(1000);
  assert.strictEqual(race.status().state, "armed");
  const again = race.after(5000);
  assert.deepStrictEqual([again.status().state, again.status().race.slotKey, heats()], ["staged", "group:1:0", []]);
});

test("counting down to a re-run: the same race is ready to start again, in the heat it has", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 20000);
  race.command("end");
  race.command("re-run");
  race.command("start");
  race.later(1000);
  const again = race.after(5000);
  const { state, attempt, raceId, heatId } = again.status();
  assert.deepStrictEqual([state, attempt, raceId, heatId], ["staged", 2, race.status().raceId, heats()[0].id]);
  again.later(10000);
  again.command("start");
  again.later(TONE_AFTER_MS + 1000);
  assert.deepStrictEqual([again.status().state, heats().length, Date.parse(heats()[0].startedAt)], ["racing", 1, again.status().toneAtMs]);
});

test("stopped and started again: the race director's changes, a pilot's move and the thresholds set are kept", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 1000);
  race.command("end");
  race.command("re-run");
  race.source.command({ kind: "seat", pilotId: 502, timerSlot: 5 });
  race.command("start");
  race.later(TONE_AFTER_MS + 60000);
  race.source.command({ kind: "threshold", pilotId: 501, value: 950 });
  race.source.command({ kind: "change", ops: [{ op: "add-lap", pilotId: 502, atMs: race.clock.now() - 1000, how: "hand" }], by: "race director" });
  const was = race.status();
  race.source.stop();
  const again = race.after(3000);
  const now = again.status();
  assert.strictEqual(now.state, "racing");
  assert.deepStrictEqual([now.changes.length, now.changes], [1, was.changes]);
  assert.deepStrictEqual(now.race.seats.map((seat) => seat.timerSlot), [1, 5]);
  assert.deepStrictEqual([1, 5].map((timerSlot) => now.thresholds[timerSlot].at(-1).value), [950, was.thresholds[5].at(-1).value]);
  const told = race.logLines().slice(race.logLines().findIndex((line) => line.kind === "resumed"));
  assert.deepStrictEqual(
    told.filter((line) => line.command === "frequency" && line.mhz !== null).map((line) => [line.timerSlot, line.mhz]),
    [
      [1, 5658],
      [5, 5843],
    ],
    "the timer is tuned to where the pilots are now"
  );
});

test("a race already finished by some isn't announced again", (t) => {
  const race = started(t, { ...TIMED, rankingMode: "race_result", raceDistance: 2, scoringLaps: undefined, timeLimitSeconds: null });
  const done = (lines) => lines.filter((line) => line.kind === "sound" && line.sound === "done").map((line) => line.pilotId);
  const finished = () => race.status().score?.pilots.some((pilot) => pilot.finishedAtMs !== null);
  for (let waited = 0; !finished() && waited < 200; waited += 1) race.later(1000);
  assert.strictEqual(race.status().state, "racing", "one has finished and the other hasn't");
  const again = race.after(2000);
  again.later(5000);
  assert.strictEqual(done(race.logLines()).length, 1);
});

test("a race logged before timers had names is picked up on the timer that was at its address", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 40000);
  const again = race.after(1000, { timerKey: "timer 1", timerKeyInOldLogs: "virtual" });
  assert.strictEqual(again.status().raceId, race.status().raceId);
});

test("a race run on another timer, or no longer next in its session, isn't picked up: the next is staged", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 40000);
  const raced = race.status().raceId;
  assert.notStrictEqual(race.after(1000, { timerKey: "laprf 10.0.0.5" }).status().raceId, raced);
  raceStore.saveFormatVersion(event.id, handDrawnFormat(2, [PILOTS], TIMED));
  const again = race.after(2000);
  assert.notStrictEqual(again.status().raceId, raced);
});

test("a race log that can't be read doesn't stop race control: the race is staged afresh", (t) => {
  const race = started(t);
  race.later(TONE_AFTER_MS + 40000);
  fs.rmSync(path.join(race.logDir, heats()[0].raceLog));
  t.mock.method(console, "error", () => {});
  const again = race.after(1000);
  assert.deepStrictEqual([again.status().state, again.status().race.slotKey], ["staged", "group:1:0"]);
  assert.match(console.error.mock.calls[0].arguments[0], /can't be read/);
});

test("a timer that went on timing while race control was down sends the passings it missed, each once and at its own time", async (t) => {
  noHeats();
  raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [PILOTS], TIMED));
  const { clock, pilots, address } = await servedVirtualLaprf(t);
  const later = async (ms, stepMs = 250) => {
    for (let done = 0; done < ms; done += stepMs) {
      clock.runUntil(clock.now() + stepMs);
      await settle();
    }
  };
  // Race control on `clock` with a LapRF at `address`, whose driver can be cut off as a crash would.
  const onTheTimer = (options) => {
    let driver;
    const made = scratchRaceControl(t, {
      raceStore,
      clock,
      ...options,
      makeTimer({ clock: on, onLine }) {
        driver = createLaprfDriver({ clock: on, onLine: (line) => driver.cut || onLine(line) });
        driver.connect({ host: address.address, port: address.port });
        return { timer: driver, pilots: null };
      },
    });
    t.after(() => driver.close());
    return { ...made, status: () => made.source.raceControl(), crash() {
      driver.cut = true;
      driver.close();
    } };
  };
  const first = onTheTimer({});
  first.source.start();
  pilots.stage(CHANNELS);
  await later(10000);
  first.source.command({ kind: "start" });
  await later(TONE_AFTER_MS);
  pilots.fly();
  await later(60000, 1000);
  const was = passesOf(first.status());
  first.crash();
  await later(45000, 1000);

  const again = onTheTimer({ raceLogDir: () => first.logDir });
  again.source.start();
  assert.deepStrictEqual(passesOf(again.status()), was);
  await later(10000);
  const { score, lapsMayBeMissing, timerStoppedTiming } = again.status();
  assert.strictEqual(timerStoppedTiming, false);
  for (const pilot of score.pilots) {
    const times = pilot.passes.map((pass) => pass.atMs);
    assert.ok(times.length > was[pilot.pilotId].length, "the laps flown meanwhile are in");
    const laps = times.slice(1).map((atMs, idx) => atMs - times[idx]);
    assert.ok(Math.max(...laps) < 1.3 * Math.min(...laps), `and none is missing or doubled: ${laps}`);
  }
  assert.strictEqual(lapsMayBeMissing, false);
});
