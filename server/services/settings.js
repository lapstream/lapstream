const fs = require("fs");
const path = require("path");

const ENV_SOURCE = process.env.SOURCE || process.env.INGEST_SOURCE || process.env.APP_SOURCE || null;
// Nothing chosen: a fresh install asks how its races are timed (docs/design/timing-page.md,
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

// This computer's own settings, kept in its settings file, whichever event is active.
const DEFAULTS = {
  sourceEnabled: false,
  sourcePaused: false,
  recordingEnabled: false,
  recordingFfmpegPath: "ffmpeg",
  recordingInputArgs: "",
  recordingEncoder: "libx264",
  recordingPostRollSeconds: 10,
  overlayFrequencyOrder: DEFAULT_OVERLAY_FREQUENCY_ORDER.slice(),
  overlayVideoSlots: Array(VIDEO_SLOT_COUNT).fill(null),
};

// How an event is timed, which each event keeps for itself (raceStore's getEventTiming): the timers at
// a race can be the race director's, the club's or lent by people there.
const TIMING_DEFAULTS = {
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
  // Race control's timers (services/timing/timers.js), each `{ type }`: "virtual", or "laprf",
  // "fpvgate", "rotorhazard" or "naetime" with its `address` ("192.168.1.10", with ":port" for one not on its own port). The
  // first is on the start/finish line and the rest are split timers in course order. None on a
  // fresh install: choosing race control is choosing its timer (docs/design/timing-page.md,
  // decisions 2 and 12).
  raceControlTimers: [],
  // Each timer's setup (services/timing/timerSetup.js), by the name timers.js gives it: "virtual",
  // or the type and the address ("laprf 192.168.1.10"). Saved through race control's own route,
  // not the settings save.
  raceControlTimerSetups: {},
  // The split timers stopped by themselves, by that name: each stays stopped until it is started again,
  // through stopping and starting the timing (docs/design/split-timing.md, decision 8). Saved through
  // race control's own route too.
  raceControlStoppedTimers: [],
};
const TIMING_KEYS = Object.keys(TIMING_DEFAULTS);

const kept = (defaults, saved) => Object.fromEntries(Object.keys(defaults).map((key) => [key, saved[key] ?? defaults[key]]));

// Resolve the settings file path, defaulting to the combined config JSON.
function settingsPath() {
  if (process.env.SETTINGS_PATH) return path.resolve(process.env.SETTINGS_PATH);
  return path.resolve(__dirname, "../config.json");
}

// The virtual LapRF was called the made-up LapRF, and files saved then name its setup "made-up":
// it moves to "virtual" (the timer chosen moves in timersFromOneTimer). A migration of saved files,
// so it stays.
function renameMadeUpTimer(settings) {
  const { "made-up": setup, ...others } = settings.raceControlTimerSetups;
  if (setup) settings.raceControlTimerSetups = { virtual: setup, ...others };
}

// A timer setup's timer slots were called its receivers, each with its gain, and files saved then
// have `receivers` where `timerSlots` is now. Each gain is now a receiver's, a LapRF having one
// for each timer slot, so it moves to a receiver of its own. A migration of saved files, so it
// stays.
function timerSlotsFromReceivers(settings) {
  for (const setup of Object.values(settings.raceControlTimerSetups)) {
    if (!setup || typeof setup !== "object" || setup.timerSlots !== undefined || !Array.isArray(setup.receivers)) continue;
    setup.timerSlots = setup.receivers.map((entry) => {
      const { gain: _gain, ...timerSlot } = entry ?? {};
      return timerSlot;
    });
    setup.receivers = setup.receivers.map((entry) => ({ gain: entry?.gain ?? null }));
  }
}

// Race control had one timer, `raceControlTimer` ("virtual", "made-up" before that, or "laprf"
// with `laprfAddress`): a file saved then gets it as a list of one. A migration of saved files, so
// it stays.
function timersFromOneTimer(saved) {
  if (saved.raceControlTimers !== undefined) return saved.raceControlTimers;
  if (saved.raceControlTimer === "laprf") return [{ type: "laprf", address: saved.laprfAddress ?? "" }];
  return ["virtual", "made-up"].includes(saved.raceControlTimer) ? [{ type: "virtual" }] : [];
}

// The timers race control finds by their address on the network, by `type`, each with its name.
const TIMERS_AT_AN_ADDRESS = { laprf: "LapRF", fpvgate: "FPVGate", rotorhazard: "RotorHazard timer", naetime: "NaeTime timer" };

// One of race control's timers as it is kept: its type, and the address of one found by its
// address, trimmed. A web address keeps only its host and port, as RotorHazard's is copied from a
// browser. A virtual one after the first has its `number`, which tells them apart as an address does.
// A split timer has the timing point it stands at, if there is one (timing/timingPoints.js). Null for
// anything else, which is no timer race control can run.
function timerEntry(entry) {
  const at = typeof entry?.timingPoint === "string" ? { timingPoint: entry.timingPoint } : {};
  if (entry?.type === "virtual") return { type: "virtual", ...(Number.isInteger(entry.number) && entry.number > 1 ? { number: entry.number } : {}), ...at };
  if (TIMERS_AT_AN_ADDRESS[entry?.type]) return { type: entry.type, address: typeof entry.address === "string" ? entry.address.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "") : "", ...at };
  return null;
}

// One of race control's timers in words: "the LapRF at 192.168.1.10", or "the virtual LapRF".
function timerInWords(timer) {
  const name = TIMERS_AT_AN_ADDRESS[timer.type];
  return name ? `the ${name} at ${timer.address || "no address"}` : `the virtual LapRF${timer.number ? ` ${timer.number}` : ""}`;
}

// The settings file as it is, or null for none, or one that can't be read.
function settingsFile() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), "utf8"));
  } catch {
    return null;
  }
}

// This computer's settings, from its file. Whether timing is running is as last saved:
// settingsAtStart says whether it still is.
function readSettings() {
  const settings = kept(DEFAULTS, settingsFile() ?? {});
  return { ...settings, overlayFrequencyOrder: normalizeFrequencyOrder(settings.overlayFrequencyOrder), overlayVideoSlots: normalizeVideoSlots(settings.overlayVideoSlots) };
}

// How an event is timed, from what it keeps (`saved`, null until something is chosen). A timer or a
// source no longer offered can't run, so the one goes and the other is nothing chosen, for the user to
// choose again. A source named in the environment wins. Each setup is checked as its source starts
// (timerSetup.normalizeSetup).
function readTiming(saved) {
  const timing = kept(TIMING_DEFAULTS, saved ?? {});
  const source = ENV_SOURCE || timing.source;
  return { ...timing, source: SOURCES.includes(source) ? source : TIMING_DEFAULTS.source, raceControlTimers: timing.raceControlTimers.map(timerEntry).filter(Boolean) };
}

// The timing an old settings file holds, from when it was the computer's (settingsBox.moveTimingToEvent),
// or null for a file with none.
function timingInSettingsFile() {
  const saved = settingsFile();
  if (!saved || ![...TIMING_KEYS, "raceControlTimer"].some((key) => key in saved)) return null;
  const setups = saved.raceControlTimerSetups;
  const timing = {
    ...saved,
    raceControlTimers: Array.isArray(timersFromOneTimer(saved)) ? timersFromOneTimer(saved) : [],
    raceControlTimerSetups: setups && typeof setups === "object" && !Array.isArray(setups) ? setups : {},
  };
  renameMadeUpTimer(timing);
  timerSlotsFromReceivers(timing);
  return readTiming(timing);
}

// The settings the server starts with. Timing waits for Start, except when the app starts the
// server again after a crash (APP_RESTARTED, electron/main.js): timing that was running or paused then
// is as it was, as the user had chosen it. Stopped, the file says so too, or a crash before Start
// is clicked would start timing that ran the last time the app was open.
function settingsAtStart() {
  const settings = readSettings();
  if (process.env.APP_RESTARTED || !settings.sourceEnabled) return settings;
  return writeSettings({ ...settings, sourceEnabled: false, sourcePaused: false });
}

// Writes this computer's settings, those of `nextSettings` that are, to its file, and returns them.
function writeSettings(nextSettings) {
  const merged = kept(DEFAULTS, nextSettings);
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
// What a running or paused source holds: the source, race control's timers and each source's own
// settings. The settings route refuses a change to them until it stops (docs/design/timing-page.md,
// decision 7). Each timer's setup, and which split timers are stopped, are race control's own routes',
// with their own rules.
const SOURCE_SETTINGS = TIMING_KEYS.filter((key) => !["raceControlTimerSetups", "raceControlStoppedTimers"].includes(key));

module.exports = {
  settingsPath,
  SOURCES,
  SOURCE_SETTINGS,
  TIMING_KEYS,
  TIMERS_AT_AN_ADDRESS,
  timerEntry,
  timerInWords,
  readSettings,
  readTiming,
  timingInSettingsFile,
  settingsAtStart,
  writeSettings,
  normalizeFrequencyOrder,
  normalizeVideoSlots,
  frequencyOrderFromSlots,
};
