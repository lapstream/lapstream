const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert");
const { readSettings, settingsAtStart } = require("../services/settings");

// readSettings on a settings file of `saved`, in a folder of its own, removed when test `t` ends.
function readSaved(t, saved) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "settings-"));
  const before = process.env.SETTINGS_PATH;
  process.env.SETTINGS_PATH = path.join(dir, "config.json");
  t.after(() => {
    process.env.SETTINGS_PATH = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(process.env.SETTINGS_PATH, JSON.stringify(saved));
  return readSettings();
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

test("a source no longer offered is read as nothing chosen, for the user to choose again", (t) => {
  assert.strictEqual(readSaved(t, { source: "a-source-since-removed" }).source, "none");
});

test("a file saved when race control had one timer gets it as a list of one, its address with it", (t) => {
  const settings = readSaved(t, { raceControlTimer: "laprf", laprfAddress: "192.168.1.10" });
  assert.deepStrictEqual(settings.raceControlTimers, [{ type: "laprf", address: "192.168.1.10" }]);
  assert.strictEqual("raceControlTimer" in settings || "laprfAddress" in settings, false, "the old fields are gone");
});

test("a timer of a type no longer offered isn't kept, as it can't run", (t) => {
  const settings = readSaved(t, { raceControlTimers: [{ type: "stopwatch" }, { type: "virtual" }] });
  assert.deepStrictEqual(settings.raceControlTimers, [{ type: "virtual" }]);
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
