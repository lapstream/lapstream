const test = require("node:test");
const assert = require("node:assert");
const { createCalloutTracker } = require("../services/adapters/calloutTracker");
const { createStore } = require("../services/normalizedStore");

const TTL_MS = 5000;

// Run `fn` with Date.now under our control, matching the stubbing convention in
// mockAdapter.test.js. `clock.advance(ms)` steps time; the real Date.now is
// always restored, even if the assertions throw.
function withFakeClock(fn) {
  const realNow = Date.now;
  let nowMs = 1_000_000;
  Date.now = () => nowMs;
  const clock = {
    advance: (ms) => {
      nowMs += ms;
    },
    now: () => nowMs,
  };
  try {
    return fn(clock);
  } finally {
    Date.now = realNow;
  }
}

// Minimal normalized snapshot: only the fields the tracker actually reads.
function snapshot({ sessionId = "s1", racing = true, laps = [] } = {}) {
  return {
    session: { id: sessionId, inProgress: racing },
    raceFlags: { state: racing ? "racing" : "finished" },
    laps,
  };
}

// A lap carrying one speed trap, shaped as the adapters emit it.
function lapWithTrap(pilotId, idx, speedKph, trapNumber = 1) {
  return {
    pilotId,
    idx,
    speedTraps: [{ trapNumber, lapStart: idx, lapFinish: idx, speedKph }],
    pitStops: [],
  };
}

// Publish a tracker result the way every adapter does, so the test exercises the
// real recursive merge in normalizedStore rather than a stand-in for it.
function publish(store, calloutsByPilot) {
  store.setState({ derived: { calloutsByPilot } });
  return store.getState().derived.calloutsByPilot;
}

test("expired callouts clear through the store merge", () => {
  withFakeClock((clock) => {
    const tracker = createCalloutTracker({ ttlMs: TTL_MS });
    const store = createStore();
    const laps = [lapWithTrap("p1", 1, 92.4)];

    let published = publish(store, tracker.update(snapshot({ laps })));
    assert.strictEqual(published.p1?.length, 1, "callout should appear while racing");

    clock.advance(TTL_MS + 1000);
    published = publish(store, tracker.update(snapshot({ laps })));
    assert.deepStrictEqual(
      published.p1 || [],
      [],
      "expired callout must be cleared in the store, not stranded by the merge",
    );
  });
});

test("in-flight callouts live out their TTL after the race ends", () => {
  withFakeClock((clock) => {
    const tracker = createCalloutTracker({ ttlMs: TTL_MS });
    const store = createStore();
    const laps = [lapWithTrap("p1", 1, 92.4)];

    publish(store, tracker.update(snapshot({ laps })));

    clock.advance(1000);
    let published = publish(store, tracker.update(snapshot({ laps, racing: false })));
    assert.strictEqual(
      published.p1?.length,
      1,
      "a callout mid-display should survive the race finishing",
    );

    clock.advance(TTL_MS);
    published = publish(store, tracker.update(snapshot({ laps, racing: false })));
    assert.deepStrictEqual(published.p1 || [], [], "callout should clear once its TTL elapses");
  });
});

test("no new callouts are raised once racing has stopped", () => {
  withFakeClock(() => {
    const tracker = createCalloutTracker({ ttlMs: TTL_MS });
    const laps = [lapWithTrap("p1", 1, 92.4)];
    const result = tracker.update(snapshot({ laps, racing: false }));
    assert.deepStrictEqual(result.p1 || [], [], "a stopped race must not raise callouts");
  });
});

test("a session change clears the previous session's callouts", () => {
  withFakeClock(() => {
    const tracker = createCalloutTracker({ ttlMs: TTL_MS });
    const store = createStore();

    let published = publish(
      store,
      tracker.update(snapshot({ sessionId: "s1", laps: [lapWithTrap("p1", 1, 92.4)] })),
    );
    assert.strictEqual(published.p1?.length, 1);

    published = publish(store, tracker.update(snapshot({ sessionId: "s2", laps: [] })));
    assert.deepStrictEqual(
      published.p1 || [],
      [],
      "callouts from the previous session must not carry over",
    );
  });
});

test("pilots that never had a callout are not given empty entries", () => {
  withFakeClock(() => {
    const tracker = createCalloutTracker({ ttlMs: TTL_MS });
    const result = tracker.update(
      snapshot({ laps: [lapWithTrap("p1", 1, 92.4), { pilotId: "p2", idx: 1 }] }),
    );
    assert.ok(!("p2" in result), "should not emit an entry for a pilot with no callouts");
  });
});
