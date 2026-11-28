// Stop hook: when the code has changed since the last check, run knip (dead code) and jscpd
// (new copy-paste) over the repo and hand anything found back to Claude before it finishes.
// Whole-repo tools take a few seconds, so they run once per turn rather than per edit.
const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const WATCHED = ["*.js", "*.jsx", "*.mjs", "*.css", "*package.json", "knip.jsonc", ".jscpd.json", ".jscpd-baseline.json"];

const GUIDANCE =
  "Dead code (knip): remove what the change left unused -- files, exports, dependencies. If " +
  "knip is wrong (it cannot follow some re-exports), tell the user rather than silencing it.\n" +
  "New copy-paste (jscpd): extract the shared part rather than keeping two copies. If the copy " +
  "is deliberate, tell the user why; they can accept it into .jscpd-baseline.json.\n";

// Runs a command in the repo root. The tools are global npm shims (.cmd on Windows), so
// they need a shell; git is a real executable and does not.
function run(cmd, args, shell = false) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell, maxBuffer: 64 * 1024 * 1024 });
}

// Fingerprint of the watched files as they stand: HEAD plus uncommitted and untracked
// changes. If it matches the last check, there is nothing new to report.
function codeState() {
  const head = run("git", ["rev-parse", "HEAD"]).stdout;
  const diff = run("git", ["diff", "HEAD", "--", ...WATCHED]).stdout;
  const untracked = run("git", ["ls-files", "--others", "--exclude-standard", "--", ...WATCHED]).stdout;
  const hash = crypto.createHash("sha1").update(head).update(diff).update(untracked);
  untracked.split("\n").filter(Boolean).forEach((file) => {
    try {
      hash.update(fs.readFileSync(path.join(ROOT, file)));
    } catch {
      // Deleted between listing and reading; the listing already changed the hash.
    }
  });
  return hash.digest("hex");
}

// Returns knip's report, or null when it found nothing.
function deadCode() {
  const knip = run("knip", ["--no-progress", "--reporter", "compact"], true);
  if (knip.status === 0) return null;
  return knip.stdout.trim() ? `knip (dead code):\n${knip.stdout.trim()}` : `knip could not run:\n${knip.stderr}`;
}

// Returns the clones that are not in .jscpd-baseline.json, or null when there are none.
function newClones() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "jscpd-"));
  try {
    const cpd = run("jscpd", ["--silent", "--no-tips", "--absolute", "--reporters", "json", "--output", `"${out}"`], true);
    let report;
    try {
      report = JSON.parse(fs.readFileSync(path.join(out, "jscpd-report.json"), "utf8"));
    } catch {
      return `jscpd could not run:\n${cpd.stderr || cpd.stdout}`;
    }
    const fresh = report.duplicates.filter((d) => d.isNew);
    if (!fresh.length) return null;
    // jscpd's absolute paths on Windows carry the extended-length `\\?\` prefix.
    const where = (f) => `${path.relative(ROOT, f.name.replace(/^\\\\\?\\/, ""))}:${f.start}-${f.end}`;
    const lines = fresh.map((d) => `  ${where(d.firstFile)}  <->  ${where(d.secondFile)}  (${d.lines} lines)`);
    return `jscpd (new copy-paste):\n${lines.join("\n")}`;
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, "utf8"));
} catch {
  // No payload: treat as a first stop.
}

const stampFile = path.resolve(ROOT, run("git", ["rev-parse", "--git-path", "claude-code-health.stamp"]).stdout.trim());
const state = codeState();
let lastState = null;
try {
  lastState = fs.readFileSync(stampFile, "utf8");
} catch {
  // First run.
}
if (state === lastState) process.exit(0);

const problems = [deadCode(), newClones()].filter(Boolean);
fs.writeFileSync(stampFile, state);
if (!problems.length) process.exit(0);

process.stderr.write(`${problems.join("\n\n")}\n\n${GUIDANCE}`);
// Already continuing because of this hook: tell the user instead of blocking again.
process.exit(input.stop_hook_active ? 1 : 2);
