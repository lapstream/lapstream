const test = require("node:test");
const assert = require("node:assert");
const http = require("http");

const { readRaceFrame, shiftFrameClock } = require("../services/adapters/raceFrame");
const { pollRaceFrames, urlSource } = require("../services/adapters/raceFrameAdapter");

// --- A race frame from outside ----------------------------------------------------

test("a frame is read as given, with the lists it leaves out null rather than empty", () => {
  const frame = readRaceFrame({
    source: { kind: "bridge" },
    race: { ref: { round: 2, heat: 3 }, label: "Heat 3", className: "Pro", state: "racing", startedAtMs: 1000 },
    entrants: [{ ref: "a1", callsign: "Ace ", number: 7, frequencyMhz: 5658, scoredLaps: 1, laps: [{ number: 1, seconds: 30.5, sectors: [{ seconds: 10 }] }] }],
  });
  assert.deepStrictEqual(frame.source, { kind: "bridge" });
  assert.deepStrictEqual(frame.race, { ref: { round: 2, heat: 3 }, label: "Heat 3", className: "Pro", state: "racing", startedAtMs: 1000 });
  const [ace] = frame.entrants;
  assert.strictEqual(ace.callsign, "Ace ", "kept as sent, for the alias table");
  assert.strictEqual(ace.number, "7");
  assert.deepStrictEqual(ace.laps, [{ number: 1, seconds: 30.5, counts: true, sectors: [{ number: 1, seconds: 10 }] }]);
  assert.deepStrictEqual([ace.speedTraps, ace.pitStops], [null, null]);
});

test("a field of the wrong type becomes null, and a state it doesn't know idle", () => {
  const frame = readRaceFrame({ race: { state: "green", startedAtMs: "soon", ref: "R1" }, entrants: [{ scoredLaps: "x", laps: "none" }, "nobody"] });
  assert.strictEqual(frame.source.kind, "race-frame", "a frame that doesn't name its source");
  assert.deepStrictEqual([frame.race.state, frame.race.startedAtMs, frame.race.ref], ["idle", null, { round: null, heat: null }]);
  assert.strictEqual(frame.entrants.length, 1, "an entrant that isn't an object is left out");
  assert.deepStrictEqual([frame.entrants[0].scoredLaps, frame.entrants[0].laps], [null, null]);
});

test("a source on no race sends a frame with no race; anything not a frame is refused", () => {
  assert.strictEqual(readRaceFrame({ race: null, entrants: [] }), null);
  assert.strictEqual(readRaceFrame({}), null);
  assert.throws(() => readRaceFrame([]), /JSON object/);
  assert.throws(() => readRaceFrame({ race: "Heat 1", entrants: [] }), /`race` is an object/);
  assert.throws(() => readRaceFrame({ race: {}, entrants: null }), /`entrants` is a list/);
});

test("a replay's clock moves the instants and leaves every duration alone", () => {
  const frame = readRaceFrame({ race: { startedAtMs: 1000 }, entrants: [{ startedAtMs: 4000, totalSeconds: 88.2, laps: [{ seconds: 29.7 }] }, { startedAtMs: null }] });
  const shifted = shiftFrameClock(frame, 3600000);
  assert.strictEqual(shifted.race.startedAtMs, 3601000);
  assert.strictEqual(shifted.entrants[0].startedAtMs, 3604000);
  assert.strictEqual(shifted.entrants[1].startedAtMs, null, "a start the frame doesn't give stays unknown");
  assert.strictEqual(shifted.entrants[0].totalSeconds, 88.2);
  assert.deepStrictEqual(shifted.entrants[0].laps, frame.entrants[0].laps);
  assert.strictEqual(shiftFrameClock(frame, 0), frame, "no offset, no copy");
});

// --- Polling ----------------------------------------------------------------------

const FRAME = JSON.stringify({ race: { state: "racing" }, entrants: [] });
const settle = () => new Promise((resolve) => setImmediate(resolve));

// Without the guard, a source slower than the poll interval had a new request fired at it every
// tick, and answers landing out of order showed an older frame after a newer one.
test("a poll still waiting on its read is not overlapped by the next", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let reads = 0;
  let answer;
  const source = {
    pollMs: 1000,
    adaptive: false,
    read: () => {
      reads += 1;
      return new Promise((resolve) => {
        answer = resolve;
      });
    },
  };
  const frames = [];
  const poller = pollRaceFrames(source, { onFrame: (f) => frames.push(f), onUnchanged: () => {}, onError: () => {} });

  t.mock.timers.tick(1000);
  t.mock.timers.tick(1000);
  assert.strictEqual(reads, 1, "no second request while the first is unanswered");

  answer(FRAME);
  await settle();
  assert.strictEqual(frames.length, 1);
  assert.strictEqual(frames[0].frame.race.state, "racing");
  t.mock.timers.tick(1000);
  assert.strictEqual(reads, 2, "polling resumes once the read completes");
  poller.stop();
});

test("an unchanged frame reports only the feed's age, and a broken one an error", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const frames = [];
  const unchanged = [];
  const errors = [];
  let text = FRAME;
  const poller = pollRaceFrames(
    { pollMs: 1000, adaptive: false, read: () => text },
    { onFrame: (f) => frames.push(f), onUnchanged: (s) => unchanged.push(s), onError: (e) => errors.push(e.message) }
  );
  await settle();
  t.mock.timers.tick(1000);
  await settle();
  assert.strictEqual(frames.length, 1);
  assert.strictEqual(unchanged.length, 1);
  assert.strictEqual(unchanged[0].isActive, true);
  text = JSON.stringify({ race: {}, entrants: "four" });
  t.mock.timers.tick(1000);
  await settle();
  assert.match(errors[0], /`entrants` is a list/);
  poller.stop();
});

// A hung request used to leave the feed frozen with no error: the status kept its last value
// because nothing completed, successfully or otherwise.
test("a URL request that never answers is abandoned and reported", async () => {
  const server = http.createServer(() => {});
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    const source = urlSource(`http://127.0.0.1:${port}/`, 200);
    const started = Date.now();
    await assert.rejects(source.read(), /abort|timeout/i);
    assert.ok(Date.now() - started < 3000, "gives up after five polls' worth of time, not never");
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
