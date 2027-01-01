// Takes the user guide's pictures of the app, into guide/public/images/<name>.png. Run it after
// changing how a page in one looks, or to add one, with the dev server up:
//
//   npm run guide:images                every one
//   npm run guide:images -- fpvgate     just those whose name contains "fpvgate"
//
// Drawn from the specs' made-up timers and races, with the pages' reads answered here and nothing
// saved. The overlays' are <name>.jpg, as they are photographs' size, with the demo's faces and
// logos. Not a spec: nothing should fail when a picture goes out of date.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { feedSockets, controlFrame } = require("./fixtures/feedSockets");
const { formatView } = require("./fixtures/formatView");
const { controlStatus, timerStatus } = require("./fixtures/raceBarStatus");
const { buildHeadsUpFrame } = require("./fixtures/headsUpFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { feed, midRace, withBracket, withTeams } = require("./fixtures/overlayFrames");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { STOPPED, RUNNING, YOURS, answerSettings, answerTimers, fpvgateTimer, laprfTimer, naetimeTimer, receiversOf, rotorhazardTimer, timerSlotsOf } = require("./fixtures/timingPage");

const { STARTER_LOOK } = require("../server/shared/looks.mjs");
const { colorForFrequency } = require("../server/services/channelColor");
const { BRACKET_NAMES, IRONMAN_BRACKETS, SINGLE_BRACKETS } = require("../server/services/formatEngine/brackets");
const { getPreset } = require("../server/services/formatEngine/presets");
const { serializeEvaluation } = require("../server/services/formatEngine/serialize");
const { turnsView } = require("../server/services/formatEngine/turnViews");
const { createFormatLibrary } = require("../server/services/formatLibrary");
const { createRaceCounts } = require("../server/services/raceCounts");
const { createSavedFormatService } = require("../server/services/savedFormats");
const { createTrackLibrary } = require("../server/services/trackLibrary");
const { enteredOf, evaluateFormat, fitLineups } = require("../server/tests/formatFixture");

const OUT_DIR = path.resolve(__dirname, "../guide/public/images");
const BASE_URL = "http://localhost:3000";
// The guide's column is about 690 pixels wide. A window not much wider keeps the app's words
// readable in it, and twice the pixels keeps them sharp.
const WINDOW = { width: 900, height: 1000 };
const SCALE = 2;
// Kept narrower than the gap between two cards, so a neighbour's edge doesn't show.
const MARGIN = 5;
const TIMEOUT_MS = 15_000;

const button = (page, name) => page.getByRole("button", { name });
const NOTHING_CHOSEN = { source: "none", ...STOPPED, raceControlTimers: [] };

// The Timing page with these settings, race control's timers and, with race control running, its
// status on the feed.
async function openTiming(page, settings, { timers = [], status = null } = {}) {
  await signInAsAdmin(page);
  await answerSettings(page, settings);
  await answerTimers(page, timers);
  if (status) await feedSockets(page, controlFrame(status));
  await page.goto("/timing");
}

// The first choice made, race control or another timing system, on the way to its next step.
async function chooseHowTimed(page, name) {
  await openTiming(page, NOTHING_CHOSEN);
  await button(page, name).click();
}

// The Timing page with race control running on `timer`, and the timer working.
async function openRunning(page, timer) {
  await openTiming(page, { source: "race-control", ...RUNNING, raceControlTimers: [YOURS[timer.type]] }, {
    timers: [timer],
    status: controlStatus({ timer: timerStatus({ key: timer.key, name: timer.name }) }),
  });
  await page.getByRole("tab").getByText("Working").waitFor();
}

// A LapRF whose backgrounds were measured a few minutes ago.
function measuredLapRF() {
  const timer = laprfTimer();
  const timerSlots = timerSlotsOf([843, 969, 908, 909, 859, 954, 1009, 947]).map((timerSlot) => ({ ...timerSlot, measuredAtMs: Date.now() - 4 * 60_000 }));
  return { ...timer, setup: { ...timer.setup, timerSlots, receivers: receiversOf() } };
}

// The timer's settings without the notes beside its table, which the guide says in full: from the first of them to the line
// that says where they are saved, as the part they are in is as tall as the notes.
const setupTable = (page) => {
  const settings = page.getByRole("table").locator("xpath=ancestor::div[2]");
  return [settings.locator("> *").first(), settings.getByRole("table"), settings.getByText("kept for this event only")];
};
const steps = (page) => page.locator("section", { has: page.getByRole("heading", { level: 1 }) });

// The narrowest that keeps the lanes, or the race bar's buttons, in shape; and for a block of the
// side panel, which then takes the window's width.
const RACE_WINDOW = { width: 760, height: 900 };
const BLOCK_WINDOW = { width: 560, height: 900 };
// The presets' qualifying: 2 minutes, 30 seconds to finish a lap.
const QUALIFYING = { laps: null, timeLimitMs: 120_000, windowMs: 30_000, minLapMs: 3000 };
// That race once it is over, and with a pass the timer missed.
const ENDED = { count: 4, racedMs: 150_000, state: "ended", rules: QUALIFYING, checks: "worked out", size: RACE_WINDOW };
const MISSED = { ...ENDED, missed: { seat: 1, lap: 2, share: 0.4 } };

const raceBarOf = (page) => page.getByRole("region", { name: "The race", exact: true });
// A block of the Race control page's side panel, by its heading.
const blockOf = (page, name) => page.getByRole("complementary", { name: "The race's details" }).locator("section", { has: page.getByRole("heading", { name, exact: true }) });

// The race bar with this status, over the Dashboard.
async function raceBar(page, status) {
  await page.setViewportSize(RACE_WINDOW);
  await signInAsAdmin(page);
  await feedSockets(page, controlFrame(status));
  await page.goto("/");
  return raceBarOf(page);
}

// Each picture: what to open and do, answering with the part of the page it shows, or with the
// parts it reaches across.
const PICTURES = {
  "how-timed": async (page) => {
    await openTiming(page, NOTHING_CHOSEN);
    return steps(page);
  },
  "choose-a-timer": async (page) => {
    await chooseHowTimed(page, /^Race control/);
    return steps(page);
  },
  "laprf-address": async (page) => {
    await chooseHowTimed(page, /^Race control/);
    await button(page, /LapRF 8-Way/).click();
    await page.getByLabel("Its address").fill("192.168.1.10");
    return steps(page);
  },
  "rotorhazard-address": async (page) => {
    await chooseHowTimed(page, /^Race control/);
    await button(page, /RotorHazard's receivers/).click();
    await page.getByLabel("Its address").fill("192.168.1.20");
    return steps(page);
  },
  "fpvgate-address": async (page) => {
    await chooseHowTimed(page, /^Race control/);
    await button(page, /FPVGate/).click();
    return steps(page);
  },
  "laprf-running": async (page) => {
    await openRunning(page, measuredLapRF());
    return [page.getByRole("region", { name: "How the races are timed" }), page.getByRole("tablist").locator("..")];
  },
  "split-timers": async (page) => {
    const timers = [measuredLapRF(), { ...fpvgateTimer(), role: "Split 1" }];
    await openTiming(page, { source: "race-control", ...STOPPED, raceControlTimers: timers.map(({ type }) => YOURS[type]) }, { timers });
    return page.getByRole("tablist").locator("..");
  },
  "laprf-setup": async (page) => {
    await openRunning(page, measuredLapRF());
    return setupTable(page);
  },
  "rotorhazard-setup": async (page) => {
    await openRunning(page, rotorhazardTimer());
    return setupTable(page);
  },
  "fpvgate-setup": async (page) => {
    await openRunning(page, fpvgateTimer());
    return setupTable(page);
  },
  "naetime-setup": async (page) => {
    await openRunning(page, naetimeTimer());
    return setupTable(page);
  },
  "race-control-lane": async (page) => {
    await openRaceControl(page, { count: 3, size: { width: 1100, height: 800 } });
    return page.locator("[data-lane='1']");
  },
  // With a custom threshold on, so the icon has its dot and Reset can be clicked.
  "threshold-panel": async (page) => {
    await openRaceControl(page, { count: 2, customs: [{ seat: 0, ofDefault: 0.8, on: true }], size: RACE_WINDOW });
    await page.getByRole("button", { name: /^KPV's threshold/ }).click();
    return [page.locator("[data-lane='1']"), page.getByRole("dialog", { name: "KPV's threshold" })];
  },
  "race-bar-staged": async (page) => raceBar(page, controlStatus()),
  "race-bar-racing": async (page) => {
    await openRaceControl(page, { count: 3, size: RACE_WINDOW });
    return raceBarOf(page);
  },
  "race-bar-ended": async (page) => {
    const toneAtMs = Date.now() - 151_000;
    return raceBar(page, controlStatus({ state: "ended", toneAtMs, ended: { by: "window", atMs: toneAtMs + 150_000 }, finaliseFromMs: toneAtMs, heatId: 12 }));
  },
  "race-lanes": async (page) => {
    await openRaceControl(page, { count: 4, racedMs: 82_000, rules: QUALIFYING, size: RACE_WINDOW });
    return page.getByRole("region", { name: "The race timeline" });
  },
  "split-lanes": async (page) => {
    await openRaceControl(page, { count: 3, racedMs: 82_000, rules: QUALIFYING, size: RACE_WINDOW, splits: [{ timer: "fpvgate", share: 0.36 }, { timer: "naetime", share: 0.69 }] });
    await page.getByRole("group", { name: "The timer to work on" }).getByRole("button", { name: "Split 1" }).click();
    return page.getByRole("region", { name: "The race timeline" });
  },
  "change-channel": async (page) => {
    await openRaceControl(page, { state: "staged", size: RACE_WINDOW });
    await page.getByLabel("Vortex's channel and timer slot").click();
    return [page.getByRole("dialog"), page.locator("[data-lane='2']").getByText("Not started")];
  },
  "next-race": async (page) => {
    const seat = (pilotId, callsign, frequencyMhz) => ({ pilotId, label: null, frequencyMhz, callsign, name: callsign });
    const seats = [seat(21, "Sparky", 5658), seat(22, "Halo", 5732), seat(23, "Drift", 5843), seat(24, "Comet", 5917)];
    await openRaceControl(page, { size: BLOCK_WINDOW, upNext: { slotKey: "qualifying:2:1", name: "R2 H4", fullName: "Round 2, Heat 4 of 4", nameInRound: "Heat 4", roundNumber: 2, waiting: false, seats } });
    return blockOf(page, "Next race");
  },
  "missed-lap-check": async (page) => {
    await openRaceControl(page, { ...MISSED, size: BLOCK_WINDOW });
    return blockOf(page, "Checks");
  },
  "missed-lap": async (page) => {
    await openRaceControl(page, MISSED);
    await page.getByRole("button", { name: /A crossing may have been missed/ }).click();
    return page.locator("[data-lane='2']");
  },
  "missed-lap-added": async (page) => {
    await openRaceControl(page, { ...MISSED, byHand: true });
    return page.locator("[data-lane='2']");
  },
  "false-lap": async (page) => {
    await openRaceControl(page, { ...ENDED, falseLap: { seat: 2, afterMs: 56_000, share: 0.6 } });
    return page.locator("[data-lane='3']");
  },
  "lap-table": async (page) => {
    // Wide enough for every lap's column.
    await openRaceControl(page, { ...MISSED, size: { ...RACE_WINDOW, width: 940 } });
    await page.getByRole("group", { name: "Layout" }).getByRole("button", { name: "Table" }).click();
    return page.getByRole("region", { name: "The race table" });
  },
  // A finished race's own block, with what can be done to a race that went wrong.
  "race-actions": async (page) => {
    await openRaceControl(page, { ...ENDED, heat: true, size: BLOCK_WINDOW });
    return blockOf(page, "R2 H3");
  },
  "enter-results": async (page) => {
    await openRaceControl(page, { ...ENDED, heat: true, size: BLOCK_WINDOW });
    await button(page, "Enter results by hand").click();
    const typed = ["35.8 36.1 36.4", "36.9 37.2 36.5", "38.0 x 37.4", ""];
    const sheet = blockOf(page, "R2 H3").getByRole("table").locator("..");
    const boxes = sheet.getByRole("textbox");
    for (const [idx, laps] of typed.entries()) await boxes.nth(idx).fill(laps);
    await sheet.getByRole("checkbox").nth(3).check();
    return sheet;
  },
  "how-races-arrive": async (page) => {
    await chooseHowTimed(page, /^Another timing system/);
    return steps(page);
  },
  "whats-arriving": async (page) => {
    const arriving = {
      lastFrameAtMs: Date.now(),
      race: { label: "Round 2 Heat 1", round: 2, heat: 1, state: "racing" },
      pilots: { count: 4, matched: 3, unmatched: ["VortexFPV"] },
      refused: [],
    };
    await page.route("**/api/status", (route) => route.fulfill({ json: { data: { connection: { wsPort: "3001" }, adapter: { type: "race-frame-url", status: { state: "connected" }, arriving } }, error: null } }));
    await openTiming(page, { source: "race-frame-url", ...RUNNING, raceFrameUrl: "http://192.168.1.20:8080/race-frame.json", raceControlTimers: [] });
    return page.getByRole("region", { name: "What's arriving" });
  },
};

// The Broadcast page's pictures: the options of an overlay, the video wall and the commentary.
const VIDEO_SLOTS = [5658, 5695, 5760, 5800, 5880, 5917, null, null, null];
const COMMENTARY = [
  ["race-start", "Qualifying, Heat 2 of 4: Havoc, Kestrel, Bandit and Ember are away", "said", 300],
  ["consec-record", "1:24.7 over 3 laps in a row for Havoc, the best of the event", "said", 900],
  ["off-pace", "Ember has dropped off their usual pace", "stale", null],
  ["result-provisional", "Provisionally in Heat 2 of 4: Havoc 1:24.7, Bandit 1:31.2, Kestrel 1:33.9, Ember 1:39.7", "said", 500],
];

// The Commentary view's lines and what a voice did with them, on the feed.
function commentaryFrame() {
  const frame = feed()();
  const lines = COMMENTARY.map(([kind, text], idx) => ({ id: idx + 1, kind, text, atMs: Date.now() - (COMMENTARY.length - idx) * 21_000 }));
  frame.normalized.derived.commentary = { lines };
  const decisions = COMMENTARY.map(([, , decision, afterMs], idx) => ({ id: idx + 1, decision, afterMs }));
  frame.normalized.derived.speech = { listening: 1, file: "C:\\Lapstream\\data\\speech.txt", lines: decisions };
  return frame;
}

Object.assign(PICTURES, {
  "overlay-options": async (page) => {
    await signInAsAdmin(page);
    await page.goto("/broadcast");
    await page.getByRole("button", { name: /^Timing Tower/ }).click();
    return page.getByRole("dialog").locator("> *").first();
  },
  "video-wall": async (page) => {
    await signInAsAdmin(page);
    await page.route("**/api/overlay-order", (route) => route.fulfill({ json: { data: { overlayVideoSlots: VIDEO_SLOTS, overlayFrequencyOrder: [] }, error: null } }));
    await page.goto("/broadcast/video-wall");
    return page.getByText("Slot 1", { exact: true }).locator("xpath=ancestor::div[4]");
  },
  "commentary-log": async (page) => {
    await signInAsAdmin(page);
    await feedSockets(page, commentaryFrame());
    await page.goto("/broadcast/commentary");
    return page.getByText("Voice: 1 listening").locator("xpath=ancestor::div[3]");
  },
});

// The demo's faces, logos and track, for the pictures that need some.
const DEMO = path.resolve(__dirname, "../server/assets");
const FACES = fs.readdirSync(path.join(DEMO, "demo-headshots"));

// Setting up an event: its details, pilots, format and track.
const EVENT = { id: 1, name: "Autumn Cup", organiser: "Riverside FPV", location: "Riverside", isActive: 1, scoringLaps: 3, createdAt: "2026-10-03" };
const PAST_EVENT = { ...EVENT, id: 2, name: "Summer Cup", isActive: 0, createdAt: "2026-07-04" };
const CALLSIGNS = ["Havoc", "Kestrel", "Bandit", "Ember", "Flux", "Isobar", "Magpie", "Nimbus", "Pepper", "Quill", "Rocket", "Tango"];
const ROSTER = CALLSIGNS.map((nickname, idx) => ({ id: idx + 1, name: `Pilot ${idx + 1}`, nickname, code: nickname.slice(0, 3).toUpperCase(), teamId: null }));

// Answers each address with its data, or with 404 where that is null.
async function answerReads(page, answers) {
  await signInAsAdmin(page);
  for (const [address, data] of Object.entries(answers)) {
    await page.route(address, (route) => route.fulfill(data ? { json: { data, error: null } } : { status: 404, json: { data: null, error: { message: "None yet", code: "NO_FORMAT" } } }));
  }
}

// Opens the demo's track on the Track page, over its `layout` image or on the plain grid: its Layout tab, or `view`,
// which reads `answers` too.
async function openDemoTrack(page, { layout, view = "", answers = {} }) {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { file, ...track } = JSON.parse(fs.readFileSync(path.join(DEMO, "demo-track", "track.json"), "utf8"));
  const obstacles = track.obstacles.map((obstacle) => ({ raised: 0, ...obstacle }));
  await answerReads(page, { "**/api/events": [EVENT], "**/api/events/1/track": { id: 1, name: "Arena weave", nextName: "Arena weave (2)", loneTimingPoints: [], ...track, obstacles, layout, timedPoints: [], events: [{ ...EVENT, usesIt: true, lastRaceAt: null }] }, ...answers });
  await page.route("**/api/tracks/1/layout*", (route) => route.fulfill({ path: path.join(DEMO, "demo-track", file) }));
  await page.goto(`/track${view}`);
}

// Made-up tracks for All tracks, each the places of its gates in flying order, in tenths of the map, and the events that flew it.
const CLUB_TRACKS = [
  { name: "Hall eight", width: 24, round: "3,8 1.5,5 3,2 7,8 8.5,5 7,2", flown: [["Whoop night", "Sports hall", "2026-09-23"], ["Whoop night", "Sports hall", "2026-04-15"]] },
  { name: "Long slalom", width: 90, round: "2,8 2,2 4,2 4,7 6,7 6,2 8,2 8,8", flown: [["September club day", "Village green", "2026-09-13"]] },
  { name: "Riverside loop", width: 60, round: "5,8 2,6 3,2 6,3 8,2 8,6", flown: [["Summer Cup", "Riverside", "2026-07-04"]] },
  { name: "Clover", width: 45, round: "5,8 3,8 3,6 5,5 2,4 3,2 5,4 7,2 8,4 6,5 8,7 6,8", flown: [["June club day", "Village green", "2026-06-14"]] },
  { name: "Quarry", width: 75, round: "3,8 2,5 3,2 7,2 8,4 6,5 8,6 7,8", flown: [["May club day", "Quarry field", "2026-05-10"]] },
  { name: "Horseshoe", width: 50, round: "3,8 2,3 5,1 8,3 7,8 6,8 6,4 5,3 4,4 4,8", flown: [["Spring Cup", "Riverside", "2026-03-28"]] },
  { name: "Bow tie", width: 30, round: "2,8 2,2 5,5 8,2 8,8 5,5", flown: [] },
];

// The event with those the made-up tracks were flown at, and one to come.
const EVERY_EVENT = [
  { ...EVENT, pilots: 12, races: 0, lastRaceAt: null, trackName: "Arena weave" },
  { ...EVENT, id: 3, name: "Spring Open", location: "Showground", isActive: 0, createdAt: "2026-10-01", pilots: 8, races: 0, lastRaceAt: null, trackName: "Long field" },
  ...CLUB_TRACKS.flatMap(({ name, flown }, idx) =>
    flown.map(([event, location, day], each) => ({ ...EVENT, id: 100 + idx * 10 + each, name: event, location, isActive: 0, pilots: 9 + idx * 2 + each, races: 14 + idx * 3 + each, lastRaceAt: `${day}T15:00:00.000Z`, trackName: name }))
  ),
];

// Opens All tracks at the event, which has the demo's track, among the made-up ones, the lines worked out by the server's own code.
async function openAllTracks(page) {
  const { file: _, ...demo } = JSON.parse(fs.readFileSync(path.join(DEMO, "demo-track", "track.json"), "utf8"));
  const row = ({ course, obstacles, aspect, size }) => ({ courseJson: JSON.stringify(course), obstaclesJson: JSON.stringify(obstacles), loneTimingPointsJson: "[]", aspect, sizeJson: JSON.stringify(size), layoutExt: null });
  const rows = [{ ...row(demo), id: 1, name: "Arena weave" }];
  const events = new Map([[1, [{ ...EVENT, usesIt: true, lastRaceAt: null }]]]);
  CLUB_TRACKS.forEach(({ name, width, round, flown }, idx) => {
    const places = round.split(" ").map((place) => place.split(",").map((tenths) => tenths / 10));
    // Each gate faces along the line from the one before it to the one after.
    const obstacles = places.map((at, n) => {
      const [[x0, y0], [x1, y1]] = [places.at(n - 1), places[(n + 1) % places.length]];
      return { id: `g${n}`, kind: "gate", name: "", at, orientation: Math.round((Math.atan2(y1 - y0, (x1 - x0) * 1.5) * 180) / Math.PI + 360) % 360, high: 1, raised: 0 };
    });
    const course = obstacles.map(({ id }) => ({ obstacle: id, level: 1, flown: "through" }));
    rows.push({ ...row({ course, obstacles, aspect: 1.5, size: { width, gate: 1.5 } }), id: idx + 2, name });
    events.set(idx + 2, flown.map(([event, location, day], each) => ({ id: 100 + idx * 10 + each, name: event, location, isActive: 0, usesIt: true, lastRaceAt: `${day}T15:00:00.000Z` })));
  });
  const tracks = await createTrackLibrary({ raceStore: { listTracks: () => rows, eventsByTrack: () => events } }).list();
  await page.setViewportSize({ width: 1280, height: 600 });
  await answerReads(page, { "**/api/events": [EVENT], "**/api/tracks": tracks });
  await page.goto("/track/all");
}

// Opens the demo track's Lights tab with three lights, or one on each of the gates `on` and one more on none. The
// picture holds still, so it is the same each time.
async function openDemoLights(page, on = []) {
  const at = on.map((obstacle) => ({ obstacle, level: 1 }));
  const lights = Array.from({ length: on.length ? on.length + 1 : 3 }, (_, idx) => ({ id: `a0000000000${idx + 1}`, name: `Gate ${idx + 1}`, address: `192.168.1.5${idx + 1}`, leds: 74, place: "course", at: at[idx] ?? null, answering: true, heardAtMs: 0 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const status = { lights, moment: "idle" };
  const answers = { "**/api/lights?event=1": status, "**/api/lights/flash?event=1": status, "**/api/saved-looks": [{ id: 1, ...STARTER_LOOK }] };
  await openDemoTrack(page, { layout: false, view: "/lights", answers });
  await page.locator("canvas").waitFor();
  await page.mouse.move(0, 0);
}

// A built-in format built for these pilots, as the server's view of it, before anyone has flown. `classOf` is each one's class,
// by pilot, where the format has classes.
function presetView(key, pilots, classOf = {}) {
  const graph = structuredClone(getPreset(key).graph);
  graph.entered = enteredOf(pilots.map((pilot) => pilot.id), classOf);
  graph.frames.forEach((frame, idx) => {
    frame.sessionId = idx + 1;
  });
  const { graph: fitted } = fitLineups(graph);
  const state = { runs: {}, stops: {}, sessionNames: Object.fromEntries(fitted.frames.map((frame) => [frame.id, frame.label])) };
  const evaluated = { ...evaluateFormat(fitted, state), state };
  const turns = turnsView(fitted, evaluated.ev, state);
  return formatView({
    eventId: EVENT.id,
    graph: fitted,
    entered: graph.entered,
    evaluation: serializeEvaluation(fitted, evaluated),
    sessions: fitted.frames.map(({ id, label, sessionId }) => ({ frame: id, name: label, sessionId, active: false, stop: null, pinned: null, ...turns.get(id) })),
    brackets: Object.entries(BRACKET_NAMES),
    ironmanBrackets: IRONMAN_BRACKETS,
    singleBrackets: SINGLE_BRACKETS,
    teams: [],
    madeUpPilots: pilots.map((pilot) => ({ pilotId: pilot.id, name: pilot.name })),
  });
}

// A club's made-up formats for All formats, each like a built-in one: its name, or none for one that only its events
// have, and the events that used it.
const CLUB_FORMATS = [
  { name: "Club night", like: "one-final", description: "Three rounds, then one final. Done in two hours.", used: [["September club night", "2026-09-16"], ["August club night", "2026-08-19"], ["July club night", "2026-07-15"]] },
  { name: "Summer league", like: "tiered-finals", description: "Each round of the league.", used: [["League round 2", "2026-08-08"], ["League round 1", "2026-06-20"]] },
  { name: null, like: "multigp", used: [["Summer Cup", "2026-07-04"]] },
  { name: null, like: "tiered-finals", used: [["Spring Cup", "2026-03-28"]] },
];

// Opens All formats for the event, among the club's own, the list worked out by the server's own code. With `isNew`
// there are only the built-in ones, and the event has none yet.
async function openAllFormats(page, { isNew = false } = {}) {
  const graphOf = (key) => getPreset(key).graph;
  const own = isNew ? [] : CLUB_FORMATS;
  const saved = own.flatMap(({ name, like, description }, idx) => (name ? [{ id: idx + 1, name, description, graph: graphOf(like) }] : []));
  const neverSaved = { savedFormatId: null, preset: null, changedIn: null };
  const events = own.flatMap(({ name, like, used }, idx) =>
    used.map(([event, day], each) => ({ ...neverSaved, id: 100 + idx * 10 + each, name: event, location: "Riverside", lastRaceAt: `${day}T15:00:00.000Z`, ...(name ? { savedFormatId: idx + 1 } : { preset: like, changedIn: idx + 1 }) }))
  );
  if (!isNew) events.push({ ...neverSaved, id: EVENT.id, name: EVENT.name, location: EVENT.location, lastRaceAt: null, preset: "tiered-finals" });
  const likeOf = (eventId) => own[Math.floor(eventId / 10) - 10].like;
  const raceStore = { listSavedFormats: () => saved, listEventFormats: () => events, getFormat: (eventId) => ({ graph: graphOf(likeOf(eventId)) }) };
  await page.setViewportSize({ width: 1440, height: 800 });
  await answerReads(page, {
    "**/api/events": [EVENT],
    "**/api/events/active": EVENT,
    "**/api/pilots": ROSTER,
    "**/api/events/1/format": isNew ? null : presetView("tiered-finals", ROSTER),
    "**/api/formats": createFormatLibrary({ raceStore }).list(),
    "**/api/events/1/format/build*": { questions: [], notes: [] },
    "**/api/events/1/entrants": { disciplines: [{ key: "out", name: null }], classes: [], entrants: [] },
    "**/api/format-presets/*/format": presetView("tiered-finals", ROSTER),
    "**/api/saved-formats/*/format": presetView("one-final", ROSTER),
  });
  const { toPlay } = createSavedFormatService({ raceStore: { resolveGroupFormat: (eventId, group) => ({ scoringLaps: 3, ...group }) } });
  const counts = createRaceCounts({ savedFormatService: { toPlay } });
  await page.route("**/api/formats/races?*", async (route) => {
    const { pilots, preset, savedFormatId, eventId } = Object.fromEntries(new URL(route.request().url()).searchParams);
    const like = preset ?? (savedFormatId ? own[savedFormatId - 1].like : likeOf(eventId));
    await route.fulfill({ json: { data: await counts.count({ pilots, preset: like }), error: null } });
  });
  await page.goto(isNew ? "/format" : "/format/all");
}

const CATEGORIES = [
  { id: 1, name: "Club Members", pilotIds: [1, 2, 4, 5, 7, 8] },
  { id: 2, name: "Over 40", pilotIds: [2, 3, 7] },
  { id: 3, name: "Beginner", pilotIds: [5, 6] },
];

Object.assign(PICTURES, {
  "choose-a-format": async (page) => {
    await openAllFormats(page, { isNew: true });
    return page.getByRole("region", { name: "Formats" });
  },
  "all-formats": async (page) => {
    await openAllFormats(page);
    await page.getByRole("button", { name: /^Club night/ }).click();
    return page.getByRole("region", { name: "Formats" });
  },
  // 13 pilots, so the C Final has one of them.
  "finals-pilots": async (page) => {
    const pilots = [...ROSTER, { ...ROSTER[0], id: ROSTER.length + 1 }];
    await page.setViewportSize({ width: 1500, height: 900 });
    await answerReads(page, { "**/api/events/active": EVENT, "**/api/pilots": pilots, "**/api/events/1/format": presetView("tiered-finals", pilots) });
    await page.goto("/format?node=finals-seeding");
    await button(page, "Edit").click();
    await button(page, /^Line-ups/).click();
    return page.getByText("All line-ups", { exact: true }).locator("xpath=../../..");
  },
  "taking-turns": async (page) => {
    const classOf = Object.fromEntries(ROSTER.map(({ id }) => [id, id % 2 ? "Pro" : "Sport"]));
    await page.setViewportSize({ width: 1500, height: 900 });
    await answerReads(page, { "**/api/events/active": EVENT, "**/api/pilots": ROSTER, "**/api/events/1/format": presetView("class-qualifying", ROSTER, classOf) });
    await page.goto("/format");
    await button(page, "Edit").click();
    await page.getByRole("link", { name: "Preview" }).click();
    await page.locator("main").getByRole("button", { name: "Pro Qualifying", exact: true }).click();
    return page.getByRole("complementary").getByText("Taking turns", { exact: true }).locator("xpath=ancestor::section[1]");
  },
  "entrants": async (page) => {
    const classOf = ["Pro", "Sport", "Pro", "Sport", "Sport", "Pro", "Sport", "Pro"];
    const entrants = ROSTER.slice(0, classOf.length).map(({ id }, idx) => ({ pilotId: id, disciplines: [["out"], ["out", "d2"], ["d2"]][idx % 3], class: classOf[idx], raced: false, toPlace: false }));
    await page.setViewportSize({ width: 1240, height: 900 });
    await answerReads(page, {
      "**/api/events": [EVENT, PAST_EVENT],
      "**/api/pilots": ROSTER,
      [`**/api/events/${EVENT.id}/entrants`]: { disciplines: [{ key: "out", name: "5-inch" }, { key: "d2", name: "Tinywhoop" }], classes: ["Pro", "Sport"], entrants },
    });
    await page.goto(`/events/${EVENT.id}/entrants`);
    return [button(page, "Add pilots"), page.getByRole("table", { name: "Entrants" }), page.getByRole("region", { name: "Classes" })];
  },
  "all-events": async (page) => {
    await page.setViewportSize({ width: 1200, height: 640 });
    await answerReads(page, { "**/api/events": EVERY_EVENT });
    await page.goto("/events/all");
    await page.getByRole("button", { name: /^Spring Open/ }).click();
    return page.getByRole("region", { name: "Events" });
  },
  "pilot-details": async (page) => {
    const [havoc, ...others] = ROSTER;
    await answerReads(page, { "**/api/pilots": [{ ...havoc, usualClass: "Pro" }, ...others], "**/api/categories": CATEGORIES, "**/api/class-names": ["Pro", "Sport"], "**/api/teams": [{ id: 1, name: "Night Owls", color: "#e8b23a" }], "**/api/pilot-aliases*": [] });
    await page.route(/\/media\/headshot\?/, (route) => route.fulfill({ path: path.join(DEMO, "demo-headshots", FACES[0]) }));
    await page.goto("/roster");
    await button(page, /Havoc/).click();
    return page.getByRole("dialog").locator("> *").first();
  },
  "categories": async (page) => {
    await page.setViewportSize({ width: 1240, height: 900 });
    await answerReads(page, { "**/api/pilots": ROSTER.slice(0, 8), "**/api/categories": CATEGORIES });
    await page.goto("/roster/categories");
    return [page.getByLabel("Search by name or team"), page.getByRole("table", { name: "Pilots and their categories" }), page.getByRole("region", { name: "Categories" })];
  },
  "track-map-trace": async (page) => {
    await openDemoTrack(page, { layout: true });
    await page.getByRole("button", { name: "2D", exact: true }).click();
    const course = page.getByRole("region", { name: "Course", exact: true });
    await course.getByRole("list").getByRole("button", { expanded: false }).nth(2).click();
    return course;
  },
  // On the plain ground, where the gates stand out.
  "track-map-3d": async (page) => {
    await openDemoTrack(page, { layout: false });
    await page.locator("canvas").waitFor();
    await page.getByRole("button", { name: "Day", exact: true }).click();
    // Clear of the button just clicked, which would be drawn as pointed at.
    await page.mouse.move(0, 0);
    return page.getByRole("region", { name: "Course", exact: true });
  },
  "all-tracks": async (page) => {
    await openAllTracks(page);
    await page.getByRole("button", { name: /Hall eight/ }).click();
    return page.getByRole("region", { name: "Tracks" });
  },
  // The page the website shows, as the app has it.
  "track-pilot-view": async (page) => {
    await openDemoTrack(page, { layout: false });
    await button(page, "Share").click();
    const [phone] = await Promise.all([page.waitForEvent("popup"), button(page, "See what pilots see").click()]);
    const address = phone.url();
    await phone.close();
    await page.setViewportSize({ width: 390, height: 720 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(address);
    for (let n = 0; n < 3; n++) await button(page, "Next").click();
    return page.getByRole("main");
  },
  "track-lights": async (page) => {
    await openDemoLights(page);
    return page.getByRole("region", { name: "Course", exact: true });
  },
  "track-lights-match": async (page) => {
    await openDemoLights(page, ["start", "right", "roundabout-in", "roundabout-out", "split-s"]);
    await page.getByRole("button", { name: /^Your lights/ }).click();
    await page.getByRole("button", { name: "Match lights to gates" }).click();
    for (let n = 0; n < 5; n++) await page.getByRole("button", { name: "Skip this light" }).click();
    await page.mouse.move(0, 0);
    return page.getByRole("region", { name: "Course", exact: true });
  },
});

// The overlays, each as a stream shows it: its address, the frame it is drawn from, and `clip` for
// one that is only a band of the screen.
// The race on screen with a last lap each, and a best this race a little off or under their own.
function withLastLaps() {
  const frame = midRace();
  const { lastLapsByPilot = {}, pilots, derived } = frame.normalized;
  derived.pilotDelta = {};
  [[19402, 212], [19655, -184], [21034, 655], [22918, 1310]].forEach(([lapTimeMs, pbDeltaMs], idx) => {
    const { id } = pilots[idx];
    lastLapsByPilot[id] = { lapTimeMs };
    derived.pilotDelta[id] = { pbDeltaMs, pbStatus: pbDeltaMs < 0 ? "personal-best" : "regular" };
  });
  frame.normalized.lastLapsByPilot = lastLapsByPilot;
  return frame;
}

const CANVAS = { width: 1920, height: 1080 };
const OVERLAY_SCALE = 0.72;
const OVERLAYS = {
  "overlay-timing-tower": { route: "/overlay/solo/timing-tower" },
  "overlay-leaderboard": { route: "/overlay/solo/leaderboard" },
  "overlay-pace-cards": { route: "/overlay/solo/pace-cards", frame: withLastLaps, clip: { x: 0, y: 840, width: 1920, height: 240 } },
  "overlay-race-progress": { route: "/overlay/solo/track-bar?chrome=0", frame: midRace, clip: { x: 0, y: 0, width: 1920, height: 220 } },
  "overlay-track-lanes": { route: "/overlay/solo/track-lanes?chrome=0", frame: midRace, clip: { x: 0, y: 0, width: 1920, height: 250 } },
  "overlay-track-map": { route: "/overlay/solo/track-map", frame: midRace },
  "overlay-pace-spread": { route: "/overlay/solo/pace-spread" },
  "overlay-form-chart": { route: "/overlay/solo/form-chart" },
  "overlay-gap-graph": { route: "/overlay/solo/gap-graph", frame: () => buildHeadsUpFrame({ race: "bracket" }) },
  "overlay-bracket": { route: "/overlay/solo/bracket", frame: withBracket },
  "overlay-heat-lineup": { route: "/overlay/solo/heat-lineup" },
  "overlay-race-recap": { route: "/overlay/solo/race-recap" },
  "overlay-team-standings": { route: "/overlay/solo/team-standings", frame: withTeams },
  "overlay-battle": { route: "/overlay/solo/battle?chrome=0&live=0", clip: { x: 0, y: 0, width: 520, height: 150 } },
};

const TEAM_LOGOS = fs.readdirSync(path.join(DEMO, "demo-logos")).filter((file) => file.startsWith("team-"));
// The Raceband channels a heat flies on, for the pilots' colours.
const RACEBAND = [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917];

// Takes one overlay's picture. The fixture's pilots have no faces or colours, so they are given
// the demo's faces, in turn, and a channel's colour each.
async function renderOverlay(browser, name) {
  const { route, frame = feed(), clip = { x: 0, y: 0, ...CANVAS } } = OVERLAYS[name];
  const context = await browser.newContext({ viewport: CANVAS, deviceScaleFactor: OVERLAY_SCALE, baseURL: BASE_URL });
  const page = await context.newPage();
  const imageFor = (folder, files) => (asked) => {
    const id = Number(new URL(asked.request().url()).searchParams.get("id")) || 0;
    return asked.fulfill({ path: path.join(DEMO, folder, files[id % files.length]) });
  };
  await page.route(/:3001\/|\/api\//, (asked) => asked.fulfill({ status: 404, body: "" }));
  await page.route(/\/media\/headshot\?/, imageFor("demo-headshots", FACES));
  await page.route(/\/media\/teamLogo\?/, imageFor("demo-logos", TEAM_LOGOS));
  const drawn = frame();
  drawn.normalized.pilots.forEach((pilot, idx) => {
    pilot.color = colorForFrequency(RACEBAND[idx % RACEBAND.length]);
  });
  await openOnFrame(page, route, drawn, null, 1200);
  await page.screenshot({ path: path.join(OUT_DIR, `${name}.jpg`), clip, type: "jpeg", quality: 82, animations: "disabled" });
  await context.close();
}

// The area that holds every one of `boxes`, and a margin, within a page `pageWidth` wide.
function around(boxes, pageWidth) {
  const x = Math.max(0, Math.min(...boxes.map((box) => box.x)) - MARGIN);
  const y = Math.max(0, Math.min(...boxes.map((box) => box.y)) - MARGIN);
  const right = Math.min(pageWidth, Math.max(...boxes.map((box) => box.x + box.width)) + MARGIN);
  const bottom = Math.max(...boxes.map((box) => box.y + box.height)) + MARGIN;
  return { x, y, width: right - x, height: bottom - y };
}

// Takes one picture: the part of the page its entry answers with, and a margin.
async function render(browser, name) {
  const context = await browser.newContext({ viewport: WINDOW, deviceScaleFactor: SCALE, baseURL: BASE_URL });
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT_MS);
  const parts = [await PICTURES[name](page)].flat();
  await Promise.all(parts.map((part) => part.waitFor()));
  await page.waitForLoadState("networkidle");
  // Off the page's cards, or the one last clicked shows as pointed at.
  await page.mouse.move(0, 0);
  // The boxes below are measured from the window's top, and the picture's from the page's.
  await page.evaluate(() => window.scrollTo(0, 0));
  const clip = around(await Promise.all(parts.map((part) => part.boundingBox())), page.viewportSize().width);
  await page.screenshot({ path: path.join(OUT_DIR, `${name}.png`), clip, animations: "disabled", caret: "hide", fullPage: true });
  await context.close();
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const wanted = process.argv.slice(2);
  const browser = await chromium.launch();
  try {
    const asked = (name) => !wanted.length || wanted.some((part) => name.includes(part));
    for (const name of Object.keys(PICTURES).filter(asked)) {
      await render(browser, name);
      console.log(`${name}.png`);
    }
    for (const name of Object.keys(OVERLAYS).filter(asked)) {
      await renderOverlay(browser, name);
      console.log(`${name}.jpg`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
