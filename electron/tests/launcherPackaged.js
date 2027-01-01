"use strict";

// Tries a packaged build's launcher window, on a scratch data folder: Start runs the app's own server
// whatever folder the app is started from, and the window opens web addresses in the browser and nothing
// anywhere else. Needs ports 3000 and 3001, which the app always uses. On Linux the window isn't shown.

const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron } = require("@playwright/test");
const { exe } = require("./packagedApp");

const DASHBOARD = "http://localhost:3000";

// What `check()` gives once it gives something, or null after 30 seconds of nothing.
async function until(check) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const found = await check();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

async function main() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lapstream-launcher-"));
  // A stray .env, as a download might bring, naming another program to run the server with. This one runs
  // nothing, so a launcher that heeds it has no dashboard.
  const startedFrom = path.join(scratch, "started-from");
  fs.mkdirSync(startedFrom);
  const other = path.join(startedFrom, "other-program");
  fs.writeFileSync(other, "", { mode: 0o755 });
  fs.writeFileSync(path.join(startedFrom, ".env"), `BACKEND_NODE=${other}\n`);

  const app = await _electron.launch({
    executablePath: exe,
    args: [`--user-data-dir=${path.join(scratch, "data")}`, ...(process.platform === "linux" ? ["--ozone-platform=headless"] : [])],
    cwd: startedFrom,
  });
  try {
    const page = await app.firstWindow();
    // What the launcher says went wrong, in its message boxes.
    const problems = [];
    page.on("dialog", (dialog) => {
      problems.push(dialog.message());
      dialog.dismiss().catch(() => {});
    });
    // The hidden window is too small to click in.
    await page.setViewportSize({ width: 1200, height: 900 });
    await app.evaluate(({ shell }) => {
      globalThis.sentToBrowser = [];
      shell.openExternal = async (url) => globalThis.sentToBrowser.push(url);
    });
    const sentToBrowser = () => app.evaluate(() => globalThis.sentToBrowser);

    await page.evaluate(() => Promise.allSettled(["file:///etc/hosts", "ms-settings:", "not an address"].map((url) => window.electronAPI.openExternal(url))));
    assert.deepStrictEqual(await sentToBrowser(), [], "only web addresses are opened");

    await page.locator("#start").click();
    await page.locator("#localLink").click({ button: "middle" });
    // The page server is up before the race server, and answers 502 for it until then.
    const dashboardStatus = () => fetch(`${DASHBOARD}/api/status`).then((res) => res.ok && res.status, () => null);
    const status = await until(async () => (problems.length ? "none" : dashboardStatus()));
    assert.deepStrictEqual([status, problems], [200, []], "Start runs the app's own server, not one a .env names");
    assert.deepStrictEqual((await sentToBrowser()).map((url) => new URL(url).origin), [DASHBOARD], "a middle click opens the dashboard in the browser");
    assert.strictEqual(app.windows().length, 1, "and in no window of the app's");

    await page.locator("#stop").click();
    await page.locator("#start").waitFor();

    // Asked of the app rather than the page, as Playwright waits for a page that was going somewhere.
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0].webContents.once("will-navigate", (event) => (globalThis.leaving = event.defaultPrevented ? "refused" : "allowed"));
    });
    page.evaluate((url) => location.assign(url), DASHBOARD).catch(() => {});
    assert.strictEqual(await until(() => app.evaluate(() => globalThis.leaving)), "refused", "the launcher's window stays on its own page");
    console.log("Packaged launcher test passed");
  } finally {
    // An app left on another page may never close by itself.
    const killing = setTimeout(() => app.process().kill("SIGKILL"), 10000);
    await app.close();
    clearTimeout(killing);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
