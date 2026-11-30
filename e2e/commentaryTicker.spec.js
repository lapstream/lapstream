// The commentary ticker, a lower third (docs/design/race-commentary-log.md, "The ticker
// overlay"), in a real browser at the real canvas size.
//
// The pacing is the unit tests' (frontend/tests/ticker.test.js). What only a page can show is
// the geometry -- the band along the foot of the canvas, a long line wrapping inside it, the
// earlier lines one row each -- and that the timers really run: lines that arrive together
// shown one at a time, and the band cleared when nothing new comes.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const NOW = Date.parse("2026-10-28T12:00:00Z");

// Lines as the commentary wrote them replaying the Dr Ox captures.
const CALL = { kind: "final-lap", text: "Last lap, and it's justsamok in front, 3.2 seconds up on ZippyFPV" };
const WIN = { kind: "winner", text: "justsamok wins it in 1:30.4" };
const RESULT = {
  kind: "result-provisional",
  text:
    "Provisional results of Heat 3: Moxie_FPV with 3 laps in 1:24.8; (SpiralS) with 3 laps in 1:26.1; " +
    "ZippyFPV with 3 laps in 1:37.2; FPVWillco with 3 laps in 1:49.1; BigSplash with just 2 laps in 1:01.0",
};

// The fixture frame with `said` as the commentary's latest lines, in the order given, written
// `agoMs` before NOW.
function frameSaying(said, agoMs = 1000) {
  const frame = buildFeedFrame({ nowMs: NOW });
  const lines = said.map((line, i) => ({ id: 100 + i, atMs: NOW - agoMs, heatId: 101, ...line }));
  frame.normalized.derived.commentary = { lines: lines.reverse() };
  return frame;
}

// The ticker on a page whose clock starts at NOW, fed `said`.
async function openTicker(page, said, query = "") {
  await page.clock.install({ time: NOW });
  await openOnFrame(page, `/overlay/solo/commentary-ticker?bg=0${query}`, frameSaying(said), ".commentary-ticker");
}

const boxOf = (locator) =>
  locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, bottom: r.bottom, height: r.height };
  });
const rowsOf = (locator) =>
  locator.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
const fontSizeOf = (locator) => locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

test("a line is a lower third along the foot of the canvas", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openTicker(page, [CALL]);
  await shoot(page, "commentary-ticker/one-line");

  const band = await boxOf(page.locator(".commentary-ticker"));
  const inset = await page.locator(".overlay-solo").evaluate((el) => {
    const cs = getComputedStyle(el);
    return { side: parseFloat(cs.paddingLeft), bottom: parseFloat(cs.paddingBottom) };
  });
  expect(Math.round(band.left)).toBe(Math.round(inset.side));
  expect(Math.round(1920 - band.right)).toBe(Math.round(inset.side));
  expect(Math.round(1080 - band.bottom)).toBe(Math.round(inset.bottom));

  const line = page.locator(".commentary-ticker__line");
  await expect(line).toHaveText(CALL.text);
  expect(await rowsOf(line)).toBe(1);
  expect(await fontSizeOf(line)).toBe(28);
  expect(errors).toEqual([]);
});

test("a long result wraps inside the band, in its own words alone", async ({ page }) => {
  await openTicker(page, [RESULT]);
  await shoot(page, "commentary-ticker/long-result");

  const line = page.locator(".commentary-ticker__line");
  // No Dashboard mark before it: the line already says it is provisional.
  await expect(line).toHaveText(RESULT.text);
  expect(await rowsOf(line)).toBeGreaterThanOrEqual(2);
  expect(await rowsOf(line)).toBeLessThanOrEqual(3);
  expect(await line.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("lines that arrive together are shown one at a time; three up keeps the two before", async ({ page }) => {
  await openTicker(page, [RESULT, CALL, WIN], "&lines=3");
  const lines = page.locator(".commentary-ticker__line");
  // The first is up on its own, and stays up long enough to read: the rest wait.
  await expect(lines).toHaveCount(1);
  await expect(lines.first()).toContainText("Provisional results of Heat 3");
  await page.clock.runFor(5000);
  await expect(lines).toHaveCount(1);
  await page.clock.runFor(8000);
  await expect(lines).toHaveCount(2);
  await page.clock.runFor(5000);
  await expect(lines).toHaveCount(3);
  await shoot(page, "commentary-ticker/three-lines");

  // The newest at the foot at full size; the two before it a row each, smaller, cut short.
  await expect(lines.last()).toHaveText(WIN.text);
  const earlier = page.locator(".commentary-ticker__line--earlier");
  await expect(earlier).toHaveCount(2);
  for (const row of await earlier.all()) {
    expect(await rowsOf(row)).toBe(1);
    expect(await fontSizeOf(row)).toBe(22);
  }
  expect(await earlier.first().evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test("nothing new clears the band after the set time", async ({ page }) => {
  await openTicker(page, [WIN], "&clear=5");
  await page.clock.runFor(3000);
  await expect(page.locator(".commentary-ticker")).toBeVisible();
  await page.clock.runFor(3000);
  await expect(page.locator(".commentary-ticker")).toHaveCount(0);
});

test("opening it mid-event shows nothing of the backlog", async ({ page }) => {
  await page.clock.install({ time: NOW });
  await openOnFrame(page, "/overlay/solo/commentary-ticker?bg=0", frameSaying([CALL, WIN], 60000), null);
  await expect(page.locator(".overlay-widget--commentary-ticker")).toHaveCount(1);
  // Well inside the time a line stays up, so a backlog line shown on arrival would still be there.
  await page.clock.runFor(1000);
  await expect(page.locator(".commentary-ticker")).toHaveCount(0);
});
