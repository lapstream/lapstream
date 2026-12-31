const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert");
const { readSettings, readTiming, settingsAtStart, timingInSettingsFile } = require("../services/settings");
const { moveTimingToEvent } = require("../services/settingsBox");

// The timing in a settings file of `saved`, from when it was the computer's, in a folder of its own,
// removed when test `t` ends.
function readSaved(t, saved) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "settings-"));
  const before = process.env.SETTINGS_PATH;
  process.env.SETTINGS_PATH = path.join(dir, "config.json");
  t.after(() => {
    process.env.SETTINGS_PATH = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(process.env.SETTINGS_PATH, JSON.stringify(saved));
  return timingInSettingsFile();
}

test("a file saved when the virtual LapRF was the made-up LapRF keeps its timer and its setup", (t) => {
  const setup = { timerSlots: [{ inUse: false, threshold: 600, background: 843 }], receivers: [{ gain: 40 }] };
  const laprfSetup = { timerSlots: [] };
  const settings = readSaved(t, {
    raceControlTimer: "made-up",
    raceControlTimerSetups: { "made-up": setup, "laprf 192.168.1.10": laprfSetup },
  });
  assert.deepStrictEqual(settings.raceControlTimers, [{ type: "virtual" }]);
  assert.deepStrictEqual(settings.raceControlTimerSetups, { virtual: setup, "laprf 192.168.1.10": laprfSetup });
});

test("a file saved when timer slots were called receivers keeps each timer's setup, its gains now its receivers'", (t) => {
  const today = { timerSlots: [], receivers: [] };
  const settings = readSaved(t, {
    raceControlTimerSetups: {
      virtual: { receivers: [{ inUse: false, gain: 40, threshold: 600, background: 843 }, { inUse: true, gain: null, threshold: 800, background: null }] },
      "laprf 192.168.1.10": today,
    },
  });
  assert.deepStrictEqual(settings.raceControlTimerSetups, {
    virtual: {
      timerSlots: [
        { inUse: false, threshold: 600, background: 843 },
        { inUse: true, threshold: 800, background: null },
      ],
      receivers: [{ gain: 40 }, { gain: null }],
    },
    "laprf 192.168.1.10": today,
  });
});

test("an upgraded install keeps the source its file names", (t) => {
  assert.strictEqual(readSaved(t, { source: "race-control" }).source, "race-control");
});

test("a source no longer offered is read as nothing chosen, for the user to choose again", () => {
  assert.strictEqual(readTiming({ source: "a-source-since-removed" }).source, "none");
  assert.strictEqual(readTiming(null).source, "none", "as is an event nothing has been chosen for");
});

test("a file saved when race control had one timer gets it as a list of one, its address with it", (t) => {
  const settings = readSaved(t, { raceControlTimer: "laprf", laprfAddress: "192.168.1.10" });
  assert.deepStrictEqual(settings.raceControlTimers, [{ type: "laprf", address: "192.168.1.10" }]);
  assert.strictEqual("raceControlTimer" in settings || "laprfAddress" in settings, false, "the old fields are gone");
});

test("each timer an event names has its details from your timers, and its own timing point", () => {
  const club = { id: 4, name: "Club LapRF", type: "laprf", address: "192.168.1.10", reportedId: null, nameTyped: true };
  const timers = readTiming({ raceControlTimers: [{ type: "virtual" }, { id: 4, timingPoint: "b" }] }, [club]).raceControlTimers;
  assert.deepStrictEqual(timers, [{ type: "virtual" }, { ...club, timingPoint: "b" }]);
});

test("the timing an old settings file holds goes to the active event, or the newest, once, and leaves the file", (t) => {
  const laprf = [{ type: "laprf", address: "192.168.1.10" }];
  // A store of events 2, the newest, and 1, `active` among them, holding `timings` by event.
  const storeOf = (active, timings = {}) => ({
    timings,
    getActiveEvent: () => (active ? { id: active } : null),
    listEvents: () => [{ id: 2 }, { id: 1 }],
    getEventTiming: (id) => timings[id] ?? null,
    setEventTiming: (id, timing) => (timings[id] = timing),
    listProfiles: () => [{ id: 4, name: "Default", levels: {} }],
    saveProfile: ({ id, levels }) => ((timings.levels = levels), id),
    idOfTimerAt: ({ type, address }) => (assert.deepStrictEqual([{ type, address }], laprf), 7),
  });
  const setup = { timerSlots: [{ inUse: false, threshold: 700, background: 850, measuredAtMs: 1000 }], receivers: Array(8).fill({ gain: 40 }) };
  const saved = { source: "race-control", raceControlTimers: laprf, raceControlTimerSetups: { "laprf 192.168.1.10": setup }, recordingPostRollSeconds: 17 };
  readSaved(t, saved);

  const store = storeOf(1);
  moveTimingToEvent(store);
  assert.deepStrictEqual([store.timings[1].source, store.timings[1].raceControlTimers, store.timings[2]], ["race-control", [{ id: 7 }], undefined]);
  const kept = { timerSlots: [{ inUse: false, background: 850, measuredAtMs: 1000 }] };
  assert.deepStrictEqual([store.timings[1].raceControlProfile, store.timings[1].raceControlTimerSetups], [4, { "timer 7": kept }], "its timer is one of yours, what the event keeps of its setup with it");
  assert.deepStrictEqual(store.timings.levels, { "timer 7": { timerSlots: [{ threshold: 700 }], receivers: setup.receivers } }, "and its levels are in the profile");
  assert.strictEqual(timingInSettingsFile(), null, "moved once: an event made active later doesn't get it too");
  assert.strictEqual(readSettings().recordingPostRollSeconds, 17, "the file keeps the computer's own");
  fs.writeFileSync(process.env.SETTINGS_PATH, JSON.stringify(saved));
  const noneActive = storeOf(null);
  moveTimingToEvent(noneActive);
  assert.deepStrictEqual(Object.keys(noneActive.timings), ["2", "levels"]);
  fs.writeFileSync(process.env.SETTINGS_PATH, JSON.stringify(saved));
  const chosen = storeOf(1, { 1: { source: "mock" } });
  moveTimingToEvent(chosen);
  assert.deepStrictEqual(chosen.timings, { 1: { source: "mock" } }, "an event's own choice stays");
});

test("timing waits for Start when the server starts, and carries on only when the app starts it again after a crash", (t) => {
  t.after(() => delete process.env.APP_RESTARTED);
  const atStart = (restarted) => {
    if (restarted) process.env.APP_RESTARTED = "1";
    else delete process.env.APP_RESTARTED;
    const { sourceEnabled, sourcePaused } = settingsAtStart();
    return [sourceEnabled, sourcePaused];
  };
  readSaved(t, { source: "mock", sourceEnabled: true, sourcePaused: true });
  assert.deepStrictEqual(atStart(true), [true, true], "as the user left it");
  assert.deepStrictEqual(atStart(false), [false, false]);
  assert.deepStrictEqual(atStart(true), [false, false], "a crash before Start is clicked starts nothing");
});
