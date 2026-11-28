const test = require("node:test");
const assert = require("node:assert");
const { createFeedOutageTracker } = require("../services/feedOutage");

// The gap in the timing feed, which is the one failure the running order cannot recover
// from by itself: a polled feed is a snapshot rather than a log, so a race that
// finished while we could not read it leaves no trace to catch up on.

const MINUTE = 60 * 1000;

test("a short blip is not worth warning about", () => {
  // A poll that misses once, or the source being switched. No race can start and finish
  // inside it, so nothing can have been missed.
  const tracker = createFeedOutageTracker();
  tracker.note("connected", 0);
  tracker.note("error", 1000);
  tracker.note("connected", 5000);
  assert.strictEqual(tracker.current(6000), null);
});

test("a gap long enough to hide a race is reported once it ends", () => {
  const tracker = createFeedOutageTracker();
  tracker.note("connected", 0);
  tracker.note("error", MINUTE);
  tracker.note("connected", 7 * MINUTE);

  const gap = tracker.current(7 * MINUTE);
  assert.strictEqual(gap.ongoing, false);
  assert.strictEqual(gap.durationMs, 6 * MINUTE);
});

test("a gap that is still going is reported while it is happening", () => {
  // The case that matters most: racing may be going on RIGHT NOW that the order is not
  // counting, and waiting for the feed to come back to say so is too late to be useful.
  const tracker = createFeedOutageTracker();
  tracker.note("connected", 0);
  tracker.note("error", MINUTE);

  assert.strictEqual(tracker.current(90 * 1000), null, "not yet long enough");
  const gap = tracker.current(5 * MINUTE);
  assert.strictEqual(gap.ongoing, true);
  assert.strictEqual(gap.endedAtMs, null);
  assert.strictEqual(gap.durationMs, 4 * MINUTE);
});

test("stale counts as down, because a frozen feed hides races just as well as a dead one", () => {
  const tracker = createFeedOutageTracker();
  tracker.note("connected", 0);
  tracker.note("stale", MINUTE);
  tracker.note("connected", 9 * MINUTE);
  assert.strictEqual(tracker.current(9 * MINUTE).durationMs, 8 * MINUTE);
});

test("idle is not an outage -- that is the source switched off on purpose", () => {
  const tracker = createFeedOutageTracker();
  tracker.note("idle", 0);
  tracker.note("idle", 30 * MINUTE);
  assert.strictEqual(tracker.current(30 * MINUTE), null);
});

test("being told the same state repeatedly does not restart the clock", () => {
  // `note` is fed every status the adapter publishes, which is once a tick.
  const tracker = createFeedOutageTracker();
  tracker.note("connected", 0);
  for (let t = MINUTE; t <= 6 * MINUTE; t += 1000) tracker.note("error", t);
  const gap = tracker.current(6 * MINUTE);
  assert.strictEqual(gap.ongoing, true);
  assert.strictEqual(gap.durationMs, 5 * MINUTE);
});

test("acknowledging clears a finished gap but not one still happening", () => {
  const tracker = createFeedOutageTracker();
  tracker.note("connected", 0);
  tracker.note("error", MINUTE);
  tracker.note("connected", 7 * MINUTE);
  tracker.acknowledge();
  assert.strictEqual(tracker.current(7 * MINUTE), null);

  tracker.note("error", 8 * MINUTE);
  tracker.acknowledge();
  assert.strictEqual(
    tracker.current(20 * MINUTE).ongoing,
    true,
    "an outage that is still going cannot be dismissed away"
  );
});

test("a second gap replaces the first, so the warning is always the latest one", () => {
  const tracker = createFeedOutageTracker();
  tracker.note("connected", 0);
  tracker.note("error", MINUTE);
  tracker.note("connected", 5 * MINUTE);
  tracker.note("error", 10 * MINUTE);
  tracker.note("connected", 30 * MINUTE);
  assert.strictEqual(tracker.current(30 * MINUTE).durationMs, 20 * MINUTE);
});
