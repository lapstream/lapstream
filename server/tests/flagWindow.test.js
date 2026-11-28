const test = require("node:test");
const assert = require("node:assert");
const { createFlagWindow, GRACE_MS } = require("../services/flagWindow");

// A window on a clock the test moves by hand.
function windowAt(startMs = 1_000_000) {
  const clock = { ms: startMs };
  return { clock, flags: createFlagWindow({ now: () => clock.ms }) };
}

const running = (heatDbId, pilots = [{ id: 1, name: "One", videoFrequency: 5740 }]) => ({
  session: { heatDbId, inProgress: true, finished: false },
  pilots,
});
const finished = (heatDbId) => ({ session: { heatDbId, inProgress: false, finished: true }, pilots: [] });
const staged = { session: { heatDbId: null, inProgress: false, finished: false }, pilots: [{ id: 9, videoFrequency: 5740 }] };

test("nothing counts before a race has run", () => {
  const { clock, flags } = windowAt();
  assert.throws(() => flags.raceAt(clock.ms), { code: "NO_RACE" });
  flags.observe(staged);
  assert.throws(() => flags.raceAt(clock.ms), { code: "NO_RACE" });
});

test("a press counts while the race runs, and not before it started", () => {
  const { clock, flags } = windowAt();
  flags.observe(running(7));
  assert.strictEqual(flags.raceAt(clock.ms).heatId, 7);
  assert.throws(() => flags.raceAt(clock.ms - 1), { code: "NO_RACE" });
});

test("the grace runs 10 seconds from the checkered, on the race that finished", () => {
  const { clock, flags } = windowAt();
  flags.observe(running(7));
  clock.ms += 60_000;
  flags.observe(finished(7));
  const checkeredAt = clock.ms;
  // The next race loads within the grace; the feed now lists its pilots.
  clock.ms += 3_000;
  flags.observe(staged);
  const race = flags.raceAt(checkeredAt + GRACE_MS);
  assert.strictEqual(race.heatId, 7);
  assert.deepStrictEqual(race.pilots, [{ id: "1", name: "One", videoFrequency: 5740 }], "the finished race's pilots");
  assert.throws(() => flags.raceAt(checkeredAt + GRACE_MS + 1), { code: "NO_RACE" });
});

test("the next race opens its own window", () => {
  const { clock, flags } = windowAt();
  flags.observe(running(7));
  flags.observe(finished(7));
  clock.ms += 120_000;
  flags.observe(running(8, [{ id: 2, videoFrequency: 5800 }]));
  assert.strictEqual(flags.raceAt(clock.ms).heatId, 8);
  assert.throws(() => flags.raceAt(clock.ms - 1), { code: "NO_RACE" }, "the gap between races doesn't count");
});

test("an aborted start closes the window, and the restart opens a new one", () => {
  const { clock, flags } = windowAt();
  flags.observe(running(7));
  clock.ms += 5_000;
  flags.observe({ session: { heatDbId: 7, inProgress: false, finished: false }, pilots: [] });
  clock.ms += 30_000;
  assert.throws(() => flags.raceAt(clock.ms), { code: "NO_RACE" });
  flags.observe(running(7));
  assert.strictEqual(flags.raceAt(clock.ms).heatId, 7);
});
