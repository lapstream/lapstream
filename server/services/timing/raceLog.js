"use strict";

const fs = require("fs");
const { withMovesSettled } = require("./movedMidRace");
const { LAPRF_SHAPE, levelsOf } = require("./timerSetup");

// A race's log (docs/design/race-log.md): one JSON record per line, only ever added to, each
// written to disk as it comes, as the LapRF capture tool writes its captures. Captures and race
// logs are both read with readNdjson.

// The kinds of line a timing driver hands up. Playback hands these on and nothing else: the
// rest of a race log is race control's own.
const DRIVER_KINDS = new Set(["crossing", "signal", "thresholds", "clock", "health", "device"]);

// Whether the file open as `fd` ends part-way through a line, as a crash can leave it.
function cutShort(fd) {
  const { size } = fs.fstatSync(fd);
  if (size === 0) return false;
  const last = Buffer.alloc(1);
  fs.readSync(fd, last, 0, 1, size - 1);
  return last.toString() !== "\n";
}

// The race log at `file`, opened to add lines to: a new file, or one already there, which goes
// on where it ended, on a line of its own. `write(line)` adds a line exactly as given; nothing
// here stamps a time.
function openRaceLog(file) {
  const fd = fs.openSync(file, "a+");
  if (cutShort(fd)) fs.writeSync(fd, "\n");
  return {
    file,
    write: (line) => fs.writeSync(fd, `${JSON.stringify(line)}\n`),
    close: () => fs.closeSync(fd),
  };
}

// The lines of an NDJSON file, and any that can't be read, by line number. A crash part-way
// through a line leaves the last one cut short, which is reported here rather than failing the
// whole file. With `signal` false the signal's readings are passed over unread: they are nearly all
// of a race log, and nothing that scores a race reads them.
function readNdjson(file, { signal = true } = {}) {
  const lines = [];
  const unreadable = [];
  fs.readFileSync(file, "utf8")
    .split(/\r?\n/)
    .forEach((text, idx) => {
      if (!text.trim() || (!signal && text.startsWith('{"kind":"signal"'))) return;
      try {
        lines.push(JSON.parse(text));
      } catch {
        unreadable.push({ lineNumber: idx + 1, text });
      }
    });
  return { lines, unreadable };
}

// Timer slots were called receivers, and a log written then has `receiver` where `timerSlot` is
// now: on a line itself (a crossing, a seat, a command to the timer, a health line), and on each
// of a race line's line-up and spares. Logs are only ever added to, so an old one stays as it
// was written and is brought up to date as it is read. A migration of saved logs, so it stays.
function timerSlotNamed(entry) {
  if (entry.receiver === undefined || entry.timerSlot !== undefined) return entry;
  const { receiver, ...rest } = entry;
  return { ...rest, timerSlot: receiver };
}
function withTimerSlots(line) {
  const renamed = timerSlotNamed(line);
  if (line.kind !== "race" || !line.race) return renamed;
  const { lineup, spares } = line.race;
  return { ...renamed, race: { ...line.race, ...(lineup && { lineup: lineup.map(timerSlotNamed) }), ...(spares && { spares: spares.map(timerSlotNamed) }) } };
}

// A race line written before the race kept its timer's levels ran on a LapRF or the virtual
// LapRF, as race control ran on nothing else then, so it gets theirs. A migration of saved logs,
// as above.
const withLevels = (line) => (line.kind === "race" && line.race && !line.race.levels ? { ...line, race: { ...line.race, levels: levelsOf(LAPRF_SHAPE) } } : line);

// A race log's lines, as `readNdjson` reads them, each in today's terms.
function readRaceLog(file, options) {
  const { lines, unreadable } = readNdjson(file, options);
  return { lines: withMovesSettled(lines.map((line) => withLevels(withTimerSlots(line)))), unreadable };
}

// Of a race log's lines, those of split timer `split`, or for null, all the rest: the start/finish
// timer's, and race control's own.
const linesOf = (lines, split = null) => lines.filter((line) => (line.split ?? null) === split);

module.exports = { DRIVER_KINDS, openRaceLog, readNdjson, readRaceLog, linesOf };
