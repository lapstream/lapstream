const test = require("node:test");
const assert = require("node:assert");
const { createReadiness, ago } = require("../services/readiness");
const { enteredOf } = require("./formatFixture");

const NOW = Date.parse("2026-11-23T15:00:00Z");
const MINUTE = 60000;

// A format of one group entering `pilots`, with `checks` as the engine would give them.
const formatWith = (pilots, checks = []) => ({ graph: { nodes: { e: { type: "entrants" }, g: { type: "rankingGroup" } } }, state: { entered: enteredOf(pilots) }, checks });

// The readiness summary over stand-in services: an event with nothing set up, the source stopped,
// no voice listening. Each `over` key replaces one fact.
function summaryOf(over = {}) {
  const o = {
    event: { id: 1, name: "Club night" },
    events: [],
    evaluation: null,
    judged: false,
    track: null,
    penalties: [],
    aliases: [],
    feed: { status: { state: "idle" }, derived: {} },
    setup: null,
    recording: { state: "no-judging" },
    listening: 0,
    settings: { source: "mock", sourceEnabled: false },
    pilots: [],
    sessions: [],
    ...over,
  };
  const raceStore = {
    resolveEventId: () => o.event?.id ?? null,
    getEvent: () => o.event,
    listEvents: () => o.events,
    evaluateEventFormat: () => o.evaluation,
    eventUsesJudging: () => o.judged,
    getEventTrack: () => o.track,
    listPenaltyTypes: () => o.penalties,
    listPilotAliases: (eventId, needsReview) => (needsReview ? o.aliases : []),
    listPilots: () => o.pilots,
    listSessions: () => o.sessions,
  };
  const adapterManager = {
    raceControl: () => {
      if (!o.setup) throw new Error("Race control isn't running");
      return { timerSetup: () => o.setup };
    },
  };
  const readiness = createReadiness({
    raceStore,
    normalizedStore: { getState: () => o.feed },
    adapterManager,
    recordingService: { getStatus: () => o.recording },
    speechFeed: { status: () => ({ listening: o.listening }) },
    lights: { status: () => ({ lights: o.lights ?? [] }) },
    settings: () => o.settings,
  });
  return readiness.summary(NOW);
}

// One ready line by its key, as [level, text].
const line = (summary, key) => {
  const found = summary.ready.find((l) => l.key === key);
  return found && [found.level, found.text];
};

// Eight receivers in use, measured `ago` ms before NOW, with any `over` per index.
const setupOf = (agoMs, over = {}) => ({
  timerSlots: Array.from({ length: 8 }, (_, idx) => ({ inUse: true, background: 900, measuredAtMs: NOW - agoMs, ...over[idx] })),
});

test("a new event: no format is a problem, the optional areas are off, and nothing needs attention", () => {
  const summary = summaryOf();
  assert.deepStrictEqual(summary.event, { id: 1, name: "Club night", organiser: undefined, location: undefined });
  assert.deepStrictEqual(
    summary.ready.map((l) => [l.key, l.level, l.text, l.page]),
    [
      ["format", "bad", "None yet, so there is nothing to race", "format"],
      ["pilots", "off", "Entered in the format, once there is one", "format"],
      ["track", "off", "Not drawn, so the track graphics have nothing to draw", "track"],
      ["timing", "warn", "Mock race, stopped", "timing"],
      ["judging", "off", "Off at this event", "format"],
      ["commentary", "off", "No voice is listening", "commentary"],
    ]
  );
  assert.deepStrictEqual(summary.attention, []);
});

test("with no event active, it says whether there are any: a new install has none", () => {
  assert.strictEqual(summaryOf({ event: null }).hasEvents, false);
  assert.strictEqual(summaryOf({ event: null, events: [{ id: 3, name: "Last week" }] }).hasEvents, true);
});

test("the format counts its checks' problems and warnings, and the pilots it enters", () => {
  const passing = summaryOf({ evaluation: formatWith([1, 2, 3], [{ level: "ok" }, { level: "info" }]) });
  assert.deepStrictEqual(line(passing, "format"), ["ok", "Passes its checks"]);
  assert.deepStrictEqual(line(passing, "pilots"), ["ok", "3 entered"]);
  assert.strictEqual(passing.ready.find((l) => l.key === "pilots").page, "pilots");

  const failing = summaryOf({ evaluation: formatWith([], [{ level: "bad" }, { level: "warn" }, { level: "warn" }]) });
  assert.deepStrictEqual(line(failing, "format"), ["bad", "1 problem and 2 warnings in its checks"]);
  assert.deepStrictEqual(line(failing, "pilots"), ["warn", "None entered in the format yet"]);
  assert.deepStrictEqual(line(summaryOf({ evaluation: formatWith([1], [{ level: "warn" }]) }), "format"), ["warn", "1 warning in its checks"]);
});

test("the track map says whether it is drawn, and warns when its timing points don't match the timing", () => {
  const track = { points: [[0, 0], [1, 0], [1, 1]], timingPoints: [{ id: "a", at: [0.5, 0] }] };
  assert.deepStrictEqual(line(summaryOf({ track }), "track"), ["ok", "Drawn, with 1 timing point"]);
  assert.deepStrictEqual(line(summaryOf({ track: { ...track, timingPoints: [] } }), "track"), ["ok", "Drawn"]);
  assert.strictEqual(line(summaryOf({ track: { points: [[0, 0], [1, 1]], timingPoints: [] } }), "track")[0], "off");

  const feed = { status: {}, derived: { sectorTiming: { sectors: 4, timingPoints: 1, inUse: false } } };
  assert.deepStrictEqual(line(summaryOf({ track, feed }), "track"), [
    "warn",
    "The timing has 4 sectors, so it needs 3 timing points for markers to move sector by sector; it has 1",
  ]);

  const settings = { source: "race-control", sourceEnabled: true, raceControlTimers: ["", 2, 3, 4].map((number) => ({ type: "virtual", number })) };
  assert.deepStrictEqual(line(summaryOf({ track, feed, settings: { ...settings, raceControlTimers: settings.raceControlTimers.slice(0, 2) } }), "track"), ["ok", "Drawn, with 1 timing point"]);
  assert.deepStrictEqual(line(summaryOf({ track, feed, settings }), "track"), ["warn", "Split 2 and Split 3 have no timing point, so the dots aren't corrected there"]);
});

test("the timing source says which it is and whether it is running", () => {
  const timing = (settings, status = { state: "connected" }) => line(summaryOf({ settings, feed: { status, derived: {} } }), "timing");
  assert.deepStrictEqual(timing({ source: "race-frame-url", sourceEnabled: true }), ["ok", "Race frames from a URL, running"]);
  assert.deepStrictEqual(timing({ source: "race-frame-file", sourceEnabled: true, sourcePaused: true }), ["warn", "Race frames from a file, paused"]);
  assert.deepStrictEqual(timing({ source: "race-frame-replay", sourceEnabled: true }, { state: "error", lastError: "ENOENT" }), ["bad", "A replay: ENOENT"]);
  assert.deepStrictEqual(timing({ source: "mock", sourceEnabled: true }, { state: "stale" }), ["warn", "Mock race, waiting for data"]);
  assert.deepStrictEqual(timing({ source: "race-control", raceControlTimers: [{ type: "laprf", name: "Club LapRF" }], sourceEnabled: true }), [
    "ok",
    "Race control on Club LapRF, running",
  ]);
});

test("race control's split timers are counted with the timer on the start/finish line", () => {
  const splits = [{ type: "fpvgate", name: "FPVGate 1" }, { type: "naetime", name: "NaeTime timer 1" }];
  const text = (count) => line(summaryOf({ settings: { source: "race-control", raceControlTimers: [{ type: "laprf", name: "Club LapRF" }, ...splits.slice(0, count)], sourceEnabled: true }, feed: { status: { state: "connected" }, derived: {} } }), "timing")[1];
  assert.strictEqual(text(1), "Race control on Club LapRF and 1 split timer, running");
  assert.strictEqual(text(2), "Race control on Club LapRF and 2 split timers, running");
});

test("race control's timer: backgrounds measured or not, the virtual LapRF's own, and timer slots set aside", () => {
  const timer = (setup) => line(summaryOf({ settings: { source: "race-control", raceControlTimers: [{ type: "virtual" }], sourceEnabled: true }, setup }), "timer");
  assert.deepStrictEqual(timer(null), ["off", "Read once the timer is running"]);
  assert.deepStrictEqual(timer(setupOf(3 * 60 * MINUTE)), ["ok", "Backgrounds measured 3 hours ago"]);
  assert.deepStrictEqual(timer(setupOf(20 * MINUTE, { 2: { inUse: false, background: null } })), ["ok", "Backgrounds measured 20 minutes ago; timer slot 3 set aside"]);
  assert.deepStrictEqual(timer(setupOf(0, { 0: { background: null, measuredAtMs: null } })), ["warn", "Backgrounds not measured yet"]);
  const own = { timerSlots: Array.from({ length: 8 }, () => ({ inUse: true, background: 900, measuredAtMs: null })) };
  assert.deepStrictEqual(timer(own), ["ok", "The timer knows its own backgrounds"]);
  assert.strictEqual(line(summaryOf(), "timer"), undefined, "no timer line for a source without one");
});

test("judging at a judged event: its penalty list and whether races are recorded", () => {
  const judging = (over) => line(summaryOf({ judged: true, ...over }), "judging");
  assert.deepStrictEqual(judging({ penalties: [{}, {}], recording: { state: "off" } }), ["ok", "2 penalties on the list; races aren't recorded"]);
  assert.deepStrictEqual(judging({ penalties: [{}], recording: { state: "idle" } }), ["ok", "1 penalty on the list; races are recorded"]);
  assert.deepStrictEqual(judging({ penalties: [], recording: { state: "off" } }), [
    "bad",
    "No penalties on the list, so the head judge has none to give; races aren't recorded",
  ]);
  assert.deepStrictEqual(judging({ penalties: [{}], recording: { state: "error", error: "ffmpeg exited" } }), ["bad", "Recording failed: ffmpeg exited"]);
});

test("the commentary voice", () => {
  assert.deepStrictEqual(line(summaryOf({ listening: 2 }), "commentary"), ["ok", "2 voices listening"]);
});

test("needs attention: feed names to match, and flags waiting at a judged event", () => {
  const feed = { status: {}, derived: { judgingQueueAll: [{ status: "flagged" }, { status: null }, { status: "penalised" }] } };
  const summary = summaryOf({ aliases: [{}], judged: true, penalties: [{}], feed });
  assert.deepStrictEqual(
    summary.attention.map((l) => [l.key, l.text, l.page]),
    [
      ["aliases", "1 name from the timing feed needs matching to a pilot", "aliases"],
      ["flags", "2 flags waiting for the head judge", "judging"],
    ]
  );
  assert.deepStrictEqual(summaryOf({ feed }).attention, [], "flags only count where judging is on");
});

test("ago words a time in minutes, hours or days", () => {
  assert.strictEqual(ago(NOW - 30000, NOW), "just now");
  assert.strictEqual(ago(NOW - MINUTE, NOW), "1 minute ago");
  assert.strictEqual(ago(NOW - 90 * MINUTE, NOW), "1 hour ago");
  assert.strictEqual(ago(NOW - 50 * 60 * MINUTE, NOW), "2 days ago");
});

// The steps as [key, state, text, next].
const stepsOf = (summary) => summary.steps.map((s) => [s.key, s.state, s.text, s.next]);

// Everything set up but the race: pilots, a passing format entering two of them, the mock running.
const READY = {
  event: { id: 1, name: "Club night", organiser: "Northfield FPV", location: "Sports hall", resultsUrl: null },
  pilots: [{ id: 1 }, { id: 2 }],
  sessions: [{ name: "Practice" }, { name: "Finals" }],
  evaluation: formatWith([1, 2], [{ level: "ok" }]),
  settings: { source: "mock", sourceEnabled: true },
  feed: { status: { state: "connected" }, derived: { nextHeat: { name: "R1 H1", pilots: [{ nickname: "VOLT" }, { name: "Nova Smith" }] } } },
};

test("the setup steps: the first not done is current, with what to do next, and those after it to do", () => {
  assert.deepStrictEqual(stepsOf(summaryOf()), [
    ["event", "done", "Named, with no organiser or location yet", null],
    ["pilots", "current", "None in the list yet", "Add the pilots"],
    ["format", "todo", "None yet", null],
    ["timing", "todo", "Mock race, stopped", null],
    ["race", "todo", "Nothing in the running order is ready to race", null],
  ]);
  const noFormat = summaryOf({ ...READY, evaluation: null });
  assert.deepStrictEqual(stepsOf(noFormat)[2], ["format", "current", "None yet", "Build the format"]);
  const nobodyEntered = summaryOf({ ...READY, evaluation: formatWith([], [{ level: "warn" }]) });
  assert.deepStrictEqual(stepsOf(nobodyEntered)[2], ["format", "current", "Nobody entered; 1 warning in its checks", "Enter the pilots in the format"]);
  const failing = summaryOf({ ...READY, evaluation: formatWith([1], [{ level: "bad" }]) });
  assert.deepStrictEqual(stepsOf(failing)[2], ["format", "current", "1 entered; 1 problem in its checks", "Fix the format's problems"]);
  assert.strictEqual(summaryOf(READY).steps[2].detail, "Practice → Finals");
});

test("the timing step asks for the source chosen, started, or the timer's backgrounds measured", () => {
  const none = summaryOf({ ...READY, settings: { source: "none", sourceEnabled: false } });
  assert.deepStrictEqual(stepsOf(none)[3], ["timing", "current", "Not chosen yet", "Choose how the races are timed"]);
  const noTimer = summaryOf({ ...READY, settings: { source: "race-control", raceControlTimers: [], sourceEnabled: false } });
  assert.deepStrictEqual(stepsOf(noTimer)[3], ["timing", "current", "Race control, with no timer chosen yet", "Choose race control's timer"]);
  const stopped = summaryOf({ ...READY, settings: { source: "mock", sourceEnabled: false } });
  assert.deepStrictEqual(stepsOf(stopped)[3], ["timing", "current", "Mock race, stopped", "Start the timing source"]);
  const unmeasured = summaryOf({
    ...READY,
    settings: { source: "race-control", raceControlTimers: [{ type: "virtual" }], sourceEnabled: true },
    setup: setupOf(0, { 0: { background: null, measuredAtMs: null } }),
  });
  assert.deepStrictEqual(stepsOf(unmeasured)[3], ["timing", "current", "Race control on the virtual LapRF, running", "Measure the timer's backgrounds"]);
  assert.strictEqual(unmeasured.steps[3].detail, "Backgrounds not measured yet");
  assert.deepStrictEqual(unmeasured.timerSlots[0], { inUse: true, background: null });
  assert.strictEqual(unmeasured.timerSlots.length, 8);
  assert.strictEqual(summaryOf(READY).timerSlots, null, "no timer slots without race control");
});

test("with everything set up, the first race is current: started on Race control, or by the timing system", () => {
  const feed = summaryOf(READY);
  assert.deepStrictEqual(feed.steps.map((step) => step.state), ["done", "done", "done", "done", "current"]);
  assert.deepStrictEqual(feed.steps[4], { key: "race", title: "First race", state: "current", text: "First up: R1 H1", detail: "VOLT, Nova Smith", page: null, next: "Start the first race on the timing system" });
  assert.deepStrictEqual(feed.steps[0].text, "Northfield FPV, Sports hall");
  const own = summaryOf({ ...READY, settings: { source: "race-control", raceControlTimers: [{ type: "virtual" }], sourceEnabled: true }, setup: setupOf(5 * MINUTE) });
  assert.deepStrictEqual([own.steps[4].page, own.steps[4].next], ["race-control", "Start the first race"]);
});

test("the lights have a line once one is in use, and it says how many don't answer", () => {
  const light = (over) => ({ place: "course", answering: true, ...over });
  assert.strictEqual(line(summaryOf({ lights: [light({ place: null })] }), "lights"), undefined);
  assert.deepStrictEqual(line(summaryOf({ lights: [light(), light({ answering: null })] }), "lights"), ["ok", "2 lights answering"]);
  assert.deepStrictEqual(line(summaryOf({ lights: [light(), light({ answering: false }), light({ place: null, answering: false })] }), "lights"), ["warn", "1 of 2 lights isn't answering"]);
});
