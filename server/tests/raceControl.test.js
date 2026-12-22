const test = require("node:test");
const assert = require("node:assert");
const { makeUpRace } = require("../services/timing/madeUpRace");
const { playCapture } = require("../services/timing/playback");
const { createRaceControl } = require("../services/timing/raceControl");
const { LATE_MS } = require("../services/timing/lateLaps");
const { LAPRF_SHAPE, thresholdsOf } = require("../services/timing/timerSetup");
const { TONE, at, QUALIFYING, FINAL, TROUBLES, truthPasses } = require("./madeUpRaceFixture");

// Race control run against made-up races played back on the same clock, with the race
// director's commands at given times: the sounds it plays, its states, what it tells the timer,
// what goes in the log and the race it hands over. The rules themselves are raceSituations.test.js's.

// A race control with the made-up race from `options` played into it, staged as soon as playback
// starts with `rules`, and the race director's `commands` ({ atMs, kind, ... }) at their times. With
// the beeps countdown, Start at `startAtMs` sounds the tone 2 seconds later. Returns what came out.
function run(options, { rules, commands }) {
  const race = makeUpRace({ seed: 1, ...options });
  const messages = [];
  const log = [];
  const sent = [];
  const out = { race, messages, log, sent, errors: [] };
  const timer = {
    timerSlots: 8,
    setFrequency: (timerSlot, mhz) => sent.push(["frequency", timerSlot, mhz]),
    setThreshold: (timerSlot, value) => sent.push(["threshold", timerSlot, value]),
    start: () => sent.push(["start"]),
    stop: () => sent.push(["stop"]),
  };
  let control = null;
  const { clock } = playCapture(race.capture, { onLine: (line) => control.line(line) });
  control = createRaceControl({
    clock,
    timer,
    thresholdRange: thresholdsOf(LAPRF_SHAPE),
    timerHearing: () => ({ level: "live", lastHeardAtMs: clock.now(), silence: null, missing: 0, missedAtMs: null, notTiming: [] }),
    openLog: (id) => ({ write: (line) => log.push({ id, ...line }), close: () => log.push({ id, closed: true }) }),
    onMessage: (message) => messages.push({ atMs: clock.now(), ...message }),
  });
  const lineup = options.pilots.map(({ pilotId, timerSlot }) => ({ pilotId, timerSlot, frequencyMhz: 5658 + timerSlot, threshold: 800 }));
  control.command({ kind: "stage", race: { id: "r1", label: "Final", lineup, rules, countdown: "beeps" } });
  for (const { atMs, ...message } of commands) {
    const { kind } = message;
    clock.schedule(() => {
      try {
        control.command(message);
      } catch (error) {
        out.errors.push({ kind, atMs, message: error.message });
      }
    }, atMs - clock.now());
  }
  clock.runUntil(Infinity);
  return { ...out, control };
}

const sounds = (out) => out.messages.filter((m) => m.kind === "sound").map((m) => (m.pilotId ? `${m.sound} ${m.pilotId}` : m.sound));
const soundAt = (out, name) => out.messages.find((m) => m.kind === "sound" && m.sound === name)?.atMs;
const finalised = (out) => out.messages.find((m) => m.kind === "finalised")?.status;
const passTimes = (status, pilotId) => status.score.pilots.find((p) => p.pilotId === pilotId).passes.map((p) => p.atMs);
const near = (actual, expected) => actual.length === expected.length && actual.every((ms, idx) => Math.abs(ms - expected[idx]) < 1);

test("a race to 3 laps: the countdown, each pilot done, and the race over once they all are", () => {
  const out = run(
    {
      pilots: [
        { pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [22000, 23000, 23000] },
        { pilotId: 4, timerSlot: 4, holeshotMs: 3000, laps: [34000, 34000, 34000] },
      ],
    },
    { rules: FINAL, commands: [{ atMs: TONE - 2000, kind: "start" }, { atMs: at(2, 0), kind: "finalise" }] }
  );
  assert.deepStrictEqual(out.errors, []);
  assert.deepStrictEqual(sounds(out), ["beep", "beep", "tone", "done 1", "done 4", "all-finished"]);
  assert.strictEqual(soundAt(out, "tone"), TONE);
  // A's finish crossed at 1:10 and D's at 1:45; each is heard when the timer reports it.
  assert.ok(soundAt(out, "all-finished") > at(1, 45) && soundAt(out, "all-finished") < at(1, 47));
  const status = finalised(out);
  assert.strictEqual(status.ended.by, "all-finished");
  assert.strictEqual(status.endedAtMs, null, "nobody pressed End Race");
  assert.ok(near(passTimes(status, 1), truthPasses(out.race.truth, 1)));
  assert.ok(near(passTimes(status, 4), truthPasses(out.race.truth, 4)));
  assert.strictEqual(out.control.status().state, "idle");
  assert.deepStrictEqual(out.sent, [
    ...[2, 3, 5, 6, 7, 8].map((timerSlot) => ["frequency", timerSlot, null]),
    ["frequency", 1, 5659],
    ["threshold", 1, 800],
    ["frequency", 4, 5662],
    ["threshold", 4, 800],
    ["start"],
    ["stop"],
  ]);
});

test("qualifying: the tone at 2:00, the warning at 2:20 and the end at 2:30, with A done on the lap in the window", () => {
  const out = run(
    {
      pilots: [
        { pilotId: 1, timerSlot: 1, holeshotMs: 3000, laps: [27000, 27000, 27000, 28000, 32000] },
        { pilotId: 2, timerSlot: 4, holeshotMs: 4000, laps: [30000, 30000, 30000] },
      ],
    },
    { rules: QUALIFYING, commands: [{ atMs: TONE - 2000, kind: "start" }, { atMs: at(2, 40), kind: "finalise" }] }
  );
  assert.deepStrictEqual(out.errors, []);
  assert.deepStrictEqual(sounds(out), ["beep", "beep", "tone", "time", "warning", "done 1", "end"]);
  assert.strictEqual(soundAt(out, "time"), at(2, 0));
  assert.strictEqual(soundAt(out, "warning"), at(2, 20));
  assert.strictEqual(soundAt(out, "end"), at(2, 30));
  const status = finalised(out);
  assert.strictEqual(status.ended.by, "window");
  assert.strictEqual(passTimes(status, 1).length, 6);
  assert.strictEqual(passTimes(status, 2).length, 4);
});

test("End Race stands, and a passing crossed before it but reported after it still counts", () => {
  const out = run(
    {
      pilots: [{ pilotId: 1, timerSlot: 1, holeshotMs: 3000, laps: [27000, 27000, 27000, 28000, 32000] }],
      // Every passing reported 2 seconds late: A's 2:24 arrives after End Race at 2:25.
      timer: { reportAfterMs: [2000, 2000] },
    },
    {
      rules: QUALIFYING,
      commands: [
        { atMs: TONE - 2000, kind: "start" },
        { atMs: at(2, 25), kind: "end" },
        { atMs: at(2, 25) + LATE_MS - 1, kind: "finalise" },
        { atMs: at(2, 25) + LATE_MS, kind: "finalise" },
      ],
    }
  );
  assert.deepStrictEqual(out.errors, [{ kind: "finalise", atMs: at(2, 25) + LATE_MS - 1, message: "Still waiting for passings the timer reports late" }]);
  // No "done" for A: their finish is heard after the race has ended.
  assert.deepStrictEqual(sounds(out), ["beep", "beep", "tone", "time", "warning", "end"]);
  const status = finalised(out);
  assert.strictEqual(status.ended.by, "end-race");
  assert.strictEqual(status.endedAtMs, at(2, 25));
  assert.ok(near(passTimes(status, 1), truthPasses(out.race.truth, 1)), "the 2:24 lap counts");
});

test("a false start during the countdown: no tone, nothing to finalise, and the re-run is the race", () => {
  const rerunToneMs = at(1, 0);
  const out = run(
    { pilots: [{ pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000, 30000, 30000] }], script: [{ atMs: rerunToneMs, action: "start" }] },
    {
      rules: FINAL,
      commands: [
        { atMs: TONE - 2000, kind: "start" },
        { atMs: TONE - 500, kind: "end" },
        { atMs: TONE + 5000, kind: "finalise" },
        { atMs: TONE + 10000, kind: "re-run" },
        { atMs: rerunToneMs - 2000, kind: "start" },
        { atMs: at(3, 0), kind: "finalise" },
      ],
    }
  );
  assert.deepStrictEqual(
    out.errors.map((e) => e.message),
    ["The race was ended before the tone, so there's nothing to finalise: run it again"]
  );
  assert.deepStrictEqual(sounds(out), ["beep", "beep", "end", "beep", "beep", "tone", "done 1", "all-finished"]);
  assert.strictEqual(soundAt(out, "tone"), rerunToneMs);
  const status = finalised(out);
  assert.strictEqual(status.attempt, 2);
  assert.ok(near(passTimes(status, 1), truthPasses(out.race.truth, 1)));
});

test("a restart after laps: the laps flown before End Race count for nothing in the re-run", () => {
  const rerunToneMs = at(3, 0);
  const out = run(
    {
      pilots: [{ pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000, 30000, 30000] }],
      script: [
        { atMs: TONE, action: "start" },
        { atMs: at(1, 10), action: "stop" },
        { atMs: rerunToneMs, action: "start" },
      ],
    },
    {
      rules: FINAL,
      commands: [
        { atMs: TONE - 2000, kind: "start" },
        { atMs: at(1, 10), kind: "end" },
        { atMs: at(1, 30), kind: "re-run" },
        { atMs: rerunToneMs - 2000, kind: "start" },
        { atMs: at(5, 0), kind: "finalise" },
      ],
    }
  );
  assert.deepStrictEqual(out.errors, []);
  const status = finalised(out);
  assert.ok(near(passTimes(status, 1), truthPasses(out.race.truth, 1, 2)));
  const firstAttempt = out.race.truth.passings.filter((p) => p.flight === 1).length;
  assert.strictEqual(status.score.crossings.filter((c) => c.status === "before-start").length, firstAttempt);
});

test("the log has the race, its seats, every line from the timer as it came, and race control's own lines", () => {
  const out = run(
    { pilots: [{ pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000] }] },
    { rules: { ...FINAL, laps: 1 }, commands: [{ atMs: TONE - 2000, kind: "start" }, { atMs: at(1, 0), kind: "finalise" }] }
  );
  const kinds = out.log.map((line) => line.kind ?? "closed");
  // The timer: seven timer slots out of use, and timer slot 1's channel and threshold.
  assert.deepStrictEqual(kinds.slice(0, 12), ["race", "seat", ...Array(9).fill("timer"), "state"]);
  assert.strictEqual(out.log[0].race.label, "Final");
  assert.ok(out.log.every((line) => line.id === "r1"));
  assert.ok(out.log.filter((line) => line.kind === "crossing").every((line) => line.raw), "the timer's bytes kept");
  assert.ok(out.log.some((line) => line.kind === "signal"));
  assert.deepStrictEqual(
    out.log.filter((line) => line.kind === "state").map((line) => line.state),
    ["staged", "armed", "racing", "ended"]
  );
  assert.deepStrictEqual(kinds.slice(-2), ["finalised", "closed"]);
  assert.ok(out.log.every((line, idx) => idx === 0 || line.closed || line.atMs >= out.log[idx - 1].atMs), "in time order");
});

test("a command that doesn't apply now is refused, saying why", () => {
  const out = run(
    { pilots: [{ pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000] }] },
    {
      rules: { ...FINAL, laps: 1 },
      commands: [
        { atMs: TONE - 4000, kind: "finalise" },
        { atMs: TONE - 3000, kind: "re-run" },
        { atMs: TONE - 2000, kind: "start" },
        { atMs: TONE - 1000, kind: "start" },
        { atMs: TONE + 1000, kind: "stage" },
      ],
    }
  );
  assert.deepStrictEqual(
    out.errors.map((e) => e.message),
    [
      "Only a race that has ended can be finalised, not one staged",
      "Only a race that has ended can be run again, not one staged",
      "A race can be started only once staged, not while armed",
      "A race can't be staged while one is racing",
    ]
  );
});

test("the race director's changes, during the race and after End Race, give the laps flown", () => {
  // Pilot 1's lap 2 bleeds onto pilot 3's timer slot mid-lap, pilot 2 goes over the top on lap 3,
  // pilot 3's transmitter dies on lap 4, and pilot 4 crosses twice on lap 1.
  const options = {
    pilots: [
      { pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000, 30000, 30000, 30000, 30000] },
      { pilotId: 2, timerSlot: 4, holeshotMs: 2500, laps: [31000, 31000, 31000, 31000, 31000] },
      { pilotId: 3, timerSlot: 6, holeshotMs: 4000, laps: [45000, 31000, 31000, 31000, 31000] },
      { pilotId: 4, timerSlot: 8, holeshotMs: 3000, laps: [32000, 32000, 32000, 32000, 32000] },
    ],
    troubles: TROUBLES,
  };
  const { truth } = makeUpRace({ seed: 1, ...options });
  const bleed = truth.passings.find((p) => p.what === "bleed").number;
  const lap1 = truth.passings.find((p) => p.pilotId === 1 && p.pass === 1).number;
  const unseen = truth.passes.filter((p) => !p.seen);
  const out = run(options, {
    rules: { laps: 5, timeLimitMs: null, windowMs: 0, minLapMs: 5000 },
    commands: [
      { atMs: TONE - 2000, kind: "start" },
      { atMs: at(1, 10), kind: "change", by: "Robin", ops: [{ op: "stop", crossingId: bleed }] },
      // A crossing stopped by mistake, and taken back.
      { atMs: at(1, 20), kind: "change", by: "Robin", ops: [{ op: "stop", crossingId: lap1 }] },
      { atMs: at(1, 21), kind: "change", by: "Robin", undo: true },
      // Pilots 2 and 3 can't finish on what the timer saw, so the race director ends it.
      { atMs: at(3, 0), kind: "end" },
      ...unseen.map((p) => ({ atMs: at(3, 2), kind: "change", by: "Robin", ops: [{ op: "add-lap", pilotId: p.pilotId, atMs: p.atMs, how: "peak" }] })),
      // A lap after the end of the race can't be added.
      { atMs: at(3, 3), kind: "change", by: "Robin", ops: [{ op: "add-lap", pilotId: 1, atMs: at(3, 1), how: "hand" }] },
      { atMs: at(3, 10), kind: "finalise" },
    ],
  });
  assert.deepStrictEqual(out.errors.map((e) => e.message), ["A lap timed by hand has to fall between the tone and the end of the race"]);
  const status = finalised(out);
  for (const pilotId of [1, 2, 3, 4]) assert.ok(near(passTimes(status, pilotId), truthPasses(truth, pilotId)), `pilot ${pilotId}`);
  assert.deepStrictEqual(
    status.changes.map((change) => (change.undo ? "undo" : change.ops.map((op) => op.op).join("+"))),
    ["stop", "stop", "undo", "add-lap", "add-lap", "add-lap"]
  );
  assert.ok(status.changes.every((change) => change.by === "Robin" && Number.isFinite(change.atMs)));
  assert.strictEqual(out.log.filter((line) => line.kind === "change").length, 6, "each change a line in the log");
});

test("a threshold sent for one pilot counts from then, goes to the timer and the log, and can't be sent once the race has ended", () => {
  const out = run(
    { pilots: [{ pilotId: 1, timerSlot: 1, holeshotMs: 2000, laps: [30000] }] },
    {
      rules: { ...FINAL, laps: 1 },
      commands: [
        { atMs: TONE - 2000, kind: "start" },
        { atMs: at(0, 10), kind: "threshold", timerSlot: 1, value: 950 },
        { atMs: at(0, 11), kind: "threshold", timerSlot: 2, value: 950 },
        { atMs: at(0, 12), kind: "threshold", timerSlot: 1, value: 950.5 },
        { atMs: at(1, 0), kind: "threshold", timerSlot: 1, value: 1000 },
      ],
    }
  );
  assert.deepStrictEqual(out.sent.filter(([command]) => command === "threshold"), [
    ["threshold", 1, 800],
    ["threshold", 1, 950],
  ]);
  const logged = out.log.filter((line) => line.kind === "timer" && line.command === "threshold");
  assert.deepStrictEqual(logged.map(({ timerSlot, value }) => [timerSlot, value]), [
    [1, 800],
    [1, 950],
  ]);
  assert.strictEqual(logged[1].atMs, at(0, 10), "logged when it was sent");
  assert.deepStrictEqual(out.control.status().thresholds[1].map((entry) => entry.value), [800, 950]);
  assert.deepStrictEqual(out.errors.map((e) => e.message), [
    "Nobody in this race is on timer slot 2",
    "A threshold is a whole number from 100 to 3000",
    "A threshold can be sent while a race is staged or under way, not while it is ended",
  ]);
});
