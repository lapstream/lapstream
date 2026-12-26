// How fast the Race control page draws a long race (docs/design/race-control.md, "Drawing speed"):
// eight pilots 50 minutes in, followed live while their signal comes in at 15 times real time,
// then the whole race fitted and zoomed.
// The page's frames and long tasks are measured in the page itself.
const { test, expect } = require("@playwright/test");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

const RACE_MS = 50 * 60_000;
const SPEED = 15;
// Race control sends the signal five times a second.
const BATCH_MS = 200;
const BATCHES = 30;
// The longest the page may stall. Measured on the dev machine (17 Nov): following live, no task
// over 50 ms and frames 33 ms apart at most; zooming in from the whole 50 minutes, 55 to 76 ms a
// step; moving along, nothing over 50 ms. The limits leave room for a full run's three workers
// and still catch a draw that crawls.
const STALL_MS = 200;
const ZOOM_STALL_MS = 250;

// In the page before its own scripts: its EventSource wrapped, so the test can hand its listeners
// events as if from race control's stream (`__sendStream`), and every long task kept.
function wrapStream() {
  const Real = window.EventSource;
  const streams = [];
  window.EventSource = class extends Real {
    constructor(url) {
      super(url);
      this.handlers = {};
      streams.push(this);
    }
    addEventListener(type, handler, options) {
      (this.handlers[type] ??= []).push(handler);
      super.addEventListener(type, handler, options);
    }
  };
  window.__sendStream = (type, data) => streams.forEach((stream) => (stream.handlers[type] ?? []).forEach((handler) => handler({ data: JSON.stringify(data) })));
  window.__longTasks = [];
  new PerformanceObserver((list) => window.__longTasks.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: "longtask" });
}

// In the page: the signal played on from `fromMs` at `speed` times real time, a batch every
// `batchMs`, `batches` times, every timer slot at its background; the gaps between frames
// meanwhile, and the long tasks.
async function playFast({ fromMs, speed, batchMs, batches }) {
  const frames = [];
  let playing = true;
  const tick = (atMs) => {
    frames.push(atMs);
    if (playing) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const tasksFrom = window.__longTasks.length;
  let atMs = fromMs;
  for (let batch = 0; batch < batches; batch += 1) {
    const readings = [];
    for (const untilMs = atMs + batchMs * speed; atMs < untilMs; atMs += 50) readings.push([atMs, 900, 900, 900, 900, 900, 900, 900, 900]);
    window.__sendStream("signal", { readings, splits: [] });
    await new Promise((resolve) => setTimeout(resolve, batchMs));
  }
  playing = false;
  const gaps = frames.slice(1).map((at, idx) => at - frames[idx]);
  return { frames: frames.length, longestGap: Math.max(...gaps), longTasks: window.__longTasks.slice(tasksFrom) };
}

// The long tasks `act` sets off in the page, once it has had `settleMs` to finish.
async function longTasksOf(page, act, settleMs = 1000) {
  const from = await page.evaluate(() => window.__longTasks.length);
  await act();
  // The window is the measurement: long tasks are counted over real time.
  // eslint-disable-next-line no-restricted-syntax
  await page.waitForTimeout(settleMs);
  return page.evaluate((idx) => window.__longTasks.slice(idx), from);
}

// A team endurance race's rules: 50 minutes, then the lap you're on.
const ENDURANCE = { laps: null, timeLimitMs: RACE_MS, windowMs: 90_000, minLapMs: 5000 };

test("50 minutes into a race of eight pilots, the page follows it live at 15 times speed without dropping a frame", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(wrapStream);
  const nowMs = Date.now();
  await openRaceControl(page, { count: 8, nowMs, racedMs: RACE_MS, rules: ENDURANCE });
  await expect(page.locator("[data-lane] path.stroke-signal")).toHaveCount(8, { timeout: 30_000 });

  const followed = await page.evaluate(playFast, { fromMs: nowMs + 50, speed: SPEED, batchMs: BATCH_MS, batches: BATCHES });
  expect(followed.longestGap, JSON.stringify(followed)).toBeLessThan(STALL_MS);
  expect(followed.longTasks.every((ms) => ms < STALL_MS), JSON.stringify(followed)).toBe(true);
  await expect(page.getByText(/Showing 4\d:\d\d to 5[12]:\d\d/)).toBeVisible();
  await shoot(page, "race-control/endurance-following-1280");
});

test("a finished 50-minute race of eight pilots opens fitted to the whole race, and zooms and moves along quickly", async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(wrapStream);
  await openRaceControl(page, { count: 8, racedMs: RACE_MS + 60_000, rules: ENDURANCE, heat: true, state: "ended" });
  await expect(page.locator("[data-lane] path.stroke-signal")).toHaveCount(8, { timeout: 30_000 });
  await expect(page.getByText(/Showing 0:00 to 51:\d\d/)).toBeVisible();
  await shoot(page, "race-control/endurance-fit-1280");

  const lanes = await page.locator("[data-lanes]").boundingBox();
  await page.mouse.move(lanes.x + lanes.width * 0.6, lanes.y + 40);
  const wheel = (key, deltaY) => async () => {
    await page.keyboard.down(key);
    for (let step = 0; step < 8; step += 1) await page.mouse.wheel(0, deltaY);
    await page.keyboard.up(key);
  };
  const zoom = await longTasksOf(page, wheel("Control", -100));
  expect(zoom.every((ms) => ms < ZOOM_STALL_MS), `zooming: ${zoom}`).toBe(true);
  await expect(page.getByText(/Showing 0:00 to 51:\d\d/)).toHaveCount(0);
  const along = await longTasksOf(page, wheel("Shift", 200));
  expect(along.every((ms) => ms < STALL_MS), `moving along: ${along}`).toBe(true);
  await shoot(page, "race-control/endurance-zoomed-1280");
});
