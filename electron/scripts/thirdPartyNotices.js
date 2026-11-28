"use strict";

// Writes notices/THIRD_PARTY_NOTICES.txt: the licence of every production dependency the
// packaged app ships -- the server's, the frontend's (bundled into its build, fonts
// included), the user guide's and the Electron app's own -- for `extraResources` to put beside
// the app. Run by `npm run dist` before electron-builder, after the guide is built. Reads what
// `npm ls` says is installed, so it needs no network. Electron's and Chromium's own licences are
// shipped by electron-builder.
//
// The guide's are only the packages its built pages ship, which its build lists in
// guide/.vitepress/shipped-packages.json: VitePress's whole tree (its build tools, the page
// renderer) is far larger than what reaches the browser.
//
// Also refuses to write them, failing the build, when a dependency's licence isn't one the app's
// own (AGPL-3.0-or-later, NOTICE.md) can include: a new licence is checked by hand and added to
// COMPATIBLE, so nothing incompatible ships unnoticed.

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "../..");
const PACKAGES = ["server", "frontend", "electron"];
const GUIDE_SHIPPED = path.join(ROOT, "guide/.vitepress/shipped-packages.json");
const OUT = path.resolve(__dirname, "../notices/THIRD_PARTY_NOTICES.txt");
const LICENCE_FILE = /^(licen[sc]e|copying|notice)(\.(md|txt|markdown))?$/i;

// The licences, as SPDX ids, that code combined with AGPL-3.0-or-later may be under: the
// permissive ones, MPL-2.0 (which allows combining with the GNU licences, section 3.3), the GNU
// licences themselves, and the OFL for the fonts, which may be bundled with any software.
const COMPATIBLE = new Set([
  "0BSD",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "CC0-1.0",
  "ISC",
  "MIT",
  "MPL-2.0",
  "OFL-1.1",
  "Unlicense",
  "WTFPL",
  "GPL-3.0-only",
  "GPL-3.0-or-later",
  "LGPL-3.0-only",
  "LGPL-3.0-or-later",
  "AGPL-3.0-only",
  "AGPL-3.0-or-later",
]);

// Whether an SPDX expression ("MIT", "(MIT OR Apache-2.0)") allows the app to include it: any
// one choice of an OR will do, and every part of an AND must be allowed. Expressions here are
// flat, so AND binding tighter than OR is all the grammar needed.
function compatible(expression) {
  const choices = expression.replace(/[()]/g, "").split(/\s+OR\s+/);
  return choices.some((choice) => choice.split(/\s+AND\s+/).every((id) => COMPATIBLE.has(id.trim())));
}

// The installed directories of one package's production dependencies, all levels deep.
function productionDirs(pkg) {
  const listing = execFileSync("npm", ["ls", "--omit=dev", "--all", "--parseable"], {
    cwd: path.join(ROOT, pkg),
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  return listing.split(/\r?\n/).slice(1).filter(Boolean);
}

// A dependency's name, version, licence and licence text, or null when it has no package.json.
function noticeOf(dir) {
  const manifestPath = path.join(dir, "package.json");
  if (!fs.existsSync(manifestPath)) return null;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const licence = typeof manifest.license === "string" ? manifest.license : manifest.license?.type || "UNKNOWN";
  const files = fs.readdirSync(dir).filter((name) => LICENCE_FILE.test(name)).sort();
  const text = files.map((name) => fs.readFileSync(path.join(dir, name), "utf8").trim()).join("\n\n");
  return { id: `${manifest.name}@${manifest.version}`, licence, text };
}

// The installed directories of the packages the built guide ships.
function guideDirs() {
  if (!fs.existsSync(GUIDE_SHIPPED)) throw new Error("The guide hasn't been built: run `npm run build` first, which lists what it ships.");
  return JSON.parse(fs.readFileSync(GUIDE_SHIPPED, "utf8")).map((dir) => path.join(ROOT, "guide", dir));
}

function main() {
  const notices = new Map();
  [...PACKAGES.flatMap(productionDirs), ...guideDirs()].forEach((dir) => {
    const notice = noticeOf(dir);
    if (notice && !notices.has(notice.id)) notices.set(notice.id, notice);
  });
  const sorted = [...notices.values()].sort((a, b) => a.id.localeCompare(b.id));
  const refused = sorted.filter((n) => !compatible(n.licence));
  if (refused.length) {
    console.error("These dependencies' licences aren't known to be compatible with AGPL-3.0-or-later:");
    refused.forEach((n) => console.error(`  ${n.id} (${n.licence})`));
    console.error("Check each by hand; if it is compatible, add it to COMPATIBLE in this script.");
    process.exit(1);
  }
  const body = sorted
    .map((n) => `${n.id} (${n.licence})\n\n${n.text || "No licence file in the package; see its licence field above."}`)
    .join(`\n\n${"-".repeat(78)}\n\n`);
  const header = "Lapstream includes the following third-party software.\n\n";
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${header}${body}\n`);
  console.log(`Wrote ${sorted.length} notices to ${path.relative(ROOT, OUT)}`);
}

main();
