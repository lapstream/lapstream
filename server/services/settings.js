const fs = require("fs");
const path = require("path");

const ENV_SOURCE = process.env.SOURCE || process.env.INGEST_SOURCE || process.env.APP_SOURCE || null;
// Nothing chosen: a fresh install asks how its races are timed (docs/ideas/timing-page.md,
// decision 6). An upgraded install keeps the source its file names.
const DEFAULT_SOURCE = ENV_SOURCE || "none";

const DEFAULT_OVERLAY_FREQUENCY_ORDER = [
  5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917, 5740, 5760, 5780, 5800, 5820, 5840, 5860,
  5362, 5399, 5436, 5473, 5510, 5547, 5584, 5621,
];

// Normalize a frequency list for settings persistence; falls back to defaults.
function normalizeFrequencyOrder(order) {
  const list = Array.isArray(order) ? order : [];
  const seen = new Set();
  const normalized = [];
  list.forEach((value) => {
    const freq = Number(value);
    if (!Number.isFinite(freq) || seen.has(freq)) return;
    seen.add(freq);
    normalized.push(freq);
  });
  return normalized.length ? normalized : DEFAULT_OVERLAY_FREQUENCY_ORDER.slice();
}

// The video wall is a fixed 3x3 multiview, read left to right, top to bottom.
const VIDEO_SLOT_COUNT = 9;

// Normalize the channel-per-slot map: always nine entries, each a frequency or null. A
// frequency already held by an earlier slot is dropped -- one channel, one cell.
function normalizeVideoSlots(slots) {
  const list = Array.isArray(slots) ? slots : [];
  const seen = new Set();
  return Array.from({ length: VIDEO_SLOT_COUNT }, (unused, idx) => {
    const value = list[idx];
    const freq = value === null || value === undefined || value === "" ? NaN : Number(value);
    if (!Number.isFinite(freq) || seen.has(freq)) return null;
    seen.add(freq);
    return freq;
  });
}

// The shared overlay order, derived from the slots: slotted channels in slot order, then
// the rest of the catalog, so overlays that list pilots still read in wall order.
function frequencyOrderFromSlots(slots) {
  const slotted = normalizeVideoSlots(slots).filter((freq) => freq !== null);
  const rest = DEFAULT_OVERLAY_FREQUENCY_ORDER.filter((freq) => !slotted.includes(freq));
  return [...slotted, ...rest];
}

const DEFAULTS = {
  sourceEnabled: false,
  sourcePaused: false,
  source: DEFAULT_SOURCE,
  // The race-frame sources (services/adapters/raceFrameAdapter.js and raceFrameReplay.js). A
  // file's poll interval of 0 polls fast during a race and slowly between.
  raceFramePath: "",
  raceFramePollMs: 1000,
  raceFrameUrl: "",
  raceFrameUrlPollMs: 1000,
  replayPath: "",
  replayPollMs: 1000,
  mockUpdateMs: 1500,
  mockSplitCount: 3,
  mockRaceLaps: 10,
  mockSeed: "random",
  // Race control's timer: the virtual LapRF, or a LapRF 8-Way at `laprfAddress` ("192.168.1.10",
  // with ":port" for one not on 5403) (services/timing/timers.js).
  raceControlTimer: "virtual",
  laprfAddress: "",
  // Each timer's setup (services/timing/timerSetup.js), by the name timers.js gives it: "virtual",
  // or "laprf" and the address. Saved through race control's own route, not the settings save.
  raceControlTimerSetups: {},
  recordingEnabled: false,
  recordingFfmpegPath: "ffmpeg",
  recordingInputArgs: "",
  recordingEncoder: "libx264",
  recordingPostRollSeconds: 10,
  overlayFrequencyOrder: DEFAULT_OVERLAY_FREQUENCY_ORDER.slice(),
  overlayVideoSlots: Array(VIDEO_SLOT_COUNT).fill(null),
};

// Resolve the settings file path, defaulting to the combined config JSON.
function settingsPath() {
  if (process.env.SETTINGS_PATH) return path.resolve(process.env.SETTINGS_PATH);
  return path.resolve(__dirname, "../config.json");
}

// The virtual LapRF was called the made-up LapRF, and files saved then name it "made-up": the
// timer chosen and its setup move to "virtual". A migration of saved files, so it stays.
function renameMadeUpTimer(settings) {
  if (settings.raceControlTimer === "made-up") settings.raceControlTimer = "virtual";
  const { "made-up": setup, ...others } = settings.raceControlTimerSetups;
  if (setup) settings.raceControlTimerSetups = { virtual: setup, ...others };
}

// Read settings from disk and merge with defaults, keeping explicit env overrides.
function readSettings() {
  try {
    const raw = fs.readFileSync(settingsPath(), "utf8");
    const parsed = JSON.parse(raw);
    const merged = { ...DEFAULTS, ...parsed };
    const cleaned = Object.keys(DEFAULTS).reduce((acc, key) => {
      acc[key] = merged[key];
      return acc;
    }, {});
    cleaned.overlayFrequencyOrder = normalizeFrequencyOrder(cleaned.overlayFrequencyOrder);
    cleaned.overlayVideoSlots = normalizeVideoSlots(cleaned.overlayVideoSlots);
    // Each setup in it is checked as its source starts (timerSetup.normalizeSetup).
    const setups = cleaned.raceControlTimerSetups;
    cleaned.raceControlTimerSetups = setups && typeof setups === "object" && !Array.isArray(setups) ? setups : {};
    renameMadeUpTimer(cleaned);
    // Environment should win over file when explicitly provided.
    if (ENV_SOURCE) cleaned.source = ENV_SOURCE;
    // A source no longer offered (an old file's) is nothing chosen, for the user to choose again.
    if (!SOURCES.includes(cleaned.source)) cleaned.source = DEFAULTS.source;
    cleaned.sourceEnabled = false;
    cleaned.sourcePaused = false;
    return cleaned;
  } catch (_) {
    return { ...DEFAULTS };
  }
}

// Persist merged settings to disk and return the saved payload.
function writeSettings(nextSettings) {
  const merged = { ...DEFAULTS, ...nextSettings };
  merged.overlayFrequencyOrder = normalizeFrequencyOrder(merged.overlayFrequencyOrder);
  merged.overlayVideoSlots = normalizeVideoSlots(merged.overlayVideoSlots);
  const dest = settingsPath();
  const dir = path.dirname(dest);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), "utf8");
  return merged;
}

// The timing sources the Timing page can run (services/adapterManager.js), and "none" for
// nothing chosen yet, which never starts.
const SOURCES = ["none", "race-control", "race-frame-file", "race-frame-url", "race-frame-replay", "rotorhazard", "mock"];
// What a running or paused source holds: the source, race control's timer and each source's own
// settings. The settings route refuses a change to them until it stops (docs/ideas/timing-page.md,
// decision 7). The timer's setup is race control's own route's, with its own rule.
const SOURCE_SETTINGS = [
  "source",
  "raceControlTimer",
  "laprfAddress",
  "raceFramePath",
  "raceFramePollMs",
  "raceFrameUrl",
  "raceFrameUrlPollMs",
  "replayPath",
  "replayPollMs",
  "mockUpdateMs",
  "mockSplitCount",
  "mockRaceLaps",
  "mockSeed",
];
// The timers race control can run on.
const RACE_CONTROL_TIMERS = ["virtual", "laprf"];

module.exports = {
  DEFAULT_SOURCE,
  SOURCES,
  SOURCE_SETTINGS,
  RACE_CONTROL_TIMERS,
  readSettings,
  writeSettings,
  normalizeFrequencyOrder,
  normalizeVideoSlots,
  frequencyOrderFromSlots,
};
