"use strict";

const fs = require("fs");

// A race's log (docs/design/race-log.md): one JSON record per line, only ever added to, each
// written to disk as it comes, as the LapRF capture tool writes its captures. Captures and race
// logs are both read with readNdjson.

// The kinds of line a timing driver hands up. Playback hands these on and nothing else: the
// rest of a race log is race control's own.
const DRIVER_KINDS = new Set(["crossing", "signal", "clock", "health", "device"]);

// The race log at `file`, opened to add lines to: a new file, or one already there, which goes
// on where it ended. `write(line)` adds a line exactly as given; nothing here stamps a time.
function openRaceLog(file) {
  const fd = fs.openSync(file, "a");
  return {
    file,
    write: (line) => fs.writeSync(fd, `${JSON.stringify(line)}\n`),
    close: () => fs.closeSync(fd),
  };
}

// The lines of an NDJSON file, and any that can't be read, by line number. A crash part-way
// through a line leaves the last one cut short, which is reported here rather than failing the
// whole file.
function readNdjson(file) {
  const lines = [];
  const unreadable = [];
  fs.readFileSync(file, "utf8")
    .split(/\r?\n/)
    .forEach((text, idx) => {
      if (!text.trim()) return;
      try {
        lines.push(JSON.parse(text));
      } catch {
        unreadable.push({ lineNumber: idx + 1, text });
      }
    });
  return { lines, unreadable };
}

module.exports = { DRIVER_KINDS, openRaceLog, readNdjson };
