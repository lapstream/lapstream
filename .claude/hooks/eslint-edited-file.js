// PostToolUse hook: lint the file Claude just edited and hand any new problems back to it.
// Existing problems are baselined in eslint-suppressions.json, so only new ones are reported.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const LINTED = /\.(js|jsx|mjs)$/;

// Returns the edited file from the hook payload on stdin, relative to the repo root, or null
// when it is outside the repo or not a file ESLint checks.
function editedFile() {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(0, "utf8"));
  } catch {
    return null;
  }
  const file = input.tool_input?.file_path || input.tool_response?.filePath;
  if (!file) return null;
  const rel = path.relative(ROOT, path.resolve(file));
  if (rel.startsWith("..") || path.isAbsolute(rel) || !LINTED.test(rel)) return null;
  return rel;
}

const rel = editedFile();
if (!rel) process.exit(0);

// --quiet: the only warnings are stale disable-directives, which a baseline cannot hold.
// --pass-on-unpruned-suppressions: a file now below its baseline is progress, not an error.
const lint = spawnSync(
  "eslint",
  ["--quiet", "--no-warn-ignored", "--pass-on-unpruned-suppressions", "--no-color", `"${rel}"`],
  { cwd: ROOT, encoding: "utf8", shell: true },
);

if (lint.status === 0) process.exit(0);

if (lint.status === 1 && lint.stdout.trim()) {
  process.stderr.write(
    `ESLint: new problems in ${rel} (existing ones are baselined in eslint-suppressions.json).\n` +
      `${lint.stdout.trim()}\n\n` +
      "Dead code: remove it. Size or complexity: split the function if it does more than one job; " +
      "if it does one job, leave the code as it is, baseline it with `eslint <file> --suppress-rule " +
      "<rule>`, and tell the user why. Never reshape code just to fit a limit. When a rule lists several " +
      "functions, the file is one over its baseline for that rule: find the new one.\n",
  );
  process.exit(2);
}

// ESLint itself failed (not installed, bad config): tell the user, don't block Claude.
process.stderr.write(`eslint hook could not run on ${rel}:\n${lint.stderr || lint.stdout}`);
process.exit(1);
