const test = require("node:test");
const assert = require("node:assert");
const { createSpeechFeed, RULES, estimateMs, DONE_GRACE_MS } = require("../services/commentary/speechFeed");
const { KINDS } = require("../services/commentary/kinds");
const { createStore } = require("../services/normalizedStore");
const { manualTimers } = require("../services/clock");

// The speech feed on its own (docs/design/speech-feed.md, "The speech feed"), on a clock
// moved by hand: what goes out, in what order, and when.

// A feed on a fresh store and a clock at 0, with every decision it makes, in order, as
// "<decision> <id>@<ms>".
function feedAt() {
  const clock = { now: 0 };
  const timers = manualTimers(clock);
  const store = createStore();
  const decisions = [];
  const feed = createSpeechFeed({
    normalizedStore: store,
    now: () => clock.now,
    schedule: timers.schedule,
    onDecision: ({ line, decision, atMs }) => decisions.push(`${decision} ${line.id}@${atMs}`),
  });
  return { feed, clock, timers, store, decisions };
}

// A line as the commentary writes it, of `words` words.
const line = (id, kind, atMs = 0, words = 5) => ({ id, kind, atMs, text: `line ${id}`, spoken: Array(words).fill("word").join(" ") });
const FIVE_WORDS_MS = estimateMs("word word word word word");

test("a line takes its words at 2.5 a second, and half a second more", () => {
  assert.strictEqual(FIVE_WORDS_MS, 2500);
  assert.strictEqual(estimateMs("  Spark wins it  "), 1700);
});

test("every kind of line has a rank and a life; the parts said within lines need none", () => {
  const parts = ["heat-pilot", "heat-pilot-average", "heat-pilot-short", "heat-pilot-none", "heat-pilot-disqualified", "gap-neck-and-neck", "gap-close", "gap", "gap-clear", "gap-laps-down", "board-new", "board-up", "board-down", "board-held", "standing", "climber"];
  const lines = Object.keys(KINDS).filter((kind) => !parts.includes(kind));
  assert.deepStrictEqual(lines.filter((kind) => !RULES[kind]), []);
  assert.deepStrictEqual(Object.keys(RULES).filter((kind) => !lines.includes(kind)), []);
});

test("the most important waiting line goes next, lines of a rank in the order written", () => {
  const { feed, timers, decisions } = feedAt();
  feed.add([line(1, "race-start")]);
  feed.add([line(2, "lap-record"), line(3, "winner"), line(4, "consec-record"), line(5, "result")]);
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions, ["said 1@0", "said 3@2500", "said 5@5000", "said 2@7500", "said 4@10000"]);
});

test("a line too old to be news when its turn comes is dropped", () => {
  const { feed, timers, decisions } = feedAt();
  feed.add([line(1, "result", 0, 20), line(2, "pass"), line(3, "lap-record")]);
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions, ["said 1@0", "stale 2@8500", "said 3@8500"], "a pass lives 6 seconds, a record 30");
});

test("an in-race call is dropped when a newer one of its group comes in; the final lap's call ends the lap calls", () => {
  const { feed, timers, decisions } = feedAt();
  feed.add([line(1, "race-start"), line(2, "lap-end"), line(3, "lead-change"), line(4, "final-lap"), line(5, "lead-change"), line(6, "pass")]);
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions, ["superseded 2@0", "superseded 3@0", "said 1@0", "said 4@2500", "said 5@5000", "stale 6@7500"], "written together, queued together");
});

test("with nobody to say done, the next line goes once the estimate has passed", () => {
  const { feed, timers, decisions } = feedAt();
  const heard = [];
  feed.listen((out) => heard.push(out));
  feed.add([line(1, "result"), line(2, "result")]);
  timers.runUntil(FIVE_WORDS_MS - 1);
  assert.deepStrictEqual(decisions, ["said 1@0"]);
  assert.strictEqual(feed.done(1), true, "a done is taken all the same");
  assert.deepStrictEqual(decisions, ["said 1@0", "said 2@2499"]);
  assert.deepStrictEqual(heard[0], { id: 1, kind: "result", spoken: "word word word word word", text: "line 1", atMs: 0 });
});

test("a voice that says done gets the next line at its done, and is waited for no longer than the estimate and the grace", () => {
  const { feed, clock, timers, decisions } = feedAt();
  const stop = feed.listen(() => {}, { acknowledges: true });
  feed.add([line(1, "result"), line(2, "result"), line(3, "result")]);
  timers.runUntil(FIVE_WORDS_MS + 1000);
  assert.deepStrictEqual(decisions, ["said 1@0"], "slower than the estimate");
  assert.strictEqual(feed.done(2), false, "not the line being said");
  assert.strictEqual(feed.done(1), true);
  assert.deepStrictEqual(decisions, ["said 1@0", "said 2@3500"]);
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions, ["said 1@0", "said 2@3500", `said 3@${3500 + FIVE_WORDS_MS + DONE_GRACE_MS}`], "it never said done");
  assert.strictEqual(feed.done(2), false, "too late");

  stop();
  const from = clock.now;
  feed.add([line(4, "result"), line(5, "result")]);
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions.slice(-2), [`said 4@${from}`, `said 5@${from + FIVE_WORDS_MS}`], "gone: paced by the estimate again");
});

test("a start called back is not said, the call-back and the restart's start are", () => {
  const { feed, timers, decisions } = feedAt();
  feed.add([line(1, "result", 0, 15)]);
  feed.add([line(2, "race-start"), line(3, "race-called-back"), line(4, "race-start")]);
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions, ["said 1@0", "superseded 2@0", "said 3@6500", "said 4@9000"], "the restart's start, 9 seconds on, still worth saying");
});

test("a new event drops the waiting lines, and the line being said finishes; the source starting or stopping drops none", () => {
  const { feed, timers, store, decisions } = feedAt();
  feed.add([line(1, "result"), line(2, "result")]);
  store.setState({ status: { lastUpdateMs: 1 } });
  store.setState({ standings: { eventId: 7 } });
  assert.deepStrictEqual(decisions, ["said 1@0", "cleared 2@0"]);

  feed.add([line(3, "ranking-complete"), line(4, "rundown")]);
  store.reset({ standings: { eventId: 7 }, source: { id: "mock", type: "mock" } });
  store.reset({ standings: { eventId: 7 } });
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions.slice(2), ["said 3@2500", "said 4@5000"]);
});

test("a race starting drops what was said to be coming: the next round, up next and its stakes", () => {
  const { feed, timers, decisions } = feedAt();
  feed.add([line(1, "result", 0, 40)]);
  feed.add([line(2, "round-board"), line(3, "round-start"), line(4, "up-next"), line(5, "stakes-through"), line(6, "stakes-drop")]);
  timers.runUntil(15000);
  feed.add([line(7, "race-start", 15000)]);
  timers.runUntil(Infinity);
  assert.deepStrictEqual(decisions, ["said 1@0", "superseded 3@15000", "superseded 4@15000", "superseded 5@15000", "superseded 6@15000", "said 7@16500", "said 2@19000"]);
});

test("its status: the voices listening that say done, and the latest lines' decisions with those still waiting", () => {
  const { feed, timers } = feedAt();
  let changes = 0;
  const watched = createSpeechFeed({ normalizedStore: createStore(), now: () => 0, schedule: timers.schedule, onChange: () => (changes += 1) });
  assert.deepStrictEqual(watched.status(), { listening: 0, lines: [] });
  const stop = watched.listen(() => {}, { acknowledges: true });
  watched.listen(() => {});
  assert.deepStrictEqual(watched.status().listening, 1, "a stream that won't say done is not a voice waited for");
  watched.add([line(1, "result"), line(2, "lap-end"), line(3, "lap-end")]);
  assert.deepStrictEqual(watched.status().lines, [
    { id: 2, decision: "superseded", afterMs: null },
    { id: 1, decision: "said", afterMs: 0 },
    { id: 3, decision: "waiting", afterMs: null },
  ]);
  stop();
  assert.strictEqual(watched.status().listening, 0);
  assert.ok(changes >= 4, "told of each change");

  feed.add([...Array(45).keys()].map((n) => line(100 + n, "result")));
  timers.runUntil(Infinity);
  const kept = feed.status().lines;
  assert.strictEqual(kept.length, 40, "the latest 40");
  assert.deepStrictEqual([kept[0].id, kept.at(-1).id], [105, 144]);
});
