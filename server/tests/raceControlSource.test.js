const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { scratchStore, testEvent } = require("./testHarness");

const { run, query, raceStore } = scratchStore("race-control-source-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { createFinishedRaces } = require("../services/timing/finishedRaces");
const { readNdjson } = require("../services/timing/raceLog");
const { handDrawnFormat } = require("./formatFixture");

// Race control as the source, end to end on the real store and database: the running order's
// next race staged on its group's channels, flown by the virtual LapRF, recorded while it runs,
// its result recorded and its slot filled at Finalise, and the next race staged.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Finals', 1, 1)", { eventId: event.id });
const PILOTS = [301, 302, 303];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
// One line-up of three, run twice to 3 laps and scored on points, counted down by beeps.
raceStore.saveFormatVersion(
  event.id,
  handDrawnFormat(1, [PILOTS], { rankingMode: "race_result", raceDistance: 3, repeats: 2, combine: "points", points: [3, 2, 1], countdown: "beeps", channelsMhz: [5658, 5732, 5843, 5917] })
);

const START = Date.parse("2026-11-16T10:00:00Z");
const { source, store, clock, logDir } = scratchRaceControl(test, { raceStore, start: START });
const heats = () => query("SELECT id, roundNumber, heatInRound, runNumber, finishedAt FROM heats WHERE sessionId = 1 ORDER BY id");
const lapCounts = (heatId) => query("SELECT pilotId, COUNT(*) AS laps FROM laps WHERE heatId = @heatId GROUP BY pilotId ORDER BY pilotId", { heatId }).map((r) => [r.pilotId, r.laps]);
const later = (ms) => clock.runUntil(clock.now() + ms);
// A Race control page listening from the start: every event it was sent, in order.
const sent = [];
source.listen((event, data) => sent.push({ event, data, atMs: clock.now() }), () => sent.push({ event: "end" }));

test("at an event that doesn't check the pads, which is every event until it opts in, the race bar says nothing of who is seen", () => {
  const { source: quiet, store: quietStore, clock: quietClock } = scratchRaceControl(test, { raceStore, start: START });
  quiet.start();
  quietClock.runUntil(START + 5000);
  const { state, allSeen, checks } = quietStore.getState().raceControl;
  assert.deepStrictEqual([state, allSeen, checks], ["staged", null, []]);
  quiet.stop();
});

test("the running order's next race is staged, each seat on its timer slot and its group's channel", () => {
  // The event checks the pads from here on, for the race bar's checks below.
  raceStore.updateEvent(event.id, { checkPads: true });
  source.start();
  const status = source.raceControl();
  assert.strictEqual(status.state, "staged");
  assert.strictEqual(status.race.slotKey, "group:1:0");
  assert.deepStrictEqual(
    status.race.seats.map(({ pilotId, timerSlot, frequencyMhz, callsign }) => [pilotId, timerSlot, frequencyMhz, callsign]),
    [
      [301, 1, 5658, "Nick301"],
      [302, 2, 5732, "Nick302"],
      [303, 3, 5843, "Nick303"],
    ]
  );
  assert.deepStrictEqual(
    store.getState().pilots.map((pilot) => [pilot.name, pilot.nickname]),
    [
      ["Pilot 301", "Nick301"],
      ["Pilot 302", "Nick302"],
      ["Pilot 303", "Nick303"],
    ],
    "the line-up is on the overlays, named as our records name them"
  );
  assert.deepStrictEqual(heats(), [], "no heat until the tone");
  const { raceControl } = store.getState();
  assert.deepStrictEqual(
    [raceControl.state, raceControl.race.label, raceControl.race.roundNumber, raceControl.race.countdown, raceControl.problem],
    ["staged", status.race.label, 1, "beeps", null],
    "the race bar shows it"
  );
  assert.deepStrictEqual(raceControl.race.rulesNode, { id: "group", title: "Race" }, "and where its countdown is set");
  // The page also has the race after it, for pilots asking their channel: the line-up's second run.
  const { upNext } = status;
  assert.deepStrictEqual(
    [upNext.slotKey, upNext.roundNumber, upNext.waiting, upNext.seats.map(({ pilotId, frequencyMhz, callsign }) => [pilotId, frequencyMhz, callsign])],
    [
      "group:2:0",
      2,
      false,
      [
        [301, 5658, "Nick301"],
        [302, 5732, "Nick302"],
        [303, 5843, "Nick303"],
      ],
    ]
  );
});

test("before the start the race bar says who isn't seen on their channel yet, and how the timer is", () => {
  later(1000);
  const bar = () => store.getState().raceControl;
  assert.deepStrictEqual([bar().allSeen, bar().checks.map((check) => [check.kind, check.pilotId])], [
    false,
    [
      ["not-seen", 301],
      ["not-seen", 302],
      ["not-seen", 303],
    ],
  ]);
  // The transmitters come on 3.5 s after staging, and are judged over a second.
  later(4000);
  assert.deepStrictEqual([bar().allSeen, bar().checks], [true, []]);
  const { timer } = bar();
  assert.deepStrictEqual([timer.key, timer.name, timer.level, timer.connected, timer.passings], ["virtual", "Virtual LapRF", "live", true, 0]);
  assert.deepStrictEqual(timer.timerSlots[0], { timerSlot: 1, frequencyMhz: 5658, background: 843, threshold: 800 });
  assert.deepStrictEqual(bar().race.seats.map((seat) => seat.callsign), ["Nick301", "Nick302", "Nick303"], "for the timer's slots and the notes");
  assert.deepStrictEqual(source.raceControl().race.seats.map((seat) => seat.background), [843, 969, 908], "the page draws thresholds above them");
});

test("a race flown by the virtual LapRF is recorded as it runs, and only Finalise records its result and moves on", () => {
  later(5000); // the pilots' transmitters came on a few seconds after staging
  source.command({ kind: "start" });
  later(2000);
  assert.strictEqual(source.raceControl().state, "racing");
  assert.deepStrictEqual(
    heats().map(({ roundNumber, heatInRound, runNumber, finishedAt }) => [roundNumber, heatInRound, runNumber, finishedAt]),
    [[1, 1, 1, null]]
  );
  assert.deepStrictEqual(
    query("SELECT nodeId, lineupIndex, pilotId, frequencyMhz FROM lineup_locks JOIN lineup_channels USING (eventId, nodeId, lineupIndex) ORDER BY pilotId").map(Object.values),
    [
      ["group", 0, 301, 5658],
      ["group", 0, 302, 5732],
      ["group", 0, 303, 5843],
    ],
    "its line-up is locked from the start, on the channels it flies"
  );
  const [heat] = heats();
  // Six made-up laps of about 35 seconds each, past the third: every pilot finishes, which ends it.
  later(4 * 60000);
  const ended = source.raceControl();
  assert.deepStrictEqual([ended.state, ended.ended.by], ["ended", "all-finished"]);
  assert.deepStrictEqual(store.getState().raceControl.ended, ended.ended, "the race bar's clock stops where it ended");
  const sounds = store.getState().raceControl.sounds;
  assert.deepStrictEqual(
    sounds.map((sound) => sound.sound),
    ["beep", "beep", "tone", "done", "done", "done", "all-finished"],
    "the race bar carries its sounds, for the tab with the sound on to play"
  );
  assert.deepStrictEqual(
    sounds.filter((sound) => sound.say).map((sound) => sound.say).sort(),
    ["All pilots finished", "Nick301 done", "Nick302 done", "Nick303 done"],
    "the spoken ones with their words, each pilot by their callsign"
  );
  assert.strictEqual(new Set(sounds.map((sound) => sound.id)).size, sounds.length, "each with an id of its own");
  assert.strictEqual(sounds[2].atMs, ended.toneAtMs, "the tone at the race's start");
  assert.deepStrictEqual(lapCounts(heat.id), [
    [301, 3],
    [302, 3],
    [303, 3],
  ]);
  assert.strictEqual(query("SELECT COUNT(*) AS n FROM results WHERE heatId = @id", { id: heat.id })[0].n, 0, "no result before Finalise");
  assert.deepStrictEqual(query("SELECT slotKey FROM slot_races"), []);
  assert.strictEqual(store.getState().derived.lastRace ?? null, null, "the results board waits for Finalise");

  later(3000);
  source.command({ kind: "finalise" });
  assert.ok(heats()[0].finishedAt);
  assert.ok(store.getState().derived.lastRace, "and shows the race once it is finalised");
  assert.deepStrictEqual(
    query("SELECT pilotId, scoredLaps FROM results WHERE heatId = @id ORDER BY pilotId", { id: heat.id }).map((r) => [r.pilotId, r.scoredLaps]),
    [
      [301, 3],
      [302, 3],
      [303, 3],
    ]
  );
  assert.deepStrictEqual(query("SELECT slotKey, heatId FROM slot_races"), [{ slotKey: "group:1:0", heatId: heat.id }]);
  const next = source.raceControl();
  assert.deepStrictEqual([next.state, next.race.slotKey], ["staged", "group:2:0"]);
  assert.strictEqual(next.upNext, null, "the last race of the session has none after it");

  const logs = fs.readdirSync(logDir);
  assert.strictEqual(logs.length, 2, "one log for the race finalised, one for the race staged");
  const { lines } = readNdjson(path.join(logDir, logs.find((name) => name.endsWith("group_1_0.ndjson"))));
  assert.deepStrictEqual([lines[0].kind, lines.at(-1).kind], ["race", "finalised"]);
  assert.ok(lines.some((line) => line.kind === "crossing" && line.raw));
  assert.deepStrictEqual(next.previous, { heatId: heat.id, name: "R1" }, "the page links back to the race just finalised, named by its slot");
});

test("a Race control page listening is sent the race on every change, and the signal five times a second", () => {
  const races = sent.filter((entry) => entry.event === "race").map((entry) => entry.data);
  assert.strictEqual(races[0].state, "idle", "the race as it was when the page started listening");
  const racing = races.filter((race) => race.state === "racing");
  assert.ok(racing.length > 9, `${racing.length} changes while racing`);
  const last = racing.at(-1);
  assert.deepStrictEqual(last.race.rules, { laps: 3, timeLimitMs: null, windowMs: 30000, minLapMs: 3000 });
  assert.deepStrictEqual(last.results.map((result) => result.position).sort(), [1, 2, 3]);
  assert.ok(last.crossings.every((crossing) => crossing.peak > 1500), "each crossing with its peak");
  assert.deepStrictEqual(Object.keys(last.thresholds), ["1", "2", "3"]);

  const batches = sent.filter((entry) => entry.event === "signal");
  const gaps = batches.slice(1).map((batch, idx) => batch.atMs - batches[idx].atMs);
  assert.ok(gaps.every((gap) => gap === 200), "a batch every 200 ms");
  // The first batch started with the page listening, after the timer's first reading.
  const counts = new Set(batches.slice(1).map((batch) => batch.data.readings.length));
  assert.deepStrictEqual(counts, new Set([4]), "four readings in each, one every 50 ms");
  assert.strictEqual(batches[0].data.readings[0].length, 9, "the time, then all eight receivers' levels");
});

test("a change after Finalise goes in the race's log, and the race is scored and recorded again", () => {
  const finished = createFinishedRaces({ raceStore, raceLogDir: () => logDir, now: () => clock.now() });
  const [heat] = heats();
  const finishing = finished.get(heat.id).score.pilots.find((pilot) => pilot.pilotId === 301).passes.at(-1).crossingId;
  const total = () => query("SELECT totalTime FROM results WHERE heatId = @id AND pilotId = 301", { id: heat.id })[0].totalTime;
  const was = total();

  // Pilot 301's finishing crossing stopped: the made-up pilots fly on, so his next crossing, a
  // lap later, finishes his third lap instead.
  const changed = finished.change(heat.id, { ops: [{ op: "stop", crossingId: finishing }], by: "Robin" });
  assert.ok(total() > was + 25, `${was} became ${total()}`);
  assert.deepStrictEqual(changed.changes.map(({ by, ops }) => [by, ops]), [["Robin", [{ op: "stop", crossingId: finishing }]]]);
  const log = path.join(logDir, raceStore.raceLogOf(heat.id));
  assert.deepStrictEqual(readNdjson(log).lines.slice(-2).map((line) => line.kind), ["finalised", "change"]);
  assert.deepStrictEqual(query("SELECT slotKey, heatId FROM slot_races WHERE slotKey = 'group:1:0'"), [{ slotKey: "group:1:0", heatId: heat.id }], "still its slot");

  finished.change(heat.id, { undo: true, by: "Robin" });
  assert.strictEqual(total(), was);
  assert.throws(() => finished.change(heat.id, { ops: [{ op: "stop", crossingId: 9999 }] }), /no crossing 9999/);

  // Read back for the Race control page: the race as it showed live, and its signal from 15
  // seconds before the tone, or from its staging, 12 seconds before it here.
  const page = finished.get(heat.id);
  assert.deepStrictEqual([page.finalised, page.race.name, page.race.seats.length, page.results.length], [true, "R1", 3, 3]);
  const { readings } = finished.signal(heat.id);
  assert.ok(Math.abs(readings[0][0] - (page.toneAtMs - 12000)) <= 50, `from ${page.toneAtMs - readings[0][0]} ms before the tone`);
  assert.ok(readings.at(-1)[0] > page.ended.atMs, "to the end of the log");
});

test("a change after the race leaves it in the slot it has been moved to, or in none", () => {
  const finished = createFinishedRaces({ raceStore, raceLogDir: () => logDir, now: () => clock.now() });
  const [heat] = heats();
  const was = raceStore.placementsOf([heat.id]);
  const slotAfterChange = () => {
    finished.change(heat.id, { ops: [{ op: "stop", crossingId: 1 }], by: "Robin" });
    finished.change(heat.id, { undo: true, by: "Robin" });
    return raceStore.placementsOf([heat.id])[0].slotKey;
  };
  raceStore.placeRaces(event.id, [{ ...was[0], slotKey: "group:2:0" }]);
  assert.strictEqual(slotAfterChange(), "group:2:0");
  raceStore.takeOutOfSlot(heat.id);
  assert.strictEqual(slotAfterChange(), null);
  raceStore.placeRaces(event.id, was);
});

test("a re-run is the same race: one heat, with only the laps flown after it", () => {
  later(10000); // the pilots' transmitters come on, a few seconds after staging
  source.command({ kind: "start" });
  later(40000);
  source.command({ kind: "end" });
  later(5000);
  source.command({ kind: "re-run" });
  later(10000);
  source.command({ kind: "start" });
  later(4 * 60000 + 3000);
  source.command({ kind: "finalise" });
  const second = heats().filter((heat) => heat.roundNumber === 2);
  assert.strictEqual(second.length, 1);
  assert.deepStrictEqual(lapCounts(second[0].id), [
    [301, 3],
    [302, 3],
    [303, 3],
  ]);
  assert.deepStrictEqual(query("SELECT slotKey FROM slot_races ORDER BY slotKey").map((r) => r.slotKey), ["group:1:0", "group:2:0"]);
});

test("with the running order run out, race control says there's no race to stage", () => {
  const status = source.raceControl();
  assert.deepStrictEqual([status.state, status.race], ["idle", null]);
  assert.deepStrictEqual([source.getStatus().state, source.getStatus().lastError], ["idle", null]);
  const bar = store.getState().raceControl;
  assert.deepStrictEqual([bar.state, bar.race, bar.heatId], ["idle", null, null]);
  assert.deepStrictEqual([bar.problem, bar.nextSession], ["Finals has no races left to run.", null]);
  assert.strictEqual(status.heatId, null, "a change to the race just finalised goes to its log, not to race control");
  assert.throws(() => source.command({ kind: "start" }), /only once staged/);
  source.stop();
  assert.deepStrictEqual(sent.at(-1), { event: "end" }, "a page listening is told race control has stopped");
});
