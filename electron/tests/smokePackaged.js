"use strict";

// Smoke test for a packaged build (electron/dist/win-unpacked or linux-unpacked, from
// `npm run dist`, or `npm --prefix electron run dist -- --dir` without the installer or
// AppImage). Starts the packaged API server and static UI server the way main.js does -- the
// packaged Electron binary running as Node, from the packaged paths -- against a scratch data folder, then checks the API answers
// /healthz, the database is opened, the UI serves its page and a script, the UI passes /api
// through to the API, the admin password can be reset and set, and the launcher window's styles
// and fonts are packaged. Exits non-zero on any failure. Opens no window: the app only
// starts its servers from a click, so this runs the two server processes itself.

const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const [folder, exeName] = process.platform === "win32" ? ["win-unpacked", "Lapstream.exe"] : ["linux-unpacked", "lapstream"];
const unpacked = path.resolve(__dirname, "../dist", folder);
const exe = path.join(unpacked, exeName);
const resources = path.join(unpacked, "resources");
// Off the dev ports, so a dev server already running doesn't answer for the packaged one.
const API_PORT = Number(process.env.SMOKE_API_PORT) || 3101;
const UI_PORT = Number(process.env.SMOKE_UI_PORT) || 3100;

// Starts one packaged server script with Electron as Node, logging its output under `name`.
function start(name, script, env) {
  const child = spawn(exe, [script], {
    cwd: path.dirname(script),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (d) => process.stdout.write(`[${name}] ${d}`));
  child.stderr.on("data", (d) => process.stderr.write(`[${name}] ${d}`));
  return child;
}

// Polls `url` until it answers, or fails after `timeoutMs`.
async function waitFor(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      return await fetch(url);
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(`${url} never answered: ${lastError && lastError.message}`);
}

// Kills a child and everything it started.
function stop(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
  else child.kill("SIGTERM");
}

// Checks every stylesheet the launcher window links from ../frontend, and the .woff2 fonts each
// one loads, is packaged where the link finds it: resources/frontend, beside app.asar
// (electron-builder.js). Reads index.html from source, the copy packaged into app.asar.
function assertLauncherStyles() {
  const page = fs.readFileSync(path.resolve(__dirname, "../index.html"), "utf8");
  const sheets = [...page.matchAll(/href="\.\.\/(frontend\/[^"]+\.css)"/g)].map((m) => m[1]);
  assert.ok(sheets.length > 0, "the launcher links its styles from ../frontend");
  for (const sheet of sheets) {
    const file = path.join(resources, sheet);
    assert.ok(fs.existsSync(file), `the launcher's ${sheet} is packaged`);
    for (const [, font] of fs.readFileSync(file, "utf8").matchAll(/url\((\.\/files\/[^)]+\.woff2)\)/g)) {
      assert.ok(fs.existsSync(path.join(path.dirname(file), font)), `${sheet}'s ${font} is packaged`);
    }
  }
}

async function main() {
  assert.ok(fs.existsSync(exe), `No packaged build at ${unpacked}; run \`npm run dist\` first`);
  assert.ok(fs.existsSync(path.join(resources, "THIRD_PARTY_NOTICES.txt")), "the third-party licences ship with the app");
  ["LICENSE.txt", "NOTICE.txt", "GUIDE_LICENSE.txt"].forEach((file) => assert.ok(fs.existsSync(path.join(resources, file)), `${file} ships with the app`));
  assertLauncherStyles();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lapstream-smoke-"));
  const api = start("api", path.join(resources, "app.asar.unpacked", "server", "index.js"), {
    APP_ROLE: "combined",
    DB_PATH: path.join(dataDir, "db.sqlite"),
    SETTINGS_PATH: path.join(dataDir, "config.json"),
    WS_PORT: String(API_PORT),
  });
  const ui = start("ui", path.join(resources, "app.asar.unpacked", "server", "staticServer.js"), {
    FRONTEND_PORT: String(UI_PORT),
    FRONTEND_DIST: path.join(resources, "frontend-dist"),
    WS_PORT: String(API_PORT),
  });
  try {
    const health = await waitFor(`http://localhost:${API_PORT}/healthz`);
    assert.strictEqual(health.status, 200, "/healthz");
    const page = await waitFor(`http://localhost:${UI_PORT}/`);
    const html = await page.text();
    assert.strictEqual(page.status, 200, "the UI's page");
    const script = html.match(/<script[^>]+src="([^"]+)"/);
    assert.ok(script, "the page loads a script");
    const asset = await fetch(`http://localhost:${UI_PORT}${script[1]}`);
    assert.strictEqual(asset.status, 200, `the UI's script ${script[1]}`);
    // A client-side route falls back to the page, as an OBS overlay URL needs.
    const overlay = await fetch(`http://localhost:${UI_PORT}/overlay/solo/leaderboard`);
    assert.strictEqual(overlay.status, 200, "an overlay route");
    // The pages call the API on their own origin; a read and a write go through the UI server.
    // The user guide, built into the frontend's files, with its own page for a dead link.
    const guide = await fetch(`http://localhost:${UI_PORT}/guide/`);
    assert.strictEqual(guide.status, 200, "the user guide");
    assert.match(await guide.text(), /Guide for running an event/, "the guide's own home page, not the app's");
    const guidePage = await fetch(`http://localhost:${UI_PORT}/guide/reference/format.html`);
    assert.strictEqual(guidePage.status, 200, "a page of the guide");
    const deadLink = await fetch(`http://localhost:${UI_PORT}/guide/no-such-page.html`);
    assert.strictEqual(deadLink.status, 404, "a guide page that doesn't exist");
    assert.match(await deadLink.text(), /<title>404 \| /, "the guide's own not-found page");

    const status = await fetch(`http://localhost:${UI_PORT}/api/status`);
    assert.strictEqual(status.status, 200, "/api/status through the UI server");
    const write = (headers = {}) =>
      fetch(`http://localhost:${UI_PORT}/api/pilots`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ name: "Smoke Pilot" }),
      });
    assert.strictEqual((await write()).status, 401, "a write needs a sign-in");
    // The reset script, run as the launcher runs it, gives a set-up code; setting the admin
    // password with it through the UI server signs in.
    const reset = spawnSync(exe, [path.join(resources, "app.asar.unpacked", "server", "bin", "resetAdmin.js")], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", DB_PATH: path.join(dataDir, "db.sqlite") },
      encoding: "utf8",
    });
    const code = /Admin set-up code: (\S+)/.exec(reset.stdout)?.[1];
    assert.ok(code, `the reset script prints a set-up code (${reset.stderr.trim()})`);
    const setup = await fetch(`http://localhost:${UI_PORT}/api/auth/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, name: "Smoke", password: "smoke-pass" }),
    });
    assert.strictEqual(setup.status, 200, "setting the admin password through the UI server");
    const created = await write({ Cookie: setup.headers.get("set-cookie").split(";")[0] });
    assert.strictEqual(created.status, 200, "a signed-in write through the UI server");
    assert.ok((await created.json()).data?.id, "the write reached the API");
    assert.ok(fs.existsSync(path.join(dataDir, "db.sqlite")), "the database is in the data folder");
    console.log("Packaged smoke test passed");
  } finally {
    stop(api);
    stop(ui);
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
