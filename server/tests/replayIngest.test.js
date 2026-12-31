const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { scratchStore } = require("./testHarness");
const { handDrawnFormat, saveFormat } = require("./formatFixture");

// The replay harness (bin/replayIngest.js). With `--db` it replays into the active event of a
// copy of the database given, commentary and all, and never writes to the database it copied:
// this file's own scratch database is the one copied, open as it is, with its writes still in
// the write-ahead log. `mock` races a whole event of a built-in format.

const { raceStore } = scratchStore("replay-db-");
const event = raceStore.createEvent({ name: "Copied", isActive: true });
raceStore.setActiveEvent(event.id);
const session = raceStore.createSession(event.id, { name: "Qualifying" });
raceStore.setActiveSession(session.id);
const acePilot = raceStore.createPilot({ name: "Ace", nickname: "Ace" });
// Ace's heat fills a slot, so it is ranked and its result announced: a race in no slot has neither.
saveFormat(raceStore, event.id, handDrawnFormat(session.id, [[acePilot.id]]));

const SCRIPT = path.join(__dirname, "..", "bin", "replayIngest.js");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "replay-test-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

// One pilot's heat as a polling logger writes it: staging, racing, a lap, finished.
const START = Date.parse("2026-08-29T14:00:00Z");
const at = (seconds) => new Date(START + seconds * 1000).toISOString();
const race = (state, started) => ({ ref: { round: 1, heat: 1 }, className: "Pro", label: "Heat 1/1", state, startedAtMs: started ? START + 1000 : null });
const ace = (laps) => ({ ref: 1, callsign: "Ace", position: 1, scoredLaps: laps.length, laps: laps.map((seconds, i) => ({ number: i + 1, seconds })) });
const capture = path.join(dir, "heat.ndjson");
fs.writeFileSync(
  capture,
  [
    [0, race("staging", false), ace([])],
    [2, race("racing", true), ace([])],
    [31, race("racing", true), ace([29])],
    [32, race("finished", true), ace([29])],
  ]
    .map(([s, frameRace, entrant]) => JSON.stringify({ timestamp: at(s), ok: true, body: { race: frameRace, entrants: [entrant] } }))
    .join("\n")
);

// The copied database's files as they stand: the database and its write-ahead log.
const fingerprint = () =>
  ["", "-wal"].map((suffix) => {
    const file = `${process.env.DB_PATH}${suffix}`;
    return fs.existsSync(file) ? crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex") : null;
  });
const replay = (...args) => spawnSync(process.execPath, [SCRIPT, ...args, `--db=${process.env.DB_PATH}`], { encoding: "utf8" });

test("record --db replays into the copied event, with its commentary, and leaves the source as it was", () => {
  const before = fingerprint();
  const out = path.join(dir, "recordings");
  const run = replay("record", out, capture);
  assert.strictEqual(run.status, 0, run.stderr);

  const recording = JSON.parse(fs.readFileSync(path.join(out, "heat-url.json"), "utf8"));
  assert.ok(recording.db.heats.length > 0, "the heat was recorded");
  recording.db.heats.forEach((heat) => assert.strictEqual(heat.sessionId, session.id));
  assert.deepStrictEqual(
    recording.db.commentary_lines.map((line) => [line.eventId, line.kind]),
    [
      [event.id, "welcome"],
      [event.id, "race-start"],
      [event.id, "result"],
      [event.id, "round-start"],
      [event.id, "up-next"],
    ]
  );
  assert.deepStrictEqual(fingerprint(), before);
});

test("mock races a built-in format session by session, so its log has the format's moments", () => {
  const run = spawnSync(process.execPath, [SCRIPT, "mock", "one-final", "--rounds=1"], { encoding: "utf8" });
  assert.strictEqual(run.status, 0, run.stderr);
  const [title, ...lines] = run.stdout.trim().split(/\r?\n/);
  assert.match(title, /^Qualifying into one final: \d+ lines$/);
  const said = new Set(lines.map((line) => line.split(/\s+/)[1]));
  ["race-start", "result", "up-next", "round-start", "ranking-complete", "rundown", "rundown-out", "winner"].forEach((kind) =>
    assert.ok(said.has(kind), `${kind} is said`)
  );
});

test("log --heads-up scores the captures as heads-up races of that many laps", () => {
  const said = (...flags) => {
    const run = spawnSync(process.execPath, [SCRIPT, "log", capture, ...flags], { encoding: "utf8" });
    assert.strictEqual(run.status, 0, run.stderr);
    return run.stdout.split(/\r?\n/).map((line) => line.split(/\s+/)[1]);
  };
  assert.ok(said("--heads-up=1").includes("winner"), "a heads-up race has a winner at the line");
  assert.ok(!said().includes("winner"), "without it, a qualifying heat has none");
});

test("log prints the copied event's commentary", () => {
  const run = replay("log", capture);
  assert.strictEqual(run.status, 0, run.stderr);
  const lines = run.stdout.trim().split(/\r?\n/);
  assert.strictEqual(lines[0], "Copied: 5 lines");
  // The kinds are padded to the longest, round-start's, and two spaces.
  assert.match(lines[1], /^\d\d:\d\d:\d\d {2}welcome {6}\S/);
  assert.match(lines[2], /^\d\d:\d\d:\d\d {2}race-start {3}\S/);
  assert.match(lines[3], /^\d\d:\d\d:\d\d {2}result {7}\S/);
  assert.match(lines[4], /^\d\d:\d\d:\d\d {2}round-start {2}\S/);
  assert.match(lines[5], /^\d\d:\d\d:\d\d {2}up-next {6}\S/);
});
