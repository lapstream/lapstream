// Playwright config for the overlay screenshot tests.
//
// Overlay bugs are overwhelmingly geometric -- a gridline out of step with the dots below
// it, a label colliding with the column beside it, rows clipping out of a quadrant. None
// of that is visible in the source, and until now the frontend had no way to catch it at
// all (see AGENTS.md). These tests open a real browser at the real canvas size and take a
// picture that can be looked at.
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./e2e",
  // Deliberately not "tests": server/ and electron/ both have a `tests/` directory of
  // node:test unit tests, and these are neither -- they need a browser and a running app.
  outputDir: "./.playwright",
  // Every test gets its own page, and nearly all feed it a fixture frame rather than the dev
  // server's race, so they run in parallel. The few that read the live feed only read it,
  // and the admin pages' writes are answered in the test, never sent.
  fullyParallel: true,
  // Leaves a core for the dev server, which every worker loads pages from.
  workers: 3,
  reporter: [["list"]],

  use: {
    baseURL: "http://localhost:3000",
    // The canvas the overlays are pinned to. Playwright does not drive a real OS window,
    // so this is honoured exactly -- unlike a browser window, which the display clamps to
    // its work area and silently hands back something smaller.
    viewport: { width: 1920, height: 1080 },
    // 1:1 with the canvas: a HiDPI scale factor would produce images that no longer match
    // the pixel dimensions of the OBS browser source.
    deviceScaleFactor: 1,
    screenshot: "off",
    trace: "retain-on-failure",
  },

  // Plain chromium, deliberately NOT `devices["Desktop Chrome"]`. A device preset carries
  // its own viewport (1280x720), and project-level `use` beats the global one -- so
  // spreading a device here silently threw away the 1920x1080 canvas above and captured
  // everything at the wrong size, with the relative geometry checks still passing.
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],

  // Attaches to a dev server that is already up rather than starting a second one.
  //
  // Not a convenience: `npm run dev` binds :3000 with `--strictPort` and :3001 outright,
  // so a second instance does not fail quietly -- vite exits, concurrently tears the pair
  // down, and nodemon reports "app crashed - waiting for file changes". `reuseExistingServer`
  // is what stops a test run from doing that to a dev server someone is using.
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
