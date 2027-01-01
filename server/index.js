require("./db/openOrStop");
const http = require("http");
const fs = require("fs");
const path = require("path");
const startWS = require("./websocketServer");
const auth = require("./services/auth");
const { feedFor } = require("./services/feedView");
const { createCategoryFeed, categoryAsked } = require("./services/categoryBoards");
const { createJudgingService } = require("./services/judgingService");
const { createCommentaryService } = require("./services/commentary/commentaryService");
const { createSpeechFeed } = require("./services/commentary/speechFeed");
const { createDatabaseState } = require("./services/databaseState");
const { tokenFrom } = require("./routes/access");
const state = require("./services/state");
const raceStore = require("./services/raceStore");
const { createFormatLibrary } = require("./services/formatLibrary");
const { createFormatService } = require("./services/formatService");
const { createRaceCounts } = require("./services/raceCounts");
const { createSavedFormatService } = require("./services/savedFormats");
const { createTrackLibrary } = require("./services/trackLibrary");
const { createResultsLock } = require("./services/resultsLock");
const { createFinishedRaces } = require("./services/timing/finishedRaces");
const { createScoringAgain } = require("./services/timing/scoringAgain");
const { createFeedOutageTracker } = require("./services/feedOutage");
const { createStore } = require("./services/normalizedStore");
const createAdapterManager = require("./services/adapterManager");
const createRaceRecordingService = require("./services/raceRecording");
const { detectFfmpegDevices } = require("./services/ffmpegDevices");
const {
  settingsAtStart,
  normalizeFrequencyOrder,
  normalizeVideoSlots,
  frequencyOrderFromSlots,
  timerEntry,
  timerInWords,
} = require("./services/settings");
const { createSettingsBox, moveTimingToEvent } = require("./services/settingsBox");
const { createLightsService } = require("./services/lights/lightsService");
const { realClock } = require("./services/clock");
const WSPORT = process.env.WS_PORT || 3001;
const SCHEMA_VERSION = "1.0.0";
const START_TIME = Date.now();

moveTimingToEvent(raceStore);
const settingsBox = createSettingsBox({ raceStore, settings: settingsAtStart() });

// The configured source, for the start-up line.
function describeActiveSource(s) {
  switch (s.source) {
    case "race-frame-file":
      return s.raceFramePath || "(no race frame file set)";
    case "race-frame-url":
      return s.raceFrameUrl || "(no race frame URL set)";
    case "race-frame-replay":
      return s.replayPath || "(no replay file set)";
    case "mock":
      return "mock adapter";
    case "rotorhazard":
      return "RotorHazard (stub, not implemented)";
    case "race-control": {
      const [timer] = s.raceControlTimers;
      if (!timer) return "no timer chosen yet";
      return timerInWords(timer);
    }
    case "none":
      return "nothing chosen yet";
    default:
      return s.source;
  }
}
console.log(`Active source: ${settingsBox.current.source} -`, describeActiveSource(settingsBox.current));

// ------------------------------------------
// WEBSOCKET SERVER ONLY
// ------------------------------------------
// A folder beside the database (dev: ../data, packaged: the userData path Electron passes as
// DB_PATH), made on first use.
function dataDir(...parts) {
  const dbPath = process.env.DB_PATH;
  const baseDir = dbPath ? path.dirname(dbPath) : path.resolve(__dirname, "../data");
  const dir = path.join(baseDir, ...parts);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const headshotDir = () => dataDir("headshots");
const teamLogoDir = () => dataDir("team-logos");
// Each event's logo and its sponsors' logos, for the overlays (routes/branding.js).
const eventLogoDir = () => dataDir("event-logos");
const sponsorLogoDir = () => dataDir("sponsor-logos");
// Each event's own scene picture, drawn behind the overlays in place of its theme's.
const eventSceneDir = () => dataDir("event-scenes");
// Per-event overlay CSS overrides.
const overlayCssDir = () => dataDir("overlay-css");
// Per-race recordings, by event id.
const raceRecordingDir = (eventId) => dataDir("race-recordings", String(eventId));
// The layout images tracks are drawn over, by event id, and the saved tracks' own, by theirs.
const trackLayoutDir = () => dataDir("track-layouts");
const savedTrackLayoutDir = () => dataDir("saved-track-layouts");
// Race control's race logs, a file a race (docs/design/race-log.md); re-scoring a race reads it.
const raceLogDir = () => dataDir("race-logs");

const normalizedStore = createStore();

// Publish the recording pipeline's live ffmpeg state onto the normalized feed (rather than
// only the REST /api/status snapshot the dashboard settings page polls) so every page --
// in particular HeaderBar, which is on screen throughout an event -- can show the "is a
// race actually being captured right now" indicator without a separate poll.
function publishRecordingStatus() {
  normalizedStore.setState({ derived: { recording: recordingService.getStatus() } });
  broadcastNormalized();
}

const recordingService = createRaceRecordingService({
  raceStore,
  onRecordingUpdate: () => {
    publishRecordingStatus();
  },
});
let ws = null;

// Publishes the boards from the database, for a result saved, imported or penalised.
function publishStandings() {
  normalizedStore.setState(standingsState());
  broadcastNormalized();
}

// A penalty decided or withdrawn changes a judged race's figures: the boards and the recap,
// from the database, and the race on the feed, which a feed with nothing new would not score
// again.
function republishScores() {
  publishStandings();
  adapterManager.refresh();
}

const formatService = createFormatService({ raceStore });
const savedFormatService = createSavedFormatService({ raceStore });
const resultsLock = createResultsLock({ raceStore });
// The races race control has run, read back from their logs, and scoring them again.
const finishedRaces = createFinishedRaces({ raceStore, raceLogDir });
const scoringAgain = createScoringAgain({ raceStore, finished: finishedRaces });
// Publishes the active event, for an edit that changes nothing else (its track map).
function syncEventState(event) {
  normalizedStore.setState(eventState(event));
  syncRecorder();
}

// Races are only recorded at judging events, so the recorder follows the published event.
function syncRecorder() {
  recordingService
    .setJudgingEvent(normalizedStore.getState().event.judgingEnabled)
    .then(publishRecordingStatus)
    .catch((err) => console.error("Failed to update race recording:", err.message || err));
}

// Watches the timing feed drop out and come back. The running order is the one thing that
// cannot recover from a gap on its own -- see services/feedOutage.js -- so the gap is
// recorded and reported with the event's format.
const feedOutage = createFeedOutageTracker();
normalizedStore.subscribe((state) => {
  feedOutage.note(state?.status?.state);
});

// Flags, the queue the judges work from, and relay teams shown under the pilot flying.
const { flagWindow, judgingQueueState, syncJudgingQueue, syncRelayDisplay } = createJudgingService({
  raceStore,
  normalizedStore,
  broadcast: broadcastNormalized,
});

const { databaseState, standingsState, eventState } = createDatabaseState({ raceStore, judgingQueueState });

// Republishes everything the feed takes from the database, as one change: no listener sees
// a new event with the last one's sessions or boards. For the active event switched, created
// or edited, a format edit, and boot.
//
// Pushed straight out: a format edit is made in the staging gap, when nothing is ticking, and
// the next-heat graphic exists for that gap. At boot `ws` is still null and the broadcast is a
// no-op, which is correct: the first client gets the snapshot on connect.
function syncDatabaseState() {
  normalizedStore.setState(...databaseState());
  syncRecorder();
  broadcastNormalized();
}

syncDatabaseState();

// The race commentary's log, from here on: made after the boot publish, so its first comparison
// is against a complete state. Each line goes on to the speech feed, which hands the lines out
// to a voice one at a time (docs/design/speech-feed.md).
const speechFeed = createSpeechFeed({ normalizedStore, onChange: publishSpeechSoon });
createCommentaryService({ raceStore, normalizedStore, onWritten: speechFeed.add });

// The spoken words of each line as it goes out, for tools that watch a file rather than read the
// stream (Streamer.bot, OBS plugins). Overwritten each time; such a tool can't say "done", so it
// is paced by the estimate.
const speechFile = () => path.join(dataDir(), "speech.txt");

// What the Commentary panel shows of the voice: the speech feed's status and where the file is.
const speechState = () => ({ derived: { speech: { ...speechFeed.status(), file: speechFile() } } });

// Publishes the speech feed's status once whatever changed it has finished: a line written can
// decide several at once, and each decision alone is no news.
let speechPublishing = false;
function publishSpeechSoon() {
  if (speechPublishing) return;
  speechPublishing = true;
  setImmediate(() => {
    speechPublishing = false;
    normalizedStore.setState(speechState());
    broadcastNormalized();
  });
}

let speechFileFault = null;
speechFeed.listen((line) => {
  try {
    fs.writeFileSync(speechFile(), line.spoken);
    speechFileFault = null;
  } catch (error) {
    if (error.message !== speechFileFault) console.warn("[speech] could not write the speech file:", error.message);
    speechFileFault = error.message;
  }
});

// Drives the per-race recording lifecycle off edge-triggered raceFlags.state transitions --
// works uniformly whether the live feed comes from the URL adapter or the NDJSON replay
// adapter, since both funnel through normalizedStore.
//
// - staging: cut any still-running recording short (single camera/ffmpeg input -- can't
//   run two captures against one NDI/dshow source at once) and start a new one. The service
//   starts nothing unless recording is on at a judging event, so that is not checked here.
// - finished: stop after a configurable post-roll, so a late-arriving `staging` for the
//   next heat can still cancel the timer and cut straight over.
// - staging reached directly from racing (no finished in between): an aborted/restarted
//   race. The same continuous recording keeps rolling through it -- "kept but flagged",
//   not a new file -- so this only marks the in-progress row, it does not touch ffmpeg.
let lastRecordingFlagState = normalizedStore.getState()?.raceFlags?.state || null;
let recordingPostRollTimer = null;

function handleRecordingFlagChange(state) {
  const nextState = state?.raceFlags?.state || null;
  if (nextState === lastRecordingFlagState) return;

  if (nextState === "staging") {
    if (recordingPostRollTimer) {
      clearTimeout(recordingPostRollTimer);
      recordingPostRollTimer = null;
    }
    if (lastRecordingFlagState === "racing") {
      // green -> purple with no checkered in between: an aborted/restarted race. Anything
      // else transitioning into staging (idle/arming/finished) starts a fresh recording --
      // in particular arming -> staging (an abort before the green flag ever fired) is
      // treated as a new attempt rather than a continuation, since nothing raced yet.
      recordingService.markAborted();
    } else {
      // startRecording() cuts a still-running recording short and waits for the device to
      // actually be released before opening it again -- see raceRecording.js. Stopping here
      // too, ahead of it, would race that wait rather than help it.
      recordingService
        .startRecording({
          eventId: raceStore.resolveEventId(),
          sessionId: state?.session?.dbId ?? null,
          eventName: state?.event?.name,
          roundLabel: state?.session?.round,
          heatLabel: state?.session?.information || state?.session?.heat,
        })
        .catch((err) => console.error("Failed to start race recording:", err.message || err));
    }
  } else if (nextState === "finished") {
    const postRollMs = Math.max(0, Number(settingsBox.current.recordingPostRollSeconds) || 10) * 1000;
    recordingPostRollTimer = setTimeout(() => {
      recordingPostRollTimer = null;
      recordingService
        .stopRecording("finished")
        .catch((err) => console.error("Failed to stop race recording:", err.message || err));
    }, postRollMs);
  }
  lastRecordingFlagState = nextState;
}

normalizedStore.subscribe(handleRecordingFlagChange);

const lights = createLightsService({ raceStore, normalizedStore, clock: realClock });

function broadcastNormalized() {
  const snapshot = normalizedStore.getState();
  const lastUpdateMs = snapshot?.status?.lastUpdateMs || null;
  const ageMs = lastUpdateMs ? Date.now() - lastUpdateMs : null;
  ws?.broadcast?.({
    normalized: snapshot,
    status: {
      ...(snapshot?.status || {}),
      ageMs,
    },
  });
}

const adapterManager = createAdapterManager({
  normalizedStore,
  raceStore,
  ws: null, // placeholder until ws is created
  state,
  raceLogDir,
  // What every reset starts from: the database's state, and the recorder's and the speech
  // feed's status, which are not the source's either.
  baseState: () => [...databaseState(), { derived: { recording: recordingService.getStatus() } }, speechState()],
  // The active event's timer setups and the name of its profile. They save through race control's own route, not the
  // settings save, which would restart the source in the middle of its race.
  timerSetups: {
    get: (key) => settingsBox.timerSetup(key),
    save: (key, setup) => settingsBox.saveTimerSetup(key, setup),
    profileName: () => raceStore.getProfile(settingsBox.current.raceControlProfile).name,
  },
  customThresholds: {
    list: () => raceStore.listCustomThresholds(settingsBox.current.raceControlProfile),
    save: (pilotId, custom) => raceStore.saveCustomThreshold(settingsBox.current.raceControlProfile, pilotId, custom),
  },
  stoppedTimers: () => settingsBox.current.raceControlStoppedTimers,
});

// Puts the settings in force: the recorder's, and the timing source, started, paused or stopped.
async function applySettings() {
  const settings = settingsBox.current;
  try {
    await recordingService.applySettings(settings);
  } catch (error) {
    console.error("Failed to apply recording settings:", error.message || error);
  }
  publishRecordingStatus();
  // No explicit syncDatabaseState() here: a source started or stopped below resets the store
  // to the database's state (`baseState`) before anything can tick. .pause(), and .apply() on
  // a source already running as the settings say, reset nothing and change nothing to re-sync.
  if (!settings.sourceEnabled) {
    await adapterManager.stop();
    return;
  }
  if (settings.sourcePaused) {
    await adapterManager.pause();
    return;
  }
  const { source, raceControlTimers } = settings;
  const { raceFramePath, raceFramePollMs, raceFrameUrl, raceFrameUrlPollMs, replayPath, replayPollMs, mockUpdateMs, mockSplitCount, mockRaceLaps, mockSeed } = settings;
  await adapterManager.apply(source, {
    raceFramePath,
    raceFramePollMs,
    raceFrameUrl,
    raceFrameUrlPollMs,
    replayPath,
    replayPollMs,
    mockUpdateMs,
    mockSplitCount,
    mockRaceLaps,
    mockSeed,
    // Each as the event keeps it, so that a timer named doesn't restart the timing.
    timers: raceControlTimers.map(timerEntry),
  });
}

const createApp = require("./app");
const app = createApp({
  auth,
  raceStore,
  formatService,
  formatLibrary: createFormatLibrary({ raceStore }),
  savedFormatService,
  raceCounts: createRaceCounts({ formatService, savedFormatService }),
  trackLibrary: createTrackLibrary({ raceStore }),
  resultsLock,
  normalizedStore,
  recordingService,
  // The track map's timing points are part of how the next race is staged.
  syncEventState: (event) => {
    syncEventState(event);
    adapterManager.databaseChanged();
  },
  syncJudgingQueue,
  syncRelayDisplay,
  flagWindow,
  // A route's change to the database (the format, the event) also reaches race control, which
  // stages its staged race again if it would now be staged differently.
  syncDatabaseState: () => {
    syncDatabaseState();
    adapterManager.databaseChanged();
  },
  feedOutage,
  speechFeed,
  lights,
  broadcastNormalized,
  publishStandings,
  republishScores,
  headshotDir,
  teamLogoDir,
  eventLogoDir,
  sponsorLogoDir,
  eventSceneDir,
  overlayCssDir,
  raceRecordingDir,
  trackLayoutDir,
  savedTrackLayoutDir,
  raceLogDir,
  finishedRaces,
  scoringAgain,
  settingsBox,
  normalizeFrequencyOrder,
  normalizeVideoSlots,
  frequencyOrderFromSlots,
  applySettings,
  adapterManager,
  detectFfmpegDevices,
  SCHEMA_VERSION,
  START_TIME,
  WSPORT,
});
const wsServer = http.createServer(app);
const feedForCategory = createCategoryFeed({ raceStore });
ws = startWS(wsServer, {
  getSnapshot: () => {
    const snapshot = normalizedStore.getState();
    if (!snapshot) return null;
    const lastUpdateMs = snapshot?.status?.lastUpdateMs || null;
    const ageMs = lastUpdateMs ? Date.now() - lastUpdateMs : null;
    return {
      normalized: snapshot,
      status: {
        ...(snapshot?.status || {}),
        ageMs,
      },
    };
  },
  // Each connection is sent the feed as its sign-in may see it, from the session cookie its
  // page sends with the handshake. Looked up on every message, so a sign-in that ends stops
  // seeing the judging queue at once, and an open page keeps its sign-in alive.
  // An overlay showing a category's leaderboards says which in the address it connects to.
  viewerOf: (req) => ({ token: tokenFrom(req), address: req.socket.remoteAddress, category: categoryAsked(req.url) }),
  viewFor: (message, { token, address, category }) => {
    const session = auth.sessionFor(token, address);
    const key = `${session ? `session:${session.id}` : "open"}|${category}`;
    return { key, message: feedFor(feedForCategory(message, category), session) };
  },
});
adapterManager.setWS(ws);
broadcastNormalized();

wsServer.listen(WSPORT, () => {
  console.log(`WebSocket/HTTP server running on port ${WSPORT}`);
});

// ------------------------------------------
// FILE MONITOR + BROADCAST (via adapter manager)
// ------------------------------------------
applySettings().catch((err) => {
  console.error("Failed to apply settings:", err);
});

// With no admin password yet (a new install, or one reset), print a code that sets it. The
// Electron launcher reads this line and shows the code (electron/main.js), so only someone at
// this machine can set it.
if (auth.needsSetup()) {
  auth
    .issueSetupCode()
    .then((code) => console.log(`Admin set-up code: ${code}`))
    .catch((err) => console.error("Failed to issue the admin set-up code:", err));
}

// Exposes the ws wrapper (for its close() method) so tests can tear down the
// heartbeat interval cleanly, and the live store so they can put a race on the feed;
// not used by normal app runtime.
wsServer.wsWrapper = ws;
wsServer.normalizedStore = normalizedStore;

module.exports = wsServer;
