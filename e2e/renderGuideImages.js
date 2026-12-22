// Takes the user guide's pictures of the app, into guide/public/images/<name>.png. Run it after
// changing how a page in one looks, or to add one, with the dev server up:
//
//   npm run guide:images                every one
//   npm run guide:images -- fpvgate     just those whose name contains "fpvgate"
//
// Drawn from the specs' made-up timers and races, with the pages' reads answered here and nothing
// saved. Not a spec: nothing should fail when a picture goes out of date.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { feedSockets, controlFrame } = require("./fixtures/feedSockets");
const { controlStatus, timerStatus } = require("./fixtures/raceBarStatus");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { STOPPED, RUNNING, answerSettings, answerTimers, fpvgateTimer, laprfTimer, receiversOf, timerSlotsOf } = require("./fixtures/timingPage");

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

// The Timing page with race control running on `timer`, its records arriving.
async function openRunning(page, { type, address, key, ...timer }, name) {
  await openTiming(page, { source: "race-control", ...RUNNING, raceControlTimers: [{ type, address }] }, {
    timers: [{ type, address, key, ...timer }],
    status: controlStatus({ timer: timerStatus(undefined, { key, name }) }),
  });
  await page.getByText("Records arriving").waitFor();
}

// A LapRF whose backgrounds were measured a few minutes ago.
function measuredLapRF() {
  const timer = laprfTimer("192.168.1.10");
  const timerSlots = timerSlotsOf([843, 969, 908, 909, 859, 954, 1009, 947]).map((timerSlot) => ({ ...timerSlot, measuredAtMs: Date.now() - 4 * 60_000 }));
  return { ...timer, setup: { ...timer.setup, timerSlots, receivers: receiversOf() } };
}

// The timer's settings without the notes beside its table, which the guide says in full.
const setupTable = (page) => page.getByRole("table").locator("xpath=ancestor::div[2]");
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
    await page.getByLabel("The LapRF's address").fill("192.168.1.10");
    return steps(page);
  },
  "fpvgate-address": async (page) => {
    await chooseHowTimed(page, /^Race control/);
    await button(page, /FPVGate/).click();
    return steps(page);
  },
  "laprf-running": async (page) => {
    await openRunning(page, measuredLapRF(), "LapRF 8-Way");
    return [page.getByRole("region", { name: "How the races are timed" }), page.getByRole("tablist").locator("..")];
  },
  "laprf-setup": async (page) => {
    await openRunning(page, measuredLapRF(), "LapRF 8-Way");
    return setupTable(page);
  },
  "fpvgate-setup": async (page) => {
    await openRunning(page, fpvgateTimer(), "FPVGate");
    return setupTable(page);
  },
  "race-control-lane": async (page) => {
    await openRaceControl(page, { count: 3, size: { width: 1100, height: 800 } });
    return page.locator("[data-lane='1']");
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
    return page.locator("[data-slot=card]", { has: page.getByText("What's arriving", { exact: true }) });
  },
};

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
    for (const name of Object.keys(PICTURES).filter((key) => !wanted.length || wanted.some((part) => key.includes(part)))) {
      await render(browser, name);
      console.log(`${name}.png`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
