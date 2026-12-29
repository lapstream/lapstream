const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { TYPE, encodeRecord, decodeRecord } = require("../services/laprf/protocol");
const { createLaprfReader } = require("../services/laprf/driver");
const { manualClock } = require("../services/clock");
const { playCapture } = require("../services/timing/playback");
const { readNdjson } = require("../services/timing/raceLog");

// The LapRF driver's reading half, on five captures from a V1 on 15 Nov (docs/timers/laprf.md,
// "What the first capture showed" and the blocks after). The fixtures are those captures with
// the capture tool's decoded records left out: playback reads the timer's own bytes, as the
// driver will read them live.

const FIXTURES = path.join(__dirname, "fixtures", "laprf");

// Every driver line a capture plays back as, run out on its own clock.
function played(name) {
  const { lines } = readNdjson(path.join(FIXTURES, `laprf-direct-2026-11-15T${name}.ndjson`));
  const out = [];
  playCapture(lines, { onLine: (line) => out.push(line) }).clock.runUntil(Infinity);
  return out;
}

const crossingsOf = (lines) => lines.filter((line) => line.kind === "crossing");
const healthOf = (lines) => lines.filter((line) => line.kind === "health");
const at = (iso) => Date.parse(`2026-11-15T${iso}Z`);

test("block 2: the first recording's 14 passings, R1 setting off slot 6 too", () => {
  const lines = played("10-19-19");
  const crossings = crossingsOf(lines);
  assert.deepStrictEqual(
    crossings.map((c) => c.number),
    Array.from({ length: 14 }, (_, idx) => idx + 1)
  );
  assert.deepStrictEqual(
    crossings.filter((c) => c.timerSlot === 6).map((c) => c.number),
    [1, 5, 8, 11, 12]
  );
  assert.ok(crossings.every((c) => c.crossedAtMs !== null && !c.resent && !c.repeat));
  // Reported once the signal has fallen: 0.07 to 1.4 seconds after the peak.
  const delays = crossings.map((c) => c.atMs - c.crossedAtMs);
  assert.ok(Math.min(...delays) > 50 && Math.max(...delays) < 1450, `delays ${delays}`);
  // Passings on different slots arrive out of order: number 5 (slot 6) peaked before number 4.
  const [fourth, fifth] = [crossings[3], crossings[4]];
  assert.ok(fifth.timerUs < fourth.timerUs);
});

test("block 2: the timer goes quiet when a second connection takes it, and the first never hears why", () => {
  const health = healthOf(played("10-19-19"));
  assert.deepStrictEqual(
    health.map((h) => h.event),
    ["connected", "quiet", "disconnected"]
  );
  // The second recording connected at 10:26:47; the first heard its last at 10:26:46.
  assert.ok(Math.abs(health[1].lastHeardAtMs - at("10:26:46.357")) < 2);
  assert.ok(Math.abs(health[1].atMs - at("10:26:51.357")) < 2);
});

test("block 2: the second recording's 5 passings can't be put on our clock, as it read no time", () => {
  const lines = played("10-26-47");
  assert.strictEqual(lines.filter((line) => line.kind === "clock").length, 0);
  const crossings = crossingsOf(lines);
  assert.deepStrictEqual(
    crossings.map((c) => c.number),
    [15, 16, 17, 18, 19]
  );
  assert.ok(crossings.every((c) => c.crossedAtMs === null && Number.isFinite(c.timerUs)));
  // It came in at the timer's 14th passing, so nothing before it was missed.
  assert.ok(!healthOf(lines).some((h) => h.event === "missed"));
});

test("block 2b: passings sent again are flagged, and from long before", () => {
  const crossings = crossingsOf(played("12-37-08"));
  const resent = crossings.filter((c) => c.resent);
  assert.deepStrictEqual(
    resent.map((c) => c.number),
    [1, 2, 3, 4, 5]
  );
  assert.ok(resent.every((c) => !c.repeat), "this connection never had them");
  // Block 2's first five, about 2 hours 17 minutes before they came again.
  assert.ok(resent.every((c) => c.atMs - c.crossedAtMs > 2.2 * 3600000));
  assert.deepStrictEqual(
    crossings.filter((c) => !c.resent).map((c) => c.number),
    Array.from({ length: 32 }, (_, idx) => idx + 24)
  );
});

test("block 2b: setting the clock hung the timer: quiet, the reset 21 seconds on, and no reconnecting", () => {
  const health = healthOf(played("12-37-08"));
  const events = health.map((h) => h.event);
  assert.deepStrictEqual(events.slice(0, 4), ["connected", "quiet", "failed", "disconnected"]);
  const [, quiet, reset] = health;
  assert.strictEqual(reset.message, "read ECONNRESET");
  assert.ok(Math.abs(reset.atMs - quiet.lastHeardAtMs - 21500) < 1000);
  const retries = health.slice(4);
  assert.strictEqual(retries.length, 9);
  assert.ok(retries.every((h) => h.event === "failed" && /ETIMEDOUT/.test(h.message)));
  // Passings 20 to 23 came while nothing was connected: before this connection, so not missed.
  assert.ok(!events.includes("missed"));
});

test("block 2c: a power cycle starts the numbers again, and a higher threshold reports later", () => {
  const crossings = crossingsOf(played("13-13-40"));
  assert.deepStrictEqual(
    crossings.map((c) => c.number),
    Array.from({ length: 30 }, (_, idx) => idx + 1)
  );
  // Slot 1's first five walks were at threshold 1500: reported 1.5 to 2.5 seconds after the peak.
  const late = crossings.filter((c) => c.timerSlot === 1).slice(0, 5);
  assert.ok(late.every((c) => c.atMs - c.crossedAtMs > 1400 && c.atMs - c.crossedAtMs < 2500));
});

test("the last capture, the minimum lap read back, has no passings", () => {
  const lines = played("13-29-19");
  assert.strictEqual(crossingsOf(lines).length, 0);
  assert.ok(lines.some((line) => line.kind === "signal"));
});

test("every line from the timer keeps the timer's own bytes", () => {
  const lines = played("10-19-19").filter((line) => line.kind !== "health");
  assert.ok(lines.every((line) => typeof line.raw === "string" && line.raw.startsWith("5a")));
  const crossing = crossingsOf(lines)[0];
  const decoded = decodeRecord(Buffer.from(crossing.raw, "hex"));
  assert.strictEqual(decoded.name, "passing");
  assert.ok(decoded.fields.some((f) => f.name === "passingNumber" && f.value === crossing.number));
});

// A reader fed records built by hand, on a clock moved by hand.
function handFed() {
  const clock = manualClock(Date.parse("2026-11-16T10:00:00Z"));
  const lines = [];
  const reader = createLaprfReader({ clock, onLine: (line) => lines.push(line) });
  reader.connected();
  const status = (count) => encodeRecord(TYPE.status, [[0x24, "u32", count], [0x01, "u8", 1], [0x22, "f32", 900]]);
  const passing = (number, timerMs, flags = 0) =>
    encodeRecord(TYPE.passing, [
      [0x01, "u8", 1],
      [0x21, "u32", number],
      [0x02, "u64", timerMs * 1000],
      [0x22, "u16", 2000],
      [0x23, "u16", flags],
    ]);
  const time = (timerMs) => encodeRecord(TYPE.time, [[0x02, "u64", timerMs * 1000]]);
  const send = (bytes, afterMs = 100) => {
    clock.runUntil(clock.now() + afterMs);
    reader.bytes(bytes);
  };
  return { clock, lines, reader, send, status, passing, time };
}

test("a gap in the passing numbers, or a count ahead of them, is reported as missed", () => {
  const { lines, send, status, passing } = handFed();
  send(status(3));
  send(passing(4, 1000));
  send(passing(7, 2000));
  send(status(9));
  const missed = healthOf(lines).filter((h) => h.event === "missed");
  assert.deepStrictEqual(
    missed.map(({ from, until }) => [from, until]),
    [
      [5, 6],
      [8, 9],
    ]
  );
  // Sent again, a missed one fills its gap; sent again twice, it repeats.
  send(passing(5, 1500, 255));
  send(passing(5, 1500, 255));
  assert.deepStrictEqual(
    crossingsOf(lines).map((c) => [c.number, c.resent, c.repeat]),
    [
      [4, false, false],
      [7, false, false],
      [5, true, false],
      [5, true, true],
    ]
  );
});

test("one clock reading far from the rest moves no crossing, whether early or late", () => {
  const { clock, lines, send, passing, time } = handFed();
  // Readings 10 s apart, the third heard 21 ms early, as after a reconnect, and the fifth 54 ms
  // late, as now and then in a race: a crossing after each is still 10 s from the last.
  const startMs = clock.now() + 1000;
  [0, 0, -21, 0, 54, 0, 0, 0].forEach((lateMs, idx) => {
    const timerMs = 600_000 + idx * 10_000;
    send(time(timerMs), startMs + idx * 10_000 + lateMs - clock.now());
    send(passing(idx + 1, timerMs + 40));
  });
  const at = crossingsOf(lines).map((crossing) => crossing.crossedAtMs);
  const gaps = at.slice(1).map((atMs, idx) => atMs - at[idx]);
  assert.ok(gaps.every((gapMs) => Math.abs(gapMs - 10_000) < 1), `gaps: ${gaps}`);
});

test("numbers starting again, or the timer's clock going back, mean the timer restarted", () => {
  const { clock, lines, send, status, passing, time } = handFed();
  send(time(600000));
  send(passing(1, 600050));
  assert.strictEqual(crossingsOf(lines)[0].crossedAtMs, clock.now() - 100 + 50);
  send(passing(2, 610000));
  send(passing(1, 2000));
  assert.ok(healthOf(lines).some((h) => h.event === "restarted"));
  // The old clock reading no longer holds once the timer has restarted.
  assert.strictEqual(crossingsOf(lines)[2].crossedAtMs, null);
  send(time(3000));
  send(status(1));
  send(time(1000));
  assert.strictEqual(healthOf(lines).filter((h) => h.event === "restarted").length, 2);
  // What a restarted timer counted before it was heard was made while nobody listened.
  send(status(2));
  const missed = healthOf(lines).filter((h) => h.event === "missed");
  assert.deepStrictEqual(
    missed.map(({ from, until }) => [from, until]),
    [[1, 2]]
  );
});

test("bytes that aren't a sound record are reported, not read", () => {
  const { lines, send, passing } = handFed();
  const broken = Buffer.from(passing(1, 1000));
  broken[3] ^= 0xff;
  send(broken);
  send(Buffer.from([0x01, 0x02]));
  assert.deepStrictEqual(
    healthOf(lines).map((h) => h.event),
    ["connected", "garbled", "garbled"]
  );
  assert.strictEqual(crossingsOf(lines).length, 0);
});
