// When the race started, in wall-clock ms — resolved from the feed when it says, and
// derived from the timing data when it does not.
//
// The live track graphics need this anchor to turn race-relative crossing times into
// something an overlay can animate against its own clock. Without it markers cannot be
// placed mid-segment at all, so the whole feature would rest on one field
// (`Race.StartDateTimeUTC`) that no capture in this repo has ever contained. This module
// exists so that field being absent, malformed, or in an unexpected timezone degrades
// the anchor's accuracy instead of switching the graphics off.
//
// Stateful, unlike everything in `raceDeltas.js` — it remembers across ticks. One
// instance per adapter; call `resolve()` once per tick.

// Derivation, when the feed gives us nothing:
//
// At any tick, the largest crossing time any pilot has banked (`maxCrossingMs`) is
// elapsed race time they have definitely flown. So the race started at or before
// `now - maxCrossingMs`, and that expression is an upper bound on the true start.
// Keeping the SMALLEST such bound seen so far converges on the truth from above: it is
// exact at the instant of a crossing (the pilot has been flying since the start, so
// their banked time IS the elapsed race time) and drifts later only between crossings,
// where the next crossing pulls it back.
//
// This also handles the server or an overlay joining a race already in progress, which a
// naive "anchor on the first tick we see" would get badly wrong — a pilot who has already
// banked 60 seconds tells us the race began at least 60 seconds ago.
function createRaceAnchor() {
  let sessionKey = null;
  let derivedMs = null;
  let feedMs = null;

  // Wipe state when the heat changes. Same hazard as the snapshot paths in
  // normalizedStore: an anchor carried into the next heat would put every marker
  // minutes down the track before anyone has taken off.
  function reset() {
    derivedMs = null;
    feedMs = null;
  }

  // Resolve the anchor for this tick.
  //
  // `feedStartMs` wins when it is a finite number: the feed stating its own start is
  // better evidence than anything we can infer. The derived bound is still tracked
  // alongside it so a later tick can expose the two disagreeing.
  //
  // `staged` means the field is on the grid and the race has not begun. It is the only
  // signal that distinguishes "between attempts" from "mid-race and quiet", so without
  // it an aborted start leaves an anchor pointing at the attempt that was called back.
  //
  // Returns null before there is anything to anchor to — a race that has not started and
  // has no crossings. Null is meaningful: consumers publish null timing fields rather
  // than guessing, and markers stay put.
  function resolve({
    sessionId = null,
    feedStartMs = null,
    maxCrossingMs = null,
    nowMs = null,
    inProgress = false,
    staged = false,
  } = {}) {
    const key = sessionId == null ? null : String(sessionId);
    if (key !== sessionKey) {
      sessionKey = key;
      reset();
    }

    // Track the feed's value EXACTLY, including its absence. A feed clears the race's start back to
    // null the moment a heat ends or a start is aborted, and that null is the feed stating there is
    // no start time now -- not a gap in an otherwise-good field. Holding the last finite value
    // through it leaves a phantom anchor minutes in the past, which is exactly how a field of
    // markers ends up parked at the lap 1 line on the grid: the curve in trackMotion is asked for
    // the fraction of a 30-second lap at 150 seconds elapsed, clamps to MAX_FRACTION, and every
    // marker sits a hair short of the line until the real start snaps it back.
    feedMs = Number.isFinite(feedStartMs) ? feedStartMs : null;

    // On the grid, so anything inferred belongs to a race that is over or to a start
    // that was called back. Both happen inside one heat identity -- an aborted start
    // returns to purple and comes back green with a new start time -- so the session-key
    // reset above cannot catch them.
    //
    // Unconditional: where crossings do exist, the bound below is recomputed from them
    // in this same call, so clearing first costs nothing and re-derives immediately.
    if (staged) derivedMs = null;

    if (Number.isFinite(nowMs)) {
      // A pilot has banked time: the race began at least that long ago.
      if (Number.isFinite(maxCrossingMs) && maxCrossingMs > 0) {
        const bound = nowMs - maxCrossingMs;
        if (derivedMs === null || bound < derivedMs) derivedMs = bound;
      } else if (inProgress && derivedMs === null) {
        // Racing, but nobody has reached a timing point yet, so there is no bound to compute.
        // Now is the best available guess and it is only ever too LATE, which the rule
        // above corrects downward as soon as the first pilot crosses.
        derivedMs = nowMs;
      }
    }

    if (Number.isFinite(feedMs)) return feedMs;
    return Number.isFinite(derivedMs) ? derivedMs : null;
  }

  // What the two methods say, for diagnostics. `skewMs` is how far the feed's stated
  // start sits AFTER the latest moment the timing data allows: a positive value means
  // the feed claims the race began later than pilots have demonstrably been flying,
  // which is impossible and points at a timezone or format problem in the parse.
  function diagnostics() {
    const skewMs =
      Number.isFinite(feedMs) && Number.isFinite(derivedMs) ? feedMs - derivedMs : null;
    return {
      feedStartMs: Number.isFinite(feedMs) ? feedMs : null,
      derivedStartMs: Number.isFinite(derivedMs) ? derivedMs : null,
      source: Number.isFinite(feedMs) ? "feed" : Number.isFinite(derivedMs) ? "derived" : null,
      skewMs,
    };
  }

  return { resolve, diagnostics, reset };
}

// Largest crossing time banked by any pilot, which is the lower bound on elapsed race
// time. Takes the output of `lapModel.buildCrossingsByPilot()`.
function maxCrossingMs(crossingsByPilot) {
  let max = null;
  Object.values(crossingsByPilot || {}).forEach((crossings) => {
    const last = crossings?.times?.at(-1);
    if (Number.isFinite(last) && (max === null || last > max)) max = last;
  });
  return max;
}

module.exports = { createRaceAnchor, maxCrossingMs };
