"use strict";

// Remembers when the timing feed stopped answering, and for how long.
//
// This exists for one failure the running order cannot survive on its own. Every other
// overlay is stateless -- lose the feed, get it back, and the tower, the grid and the heat
// lineup are instantly right again, because they render whatever the current frame says.
// The format's running order is the exception: it moves on as races fill their slots, and
// a polled feed is a snapshot rather than a log, so any race that finished while we
// could not read it is gone for good. The order then still offers that race as next, and
// looks exactly as confident as when it is right.
//
// Nothing here can say WHICH races were missed -- that information no longer exists. It
// only reports that there was a gap, which is enough for an operator to check the order
// and correct it. It never changes what runs next.
//
// Pure and clock-injectable so the thresholds can be tested without waiting.

// Below this a gap is a poll blip, a redeploy, or the source being switched -- not
// something worth putting a warning on screen for. A race cannot start and finish inside
// it, so nothing can have been missed.
const MIN_REPORTABLE_GAP_MS = 60 * 1000;

// States that mean "we are not reading the feed". `idle` is deliberately NOT one of them:
// that is the source being off on purpose, which is not an outage.
const DOWN_STATES = new Set(["error", "stale"]);

function createFeedOutageTracker({ minGapMs = MIN_REPORTABLE_GAP_MS } = {}) {
  let downSince = null;
  let lastGap = null;

  // Feed it every status the adapter publishes. Only transitions matter, so calling this
  // on every tick is fine.
  function note(state, atMs = Date.now()) {
    const down = DOWN_STATES.has(String(state || ""));
    if (down) {
      if (downSince == null) downSince = atMs;
      return;
    }
    // Back up. Anything long enough to have hidden a race becomes the reported gap.
    if (downSince != null) {
      const durationMs = atMs - downSince;
      if (durationMs >= minGapMs) {
        lastGap = { startedAtMs: downSince, endedAtMs: atMs, durationMs };
      }
      downSince = null;
    }
  }

  // The warning to show, or null. Covers both shapes: a gap that has ended, and one still
  // going on -- the second matters just as much, because racing may be happening right now
  // that the order is not counting.
  function current(atMs = Date.now()) {
    if (downSince != null) {
      const durationMs = atMs - downSince;
      if (durationMs >= minGapMs) {
        return { ongoing: true, startedAtMs: downSince, endedAtMs: null, durationMs };
      }
      return null;
    }
    return lastGap ? { ongoing: false, ...lastGap } : null;
  }

  // The operator has looked and either corrected the position or decided nothing was
  // missed. An ongoing outage is deliberately NOT cleared -- it is still happening.
  function acknowledge() {
    lastGap = null;
  }

  function reset() {
    downSince = null;
    lastGap = null;
  }

  return { note, current, acknowledge, reset };
}

module.exports = { createFeedOutageTracker };
