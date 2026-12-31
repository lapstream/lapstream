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
  // Race control's timers (services/timing/timers.js), each the `id` of one of your timers (raceStore/yourTimers.js),
  // or `{ type: "virtual" }`. The first is on the start/finish line and the rest are split timers in course order.
  // None on a fresh install: choosing race control is choosing its timer (docs/design/timing-page.md,
  // decisions 2 and 12).
  raceControlTimers: [],
  // The profile the timers' levels are kept in (raceStore/timerProfiles.js), by id, null until something is chosen. Saved
  // through the profiles' own route, not the settings save.
  raceControlProfile: null,
  // What the event keeps of each timer's setup beside its levels (services/timing/timerSetup.js), by its key
  // (timerKey). Saved through race control's own route too.
  raceControlTimerSetups: {},
  // The split timers stopped by themselves, by key: each stays stopped until it is started again,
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
  if (saved.raceControlTimer === "laprf") return [{ type: "laprf", address: cleanAddress(saved.laprfAddress) }];
  return ["virtual", "made-up"].includes(saved.raceControlTimer) ? [{ type: "virtual" }] : [];
}

// The timers race control finds by their address on the network, by `type`, each with its name.
const TIMERS_AT_AN_ADDRESS = { laprf: "LapRF", fpvgate: "FPVGate", rotorhazard: "RotorHazard timer", naetime: "NaeTime timer" };

// A timer's address as it is kept: trimmed, and only the host and port of a web address, as RotorHazard's is
// copied from a browser.
const cleanAddress = (address) => (typeof address === "string" ? address.trim().replace(/^https?:\/\//i, "").split("/")[0] : "");

const pointIn = (entry) => (typeof entry?.timingPoint === "string" ? { timingPoint: entry.timingPoint } : {});

// One of race control's timers as an event keeps it: the id of one of your timers, or a virtual one, which after
// the first has its `number` to tell them apart. A split timer has the timing point it stands at, if there
// is one (timing/timingPoints.js). Null for anything else.
function timerEntry(entry) {
  if (entry?.type === "virtual") return { type: "virtual", ...(Number.isInteger(entry.number) && entry.number > 1 ? { number: entry.number } : {}), ...pointIn(entry) };
  return Number.isInteger(entry?.id) ? { id: entry.id, ...pointIn(entry) } : null;
}

// A timer to add to your timers, as `{ type, address }`, with its `name` if one was typed. Null for no known type.
function newTimerEntry(entry) {
  if (!TIMERS_AT_AN_ADDRESS[entry?.type]) return null;
  const name = typeof entry.name === "string" ? entry.name.trim() : "";
  return { type: entry.type, address: cleanAddress(entry.address), ...(name ? { name } : {}), ...pointIn(entry) };
}

// What a timer's setup, and whether it is stopped, are kept under in an event's timing. Not its address, which can
// change, and which every FPVGate on a USB cable has the same.
const timerKey = ({ type, id, number }) => (type === "virtual" ? ["virtual", number].filter(Boolean).join(" ") : `timer ${id}`);

// What one of race control's timers is called, in a sentence: its name, or "the virtual LapRF".
const timerInWords = ({ name, number }) => name ?? ["the virtual LapRF", number].filter(Boolean).join(" ");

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

// How an event is timed, from what it keeps (`saved`, null until something is chosen), each timer with its
// name, type and address from `yourTimers` (raceStore.listTimers). A source no longer offered is nothing chosen,
// for the user to choose again. A source named in the environment wins. Each setup is checked as its source starts
// (timerSetup.normalizeSetup).
function readTiming(saved, yourTimers = []) {
  const timing = kept(TIMING_DEFAULTS, saved ?? {});
  const source = ENV_SOURCE || timing.source;
  const raceControlTimers = timing.raceControlTimers.flatMap((entry) => {
    if (entry.type === "virtual") return [entry];
    const timer = yourTimers.find(({ id }) => id === entry.id);
    return timer ? [{ ...timer, ...pointIn(entry) }] : [];
  });
  return { ...timing, source: SOURCES.includes(source) ? source : TIMING_DEFAULTS.source, raceControlTimers };
}

// The timing an old settings file holds, from when it was the computer's (settingsBox.moveTimingToEvent),
// or null for a file with none. Its timers and setups go by type and address, as they did then.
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
  return kept(TIMING_DEFAULTS, timing);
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
// decision 7). The profile, each timer's setup, and which split timers are stopped, have routes of their own,
// with their own rules.
const SOURCE_SETTINGS = TIMING_KEYS.filter((key) => !["raceControlProfile", "raceControlTimerSetups", "raceControlStoppedTimers"].includes(key));

module.exports = {
  settingsPath,
  SOURCES,
  SOURCE_SETTINGS,
  TIMING_KEYS,
  TIMERS_AT_AN_ADDRESS,
  cleanAddress,
  timerEntry,
  newTimerEntry,
  timerKey,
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
