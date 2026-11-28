"use strict";

// Stages the server for packaging in staging/server, for `extraResources` to ship: a copy of
// server/ without its tests, its config.json or its dev dependencies. The packaged app runs the
// server on Electron's own Node; better-sqlite3's addon is built on Node-API (since 13.0), so the
// one installed for the system Node loads there too, which the check below confirms. Run by
// `npm run dist` before electron-builder.

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ELECTRON_DIR = path.resolve(__dirname, "..");
const SERVER = path.resolve(ELECTRON_DIR, "../server");
const STAGE = path.join(ELECTRON_DIR, "staging", "server");
const SKIP = new Set(["tests", "config.json"]);
const electronVersion = require(path.join(ELECTRON_DIR, "node_modules/electron/package.json")).version;
const electronExe = require(path.join(ELECTRON_DIR, "node_modules/electron"));

// Runs a command, failing the build with its output if it fails.
function run(cmd, args, cwd, env = {}) {
  execFileSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...env }, shell: process.platform === "win32" && cmd === "npm" });
}

function main() {
  fs.rmSync(STAGE, { recursive: true, force: true });
  fs.cpSync(SERVER, STAGE, {
    recursive: true,
    filter: (src) => !SKIP.has(path.relative(SERVER, src).split(path.sep)[0]),
  });
  // Offline: the copied node_modules already holds everything; this only drops dev dependencies.
  run("npm", ["prune", "--omit=dev"], STAGE);

  const addonDir = path.join(STAGE, "node_modules", "better-sqlite3");

  // The check the packaged app depends on: Electron's Node opens a database with the staged addon.
  run(electronExe, ["-e", `new (require(${JSON.stringify(addonDir)}))(":memory:").close()`], STAGE, { ELECTRON_RUN_AS_NODE: "1" });
  console.log(`Staged the server for Electron ${electronVersion} in ${path.relative(ELECTRON_DIR, STAGE)}`);
}

main();
