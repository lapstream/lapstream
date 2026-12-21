"use strict";

// What the timers' capture tools share (server/bin/laprfCapture.js; docs/timing-hardware-testing.md,
// "Before you start"): a recording named for the timer and the time, counts of the frequent lines
// with a beep when the timer goes quiet, and typed lines read as requests or notes.

const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { createRecording } = require("./laprf/capture");

const TICK_MS = 5000;

// A recording in folder `out`, named `prefix` and the time, its first line `started`.
function startRecording(out, prefix, started) {
  fs.mkdirSync(out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const recording = createRecording(path.join(out, `${prefix}-${stamp}.ndjson`));
  recording.write({ kind: "started", ...started, node: process.version });
  console.log(`Recording to ${recording.file}`);
  return recording;
}

// Every 5 seconds, prints how many of each frequent line were `count`ed, and warns, with a beep,
// once the timer has been `heard` and then quiet for longer than `quietMs`: on a walk away from
// the screen it is the only way to notice. `mute(true)` holds the warning while a silence is
// meant, as when the timer is switched off on purpose.
function createTicker(quietMs) {
  const counts = new Map();
  let heardAt = null;
  let muted = false;
  const tick = setInterval(() => {
    if (counts.size) console.log(`          ${[...counts].map(([name, n]) => `${name} ${n}`).join(", ")} in the last 5 s`);
    counts.clear();
    const quiet = heardAt === null ? 0 : Date.now() - heardAt;
    if (quiet > quietMs && !muted) console.log(`\x07*** NOTHING FROM THE TIMER FOR ${Math.round(quiet / 1000)} s ***`);
  }, TICK_MS);
  return {
    count: (name) => counts.set(name, (counts.get(name) || 0) + 1),
    heard: () => {
      heardAt = Date.now();
    },
    mute: (on) => {
      muted = on;
    },
    stop: () => clearInterval(tick),
  };
}

// Reads typed lines until "quit" (or "q", as a guided run stops), Ctrl+C or `end()`, which wait
// for `stop` and end the process.
// `answer(text)`, if given, sees each line first, and takes it by returning true. "levels" runs
// `levels`; a line `commandOf` makes a command of goes to `run`, whose errors are printed; any
// other goes to `note`, Enter on its own as "mark".
function readTyped({ commandOf, run, levels, note, stop, answer = () => false }) {
  const input = readline.createInterface({ input: process.stdin });
  let ending = false;
  const end = async () => {
    if (ending) return;
    ending = true;
    await stop();
    input.close();
    process.exit(0);
  };
  process.on("SIGINT", end);
  input.on("line", (text) => {
    if (answer(text)) return undefined;
    const word = text.trim().toLowerCase();
    if (word === "quit" || word === "q") return end();
    if (word === "levels") return levels();
    const command = commandOf(text);
    if (!command) return note(text.trim() || "mark");
    try {
      return run(command);
    } catch (error) {
      return console.log(error.message);
    }
  });
  return { end };
}

module.exports = { startRecording, createTicker, readTyped };
