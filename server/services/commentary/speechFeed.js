"use strict";

// The speech feed (docs/design/speech-feed.md): the app's half of the voice. It takes the
// commentary's lines as they are written and hands them out one at a time, to whatever speaks
// them: the most important line still worth saying, once the voice is free.
//
// A voice cannot say every line: a scrappy lap writes several a second, and each takes two or
// three seconds to say. So lines wait in a queue, ranked by kind; a line too old to be news is
// dropped, and so is an in-race call a newer one of its group has made out of date.

const { realClock } = require("../clock");

const S = 1000;

// What each kind of line is worth to a voice: its rank (1 first), how long after it was written
// it is still worth saying, and for an in-race call, the group in which only the newest waiting
// line is said. A first guess, to tune by listening.
const RULES = {
  "result-changed": [1, 300 * S],
  "result-stands": [1, 300 * S],
  result: [1, 120 * S],
  "result-provisional": [1, 120 * S],
  "result-under-review": [1, 120 * S],
  winner: [1, 20 * S],
  "event-won": [1, 600 * S],
  "final-won": [1, 300 * S],
  // Long enough to wait out a result being read, found on the first listen.
  "race-start": [1, 15 * S],
  "race-called-back": [1, 15 * S],
  "final-lap": [1, 10 * S, "lap"],

  welcome: [1, 120 * S],

  "lead-change": [2, 8 * S, "lead"],
  "through-place": [2, 8 * S, "through"],
  "seat-edge": [2, 180 * S],
  "welcome-back": [2, 120 * S],
  "lap-record": [2, 30 * S],
  "consec-record": [2, 30 * S],
  "speed-record": [2, 15 * S],
  "bracket-through": [2, 300 * S],
  "bracket-drop": [2, 300 * S],
  "bracket-out": [2, 300 * S],
  "ranking-complete": [2, 300 * S],
  rundown: [2, 300 * S],
  "rundown-out": [2, 300 * S],
  "rundown-changed": [2, 300 * S],
  "round-board": [2, 180 * S],
  "round-climbers": [2, 180 * S],
  "round-start": [2, 300 * S],
  "up-next": [2, 300 * S, "up-next"],
  "stakes-through": [2, 300 * S],
  "stakes-drop": [2, 300 * S],
  "stakes-out": [2, 300 * S],

  "lap-pb": [3, 15 * S],
  "consec-pb": [3, 15 * S],
  "average-pb": [3, 15 * S],
  "pit-stop": [3, 15 * S],
  "sector-record": [3, 8 * S, "sector"],
  "top-speed": [3, 8 * S, "speed"],
  pass: [3, 6 * S, "pass"],
  "lap-end": [3, 8 * S, "lap"],
  "lap-end-through": [3, 8 * S, "lap"],
  "big-gap": [3, 8 * S, "gap"],
  lapped: [3, 6 * S, "lapped"],
  "off-pace": [3, 8 * S, "off-pace"],
  "far-off-pace": [3, 8 * S, "off-pace"],
  "way-off-pace": [3, 8 * S, "off-pace"],
};

// The waiting lines a line makes out of date, by its kind: a race starting, what they said was
// coming and a welcome it has overtaken; a start called back, the start (its restart's start is still said).
const ENDS = {
  "race-start": new Set(["round-start", "up-next", "stakes-through", "stakes-drop", "stakes-out", "welcome", "welcome-back"]),
  "race-called-back": new Set(["race-start"]),
};

// How long a line takes to say, as a guess: words at 2.5 a second, plus half a second between
// lines.
const WORDS_PER_SECOND = 2.5;
const BETWEEN_MS = 500;
const estimateMs = (spoken) => Math.round((spoken.trim().split(/\s+/).length / WORDS_PER_SECOND) * S + BETWEEN_MS);

// How much longer than its estimate a voice that says "done" may take over a line (making the
// audio, a slow machine) before the feed stops waiting for it.
const DONE_GRACE_MS = 10 * S;

// How many lines' decisions the feed keeps for the Commentary panel: more than the feed carries.
const KEPT = 40;

// A speech feed following `normalizedStore`: a new event clears the queue. `now` and
// `schedule(fn, ms) -> cancel` are the clock and timer, which a replay steps by hand;
// `onDecision({ line, decision, atMs })` hears what became of each line ("said", "stale",
// "superseded" or "cleared"), and `onChange()` that `status()` has changed.
//
// A line goes out once the line before it is done: on "done" from a voice listening for lines
// that says so, else after the line's estimated speaking time. A voice that says "done" but
// never does holds the feed for the estimate and DONE_GRACE_MS at most.
function createSpeechFeed({ normalizedStore, now = realClock.now, schedule = realClock.schedule, onDecision = () => {}, onChange = () => {} }) {
  let queue = [];
  // The line being said, and the cancel for its timer.
  let saying = null;
  const listeners = new Set();
  // The latest lines' decisions by id, oldest first: { decision, afterMs }.
  const decided = new Map();

  function decide(line, decision, at) {
    onDecision({ line, decision, atMs: at });
    decided.set(line.id, { decision, afterMs: decision === "said" ? at - line.atMs : null });
    if (decided.size > KEPT) decided.delete(decided.keys().next().value);
    onChange();
  }

  // Takes the waiting lines `which` picks out of the queue, as `decision`.
  function drop(which, decision) {
    queue.filter(which).forEach((entry) => decide(entry.line, decision, now()));
    queue = queue.filter((entry) => !which(entry));
  }

  // Says the most important waiting line, if the voice is free and one is still worth saying.
  function next() {
    if (saying) return;
    const at = now();
    drop((entry) => entry.expiresAt < at, "stale");
    if (!queue.length) return;
    const entry = queue.reduce((best, e) => (e.rank < best.rank ? e : best));
    queue = queue.filter((e) => e !== entry);
    const { line } = entry;
    decide(line, "said", at);
    const acknowledged = [...listeners].some((l) => l.acknowledges);
    const waitMs = estimateMs(line.spoken) + (acknowledged ? DONE_GRACE_MS : 0);
    saying = { id: line.id, cancel: schedule(free, waitMs) };
    const out = { id: line.id, kind: line.kind, spoken: line.spoken, text: line.text, atMs: line.atMs };
    listeners.forEach((l) => l.fn(out));
  }

  function free() {
    saying = null;
    next();
  }

  // Queues lines as the commentary wrote them (with their ids), each dropping the waiting lines
  // it makes out of date.
  function add(lines) {
    lines.forEach((line) => {
      const [rank, expiryMs, group] = RULES[line.kind];
      if (group) drop((entry) => entry.group === group, "superseded");
      if (ENDS[line.kind]) drop((entry) => ENDS[line.kind].has(entry.line.kind), "superseded");
      queue.push({ line, rank, group, expiresAt: line.atMs + expiryMs });
    });
    next();
    onChange();
  }

  // The voice has finished line `id`. False when that is not the line being said (already
  // timed out, or not one this feed sent).
  function done(id) {
    if (saying?.id !== id) return false;
    saying.cancel();
    free();
    return true;
  }

  // Hears each line as it goes out, `{ id, kind, spoken, text, atMs }`; `acknowledges` for a
  // voice that will say "done". Returns the call that stops it.
  function listen(fn, { acknowledges = false } = {}) {
    const listener = { fn, acknowledges };
    listeners.add(listener);
    onChange();
    return () => {
      listeners.delete(listener);
      onChange();
    };
  }

  // What the Commentary panel shows: how many voices are listening that say "done", and the latest
  // lines' decisions, with the lines still waiting, as [{ id, decision, afterMs }]: `afterMs`
  // is how long after it was written a said line went out.
  function status() {
    const waiting = queue.map((entry) => ({ id: entry.line.id, decision: "waiting", afterMs: null }));
    return {
      listening: [...listeners].filter((l) => l.acknowledges).length,
      lines: [...[...decided].map(([id, d]) => ({ id, ...d })), ...waiting],
    };
  }

  // Drops every waiting line. The line being said is left to finish.
  function clear() {
    drop(() => true, "cleared");
  }

  // Lines about another event are no use. The source starting or stopping leaves them: they are
  // about the event, and the lines a session ends with (where everyone goes) are the ones a
  // source is most likely to be stopped or switched after.
  const eventOf = (state) => state.standings?.eventId ?? null;
  let eventId = eventOf(normalizedStore.getState());
  normalizedStore.subscribe((state) => {
    if (eventOf(state) === eventId) return;
    eventId = eventOf(state);
    clear();
  });

  return { add, done, listen, status };
}

module.exports = { createSpeechFeed, RULES, estimateMs, DONE_GRACE_MS };
