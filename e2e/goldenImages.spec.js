// Golden images: each overlay widget drawn from a fixed frame, compared with a saved picture
// of it, so any visual change fails until someone has looked at it. The geometry specs catch
// what they measure; this catches everything else -- a colour, a weight, a border.
//
// A deliberate design change means saving its images again:
//   npm run test:e2e -- e2e/goldenImages.spec.js --update-snapshots
// and committing them with the change. Playwright keeps a set per OS, as each
// draws the same font a little differently: save the images again on Windows and on Linux.
//
// What makes a picture repeat exactly:
//  - The frame and the page share one frozen moment (`NOW`), so the race clock and the track
//    markers come out the same on every run.
//  - The frame has arrived before the clock is paused, as the widget mounts on its placeholder
//    first. It says it is a minute old already, so the live signal is red whenever it lands.
//  - The page is linked to the feed. Pausing the clock jumps it most of a minute, which the page
//    takes for a dead connection and opens another (frontend/lib/feedLink.js).
//  - The background photo is off (`?bg=0`): the pictures are of the graphic, not the photo.
//  - Nothing comes from the database. The API is answered 404 for everything (headshots, the
//    active event's overlay CSS, team colours, the video slot order) but the fixture's logos,
//    which come from the demo's files, so the pictures are of the fixture alone, whatever the
//    database the dev server runs on holds.
//  - The animations are run to rest by hand. framer-motion drives its springs off the page's
//    clock, which is faked and run forward, but plays its fades as Web Animations on the real
//    one; and a row fading out keeps its space until the fade ends. So each round finishes
//    every Web Animation, lets React remove what they held, then runs the clock forward.
//  - The graphic is drawn afresh once at rest (`redraw`), not left as its last moving frame.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { answerFeed, darken, waitForFrame } = require("./fixtures/openOverlay");
const { routeLogos } = require("./fixtures/logos");
const { registryNames } = require("./fixtures/registryNames");

const NOW = Date.parse("2026-10-08T12:00:00Z");
const SETTLE_ROUNDS = 3;
// Long enough for a spring to come to rest.
const ROUND_MS = 2000;

// Runs every animation on the page to rest, arriving at NOW.
async function settle(page) {
  await page.clock.pauseAt(NOW - SETTLE_ROUNDS * ROUND_MS);
  for (let round = 0; round < SETTLE_ROUNDS; round++) {
    await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
    // Real time, for the promises the finished animations resolve and React's commit: the
    // page's own clock is paused, so there is nothing on it to wait for.
    // eslint-disable-next-line no-restricted-syntax
    await page.waitForTimeout(100);
    await page.clock.runFor(ROUND_MS);
  }
}

// Draws the graphic again from nothing. The track markers have `will-change`, so Chromium keeps
// each one's drawing from while it moved, and its edges and text come out one of two ways for the
// same final position. A frame hidden and without `will-change` drops those drawings. Not
// `display: none`: the track map would measure no room, and put its markers back on the line.
async function redraw(page) {
  const hidden = await page.addStyleTag({ content: ".overlay-root * { visibility: hidden !important; will-change: auto !important; }" });
  await page.screenshot();
  await hidden.evaluate((tag) => tag.remove());
}

// What a widget's URL needs for its picture to show anything. The ticker clears 20 s after a
// line goes up, and the clock runs a minute between the frame arriving and the picture.
const QUERY = { "commentary-ticker": "&clear=0" };
// How far a pixel's colour may move and still match (pixelmatch's YIQ distance, 0 to 1).
// Playwright's default, 0.2, passed every graphic through the change that mixed the derived
// tokens from the theme; 0.1 still passed 23 of 25, 0.05 failed all of them.
const COLOUR_THRESHOLD = 0.05;

for (const name of registryNames()) {
  test(`${name} looks as it did`, async ({ page }) => {
    const frame = buildFeedFrame({ nowMs: NOW });
    frame.status = { ...frame.status, ageMs: 60_000 };
    // The server's media (on 3001) and its API (/api on the page's own origin): the frame is
    // all the overlay gets.
    await page.route(/:3001\/|\/api\//, (route) => route.fulfill({ status: 404, body: "" }));
    // Except the fixture's logos, answered from the demo's files (registered last, so asked first).
    await routeLogos(page);
    await page.clock.install({ time: NOW - 60_000 });
    await answerFeed(page, frame);
    await page.goto(`/overlay/solo/${name}?bg=0${QUERY[name] || ""}`);
    await waitForFrame(page);
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    await expect(page.locator(".live-signal--lost")).toHaveCount(0);
    await darken(page);
    await redraw(page);
    await expect(page).toHaveScreenshot(`${name}.png`, {
      animations: "disabled",
      caret: "hide",
      threshold: COLOUR_THRESHOLD,
      maxDiffPixels: 0,
    });
  });
}
