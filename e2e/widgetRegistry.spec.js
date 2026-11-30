// Every widget in the registry must actually mount on its own.
//
// This is the guard for the thing the widget refactor was for: a graphic is only
// scene-mountable if it takes its feed from the page's provider, its options from props,
// and touches neither the document body nor the live signal. All four failures look the
// same from the outside -- the widget renders -- so nothing but loading it catches them.
//
// The list is read out of registry.js (fixtures/registryNames.js), so a widget added to the
// registry is covered without anyone remembering to add it.
const { test, expect } = require("@playwright/test");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { openOnFrame, settle } = require("./fixtures/openOverlay");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { registryNames } = require("./fixtures/registryNames");
const { shoot } = require("./fixtures/shoot");

const NAMES = registryNames();

test("the registry parses and holds every widget", () => {
  // A sanity check on the parsing above: if the registry's shape ever changes, this fails
  // loudly instead of silently testing nothing.
  expect(NAMES.length).toBeGreaterThanOrEqual(11);
  expect(NAMES).toContain("timing-tower");
  expect(NAMES).toContain("pilot-grid");
  // `session-ribbon` used to be here. It was split into `session-title` and `race-status`
  // when the pilot grid's header band became a three-widget strip with the race progress
  // bar between them.
  expect(NAMES).toContain("session-title");
});

for (const name of NAMES) {
  test(`${name} mounts on its own`, async ({ page }) => {
    const errors = trackConsoleErrors(page);

    await openOnFrame(page, `/overlay/solo/${name}`, buildFeedFrame(), ".overlay-widget", 900);
    await shoot(page, `widgets/${name}`);

    // Rendered, and only once. A widget that still carried its old page's chrome would
    // draw a second live signal, which is invisible until someone looks closely.
    await expect(page.locator(".overlay-widget")).toHaveCount(1);
    expect(await page.locator(".live-signal").count()).toBe(1);
    expect(errors).toEqual([]);
  });
}

// The composite case: several widgets on one canvas, which is what a scene is. Anything
// that reads the URL for itself, claims the document body, or opens its own socket shows
// up here rather than in the single-widget checks above.
test("a scene mounts several widgets on one canvas without conflict", async ({ page }) => {
  const errors = trackConsoleErrors(page);

  let sockets = 0;
  await page.routeWebSocket(/^ws:\/\//, (ws) => {
    sockets += 1;
    ws.send(JSON.stringify(buildFeedFrame()));
  });
  await page.goto("/overlay/quad");
  await page.waitForSelector(".timing-tower__row", { timeout: 15_000 });
  await settle(page, ".overlay-widget");

  // Three real widgets and an empty slot today; the point is that the count of widgets
  // does not change the count of sockets or of live signals.
  expect(await page.locator(".overlay-widget").count()).toBeGreaterThanOrEqual(2);
  expect(await page.locator(".live-signal").count()).toBe(1);
  expect(errors).toEqual([]);

  // Under `npm run dev` React's StrictMode double-invokes effects, so the absolute number
  // is 2 rather than 1. What must hold is that a four-slot canvas opens no more than a
  // one-widget page does.
  const soloSockets = await (async () => {
    let n = 0;
    await page.routeWebSocket(/^ws:\/\//, (ws) => {
      n += 1;
      ws.send(JSON.stringify(buildFeedFrame()));
    });
    await page.goto("/overlay/solo/timing-tower");
    await page.waitForSelector(".timing-tower__row", { timeout: 15_000 });
    await settle(page, ".overlay-widget");
    return n;
  })();
  expect(sockets).toBeLessThanOrEqual(soloSockets);
});
