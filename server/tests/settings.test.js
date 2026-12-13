const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert");
const { readSettings } = require("../services/settings");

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
  const setup = { receivers: [{ inUse: false, gain: 40, threshold: 600, background: 843 }] };
  const laprfSetup = { receivers: [] };
  const settings = readSaved(t, {
    raceControlTimer: "made-up",
    raceControlTimerSetups: { "made-up": setup, "laprf 192.168.1.10": laprfSetup },
  });
  assert.strictEqual(settings.raceControlTimer, "virtual");
  assert.deepStrictEqual(settings.raceControlTimerSetups, { virtual: setup, "laprf 192.168.1.10": laprfSetup });
});

test("an upgraded install keeps the source its file names", (t) => {
  assert.strictEqual(readSaved(t, { source: "race-control" }).source, "race-control");
});

test("a source no longer offered is read as nothing chosen, for the user to choose again", (t) => {
  assert.strictEqual(readSaved(t, { source: "a-source-since-removed" }).source, "none");
});
