const test = require("node:test");
const assert = require("node:assert");
const { createRaceAnchor, maxCrossingMs } = require("../services/raceAnchor");
const { buildCrossings } = require("../services/lapModel");

// Asserts what `anchor` resolves `frame` to.
const expectAnchor = (anchor, frame, expected, message) => assert.strictEqual(anchor.resolve(frame), expected, message);

test("the feed's own start time is preferred when it parses", () => {
  const anchor = createRaceAnchor();
  const got = anchor.resolve({
    sessionId: "h1",
    feedStartMs: 1000,
    maxCrossingMs: 20000,
    nowMs: 30000,
    inProgress: true,
  });
  assert.strictEqual(got, 1000);
  assert.strictEqual(anchor.diagnostics().source, "feed");
});

test("with no feed value, the anchor is derived from banked race time", () => {
  // A pilot has banked 20s, so the race began at or before now - 20s.
  const anchor = createRaceAnchor();
  const got = anchor.resolve({
    sessionId: "h1",
    feedStartMs: null,
    maxCrossingMs: 20000,
    nowMs: 100000,
    inProgress: true,
  });
  assert.strictEqual(got, 80000);
  assert.strictEqual(anchor.diagnostics().source, "derived");
});

test("the derived anchor converges downward and never drifts later", () => {
  // Between crossings the bound gets looser (later); the minimum must hold the tightest
  // one seen, or the anchor would wander and drag every marker with it.
  const anchor = createRaceAnchor();
  const at = (nowMs, maxCrossing) =>
    anchor.resolve({ sessionId: "h1", maxCrossingMs: maxCrossing, nowMs, inProgress: true });

  assert.strictEqual(at(100000, 20000), 80000, "first crossing sets the bound");
  assert.strictEqual(at(105000, 20000), 80000, "no new crossing: bound must not slip later");
  assert.strictEqual(at(110000, 20000), 80000);
  assert.strictEqual(at(120000, 40000), 80000, "next crossing agrees, anchor unchanged");
});

test("joining a race already in progress recovers the real start", () => {
  // The naive "anchor on the first tick we see" answer would be 100000 here, putting the
  // race 60s late and every marker with it.
  const anchor = createRaceAnchor();
  const got = anchor.resolve({
    sessionId: "h1",
    maxCrossingMs: 60000,
    nowMs: 100000,
    inProgress: true,
  });
  assert.strictEqual(got, 40000);
});

test("a racing session with no crossings yet anchors at now, then corrects", () => {
  const anchor = createRaceAnchor();
  // Nobody has reached a timing point: there is no bound to compute, so now is the best guess.
  expectAnchor(anchor, { sessionId: "h1", maxCrossingMs: null, nowMs: 50000, inProgress: true }, 50000);
  // The guess was 10s late; the first crossing pulls it back.
  expectAnchor(anchor, { sessionId: "h1", maxCrossingMs: 30000, nowMs: 70000, inProgress: true }, 40000);
});

test("nothing to anchor to yields null rather than a guess", () => {
  const anchor = createRaceAnchor();
  const got = anchor.resolve({
    sessionId: "h1",
    feedStartMs: null,
    maxCrossingMs: null,
    nowMs: 50000,
    inProgress: false,
  });
  assert.strictEqual(got, null, "an idle race with no laps has no start to report");
});

test("a heat change resets the anchor", () => {
  // Carrying one across heats would put every marker minutes down the track before
  // anyone has taken off -- the same hazard as the snapshot paths in normalizedStore.
  const anchor = createRaceAnchor();
  anchor.resolve({ sessionId: "h1", maxCrossingMs: 60000, nowMs: 100000, inProgress: true });
  const next = anchor.resolve({
    sessionId: "h2",
    maxCrossingMs: null,
    nowMs: 500000,
    inProgress: true,
  });
  assert.strictEqual(next, 500000, "new heat anchors afresh, not at the old race's start");
});

test("a feed value arriving later takes over from the derived one", () => {
  const anchor = createRaceAnchor();
  anchor.resolve({ sessionId: "h1", maxCrossingMs: 20000, nowMs: 100000, inProgress: true });
  const got = anchor.resolve({
    sessionId: "h1",
    feedStartMs: 79000,
    maxCrossingMs: 21000,
    nowMs: 101000,
    inProgress: true,
  });
  assert.strictEqual(got, 79000);
});

test("diagnostics expose a feed start that the timing data says is impossible", () => {
  // A positive skew means the feed claims the race began AFTER pilots have demonstrably
  // been flying -- the signature of a timezone or format problem in the parse.
  const anchor = createRaceAnchor();
  anchor.resolve({
    sessionId: "h1",
    feedStartMs: 95000,
    maxCrossingMs: 20000,
    nowMs: 100000,
    inProgress: true,
  });
  const diag = anchor.diagnostics();
  assert.strictEqual(diag.derivedStartMs, 80000);
  assert.strictEqual(diag.feedStartMs, 95000);
  assert.strictEqual(diag.skewMs, 15000, "feed claims a start 15s after flying began");
});

test("maxCrossingMs takes the furthest-along pilot across the field", () => {
  const crossings = {
    a: buildCrossings([{ idx: 1, lapTimeMs: 20000, sectors: [] }]),
    b: buildCrossings([
      { idx: 1, lapTimeMs: 24000, sectors: [] },
      { idx: 2, lapTimeMs: 23000, sectors: [] },
    ]),
    c: buildCrossings([]),
  };
  assert.strictEqual(maxCrossingMs(crossings), 47000);
  assert.strictEqual(maxCrossingMs({}), null);
  assert.strictEqual(maxCrossingMs(null), null);
});

// --- staging: the grid must not inherit the last race --------------------------------
//
// All three of these come from one live capture (Pro heats 2-4, 2026-08-29). The feed
// clears `Race.StartDateTimeUTC` to null on every purple flag and issues a fresh one on
// green, including after a start it called back. Ignoring those nulls left every marker
// clamped at MAX_FRACTION -- parked a hair short of the lap 1 line -- for the whole of
// the grid, then snapped back to the line when the real start arrived.

test("a cleared feed start clears the anchor rather than holding the old one", () => {
  const anchor = createRaceAnchor();
  expectAnchor(anchor, { sessionId: "6-2", feedStartMs: 1000, nowMs: 5000, inProgress: true }, 1000);
  // Checkered, then purple for the next heat: the feed drops its start time.
  expectAnchor(
    anchor,
    { sessionId: "6-3", feedStartMs: null, nowMs: 160000, staged: true },
    null,
    "the previous heat's start must not survive into the next heat's grid"
  );
});

test("an aborted start inside one heat resets the anchor", () => {
  // Green at t=1000, called back to purple at t=3000, away for real at t=20000. The heat
  // identity never changes, so only the flag going back to staging can catch this.
  const anchor = createRaceAnchor();
  assert.strictEqual(
    anchor.resolve({ sessionId: "6-3", feedStartMs: 1000, nowMs: 2000, inProgress: true }),
    1000
  );
  assert.strictEqual(
    anchor.resolve({ sessionId: "6-3", feedStartMs: null, nowMs: 3000, staged: true }),
    null,
    "back on the grid: the called-back start is not an anchor"
  );
  assert.strictEqual(
    anchor.resolve({ sessionId: "6-3", feedStartMs: 20000, nowMs: 21000, inProgress: true }),
    20000,
    "the restart's own time takes over cleanly"
  );
});

test("staging discards a derived anchor left by a called-back start", () => {
  // The same abort against a feed that states no start time of its own. The false start
  // seeds `derivedMs` at the moment it was seen, and the "keep the smallest bound" rule
  // would otherwise defend that too-early value for the rest of the heat.
  const anchor = createRaceAnchor();
  assert.strictEqual(
    anchor.resolve({ sessionId: "6-3", maxCrossingMs: null, nowMs: 1000, inProgress: true }),
    1000
  );
  assert.strictEqual(
    anchor.resolve({ sessionId: "6-3", maxCrossingMs: null, nowMs: 3000, staged: true }),
    null
  );
  assert.strictEqual(
    anchor.resolve({ sessionId: "6-3", maxCrossingMs: null, nowMs: 20000, inProgress: true }),
    20000,
    "the restart anchors at the restart, not at the attempt that was called back"
  );
});

test("staging with crossings already banked still yields a usable bound", () => {
  // Clearing the derived bound on a staged tick is unconditional, so this checks the
  // recompute in the same call puts it straight back rather than blanking the anchor.
  const anchor = createRaceAnchor();
  const got = anchor.resolve({
    sessionId: "6-3",
    maxCrossingMs: 20000,
    nowMs: 100000,
    staged: true,
  });
  assert.strictEqual(got, 80000);
});
