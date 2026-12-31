"use strict";

// Replays captures, recorded race frames, through the real ingest path, and compares the results.
//
//   node bin/replayIngest.js record <outDir> <capture.ndjson>... [--db=<file>]
//   node bin/replayIngest.js diff <dirA> <dirB> [--ignore=<regex>]
//   node bin/replayIngest.js sources <dir>
//   node bin/replayIngest.js log <capture.ndjson>... [--db=<file>] [--heads-up=<laps>] [--speech]
//   node bin/replayIngest.js mock <preset>|--db=<file> [--rounds=<n>] [--speech]
//
// A capture is an NDJSON file of race frames (docs/normalized-schema.md, "Sources and the race
// frame"), each bare or in a polling logger's record. `record` runs each capture through all three
// race-frame sources (the replay, the file and the URL), each into a fresh scratch database, with
// the server's stores wired as index.js wires them (the database's state, judging, commentary), and
// saves every broadcast and the rows ingest wrote. A fake clock sits at each frame's capture time
// and timers are stepped by hand, so a run is repeatable. `diff` compares two recordings of the
// same captures -- before and after a change. `sources` compares the replay with the URL path frame
// by frame; they should agree. `log` replays the captures one after another as one feed, into one
// database, and prints the commentary it wrote. `mock` races a whole event with the mock source --
// a built-in format's, or a copied database's -- session by session, and prints its commentary.
// `--db` starts each run from a copy of an event's database and races into its active event,
// instead of a bare one; `--heads-up=<laps>` scores every race of that bare one on its finishing
// order over that many laps from a common start, so captures of heads-up racing read as it.
// `--speech` prints each line's spoken words with what the speech feed made of it, on the run's
// clock with estimated speaking times: said (and how long after it was written), or dropped. See
// docs/dev-notes.md, "Checking an ingest change by replaying captures".

const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { handDrawnFormat, saveFormat } = require("../tests/formatFixture");

const MODES = ["ndjson", "file", "url"];
// Differ between any two runs: SQLite's own clock and the scratch file paths.
const ALWAYS_IGNORED = "createdAt|updatedAt|filledAt|adapterMeta\\.path";
const TABLES = ["heats", "laps", "results", "pilots", "slot_races", "commentary_lines"];
// The mock's tick, as on the server; its races' length where the format sets none, about a
// two-minute qualifier; and how long a session may run before the run gives up on it.
const MOCK_TICK_MS = 1500;
const MOCK_RACE_LAPS = 4;
const MOCK_TICK_LIMIT = 200000;

const settle = () => new Promise((resolve) => setImmediate(resolve));

// Each capture line's race frame and capture time. `body` is null for a recorded HTTP error or
// an unreadable line.
function readFrames(capturePath) {
  return fs
    .readFileSync(capturePath, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => {
      try {
        const record = JSON.parse(line);
        const wrapped = record && Object.prototype.hasOwnProperty.call(record, "body");
        if (!wrapped) return { body: record, at: null };
        const at = Date.parse(record.timestamp);
        return { body: record.ok === false ? null : record.body, at: Number.isFinite(at) ? at : null };
      } catch {
        return { body: null, at: null };
      }
    });
}

// Replaces Date with one whose "now" the replay sets, so every write and every clock shift
// repeats exactly. Returns the clock to move.
function installFakeClock(startMs) {
  const clock = { now: startMs };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() {
      return clock.now;
    }
  }
  global.Date = FakeDate;
  return clock;
}

// Collects intervals instead of scheduling them; the replay steps them one frame at a time.
function installManualIntervals() {
  const intervals = new Map();
  let nextId = 1;
  global.setInterval = (fn) => {
    const id = nextId++;
    intervals.set(id, fn);
    return id;
  };
  global.clearInterval = (id) => intervals.delete(id);
  return intervals;
}

// An event, session and roster to race into. Ingest never invents pilots (an unknown driver
// becomes an alias for review), so one pilot per nickname in the capture, sorted so ids are
// stable between runs. Its format draws by hand a line-up for each set of pilots the captures
// raced together, so every race fills a slot at its checkered, as at its event: a finished
// race in no slot counts for nothing, and nothing would carry from heat to heat. A set is a
// run of frames racing one heat, so two captures of the same heat with different pilots (a
// synthetic one beside the real one) are two line-ups. `headsUpLaps` scores it on finishing
// order over that many laps, as the Dr Ox bracket races were; else as qualifying, timed from
// each pilot's own start.
function seedEvent(raceStore, frames, headsUpLaps = null) {
  const event = raceStore.createEvent({ name: "Replay", isActive: true });
  raceStore.setActiveEvent(event.id);
  const session = raceStore.createSession(event.id, { name: "Qualifying" });
  raceStore.setActiveSession(session.id);
  const raced = [];
  let heat = null;
  frames.forEach((f) => {
    const race = f.body?.race;
    const nicknames = (f.body?.entrants || []).map((e) => e.callsign).filter(Boolean);
    if (!race || !nicknames.length) return;
    const key = `${race.ref?.round}:${race.ref?.heat}`;
    if (key !== heat) raced.push(new Set());
    heat = key;
    nicknames.forEach((nickname) => raced[raced.length - 1].add(nickname));
  });
  const pilotIds = new Map(
    [...new Set(raced.flatMap((set) => [...set]))]
      .sort()
      .map((nickname) => [nickname, raceStore.createPilot({ name: nickname, nickname }).id])
  );
  const lineups = new Map();
  raced.forEach((set) => {
    const ids = [...set].map((nickname) => pilotIds.get(nickname)).sort((a, b) => a - b);
    lineups.set(ids.join(","), ids);
  });
  const rules = headsUpLaps ? { rankingMode: "race_result", raceDistance: headsUpLaps } : {};
  saveFormat(raceStore, event.id, handDrawnFormat(session.id, [...lineups.values()], rules));
}

// Copies an event's database to `target`, with its write-ahead log when it has one, which holds
// the writes not yet checkpointed into the file. Copied, never opened: the source is often the
// working database, or one a running server has open.
function copyDatabase(source, target) {
  fs.copyFileSync(source, target);
  if (fs.existsSync(`${source}-wal`)) fs.copyFileSync(`${source}-wal`, `${target}-wal`);
}

// adapterManager.start() arguments for a mode.
function adapterArgs(mode, capturePath, liveFile) {
  if (mode === "ndjson") return ["race-frame-replay", { replayPath: capturePath, replayPollMs: 1000 }];
  if (mode === "file") return ["race-frame-file", { raceFramePath: liveFile, raceFramePollMs: 1000 }];
  return ["race-frame-url", { raceFrameUrl: "http://replay.invalid/race-frame", raceFrameUrlPollMs: 1000 }];
}

// The rows ingest writes, for comparing runs.
function dumpTables() {
  const { query } = require("../db/db");
  const rows = {};
  TABLES.forEach((table) => {
    rows[table] = query(`SELECT * FROM ${table} ORDER BY rowid`);
  });
  return rows;
}

// The server's stores, wired as index.js wires them: the database's
// state published, the judging service and the commentary following the store, the speech feed
// taking its lines, and an adapter manager whose resets start from the database's state. The
// speech feed runs on `clock`, its timers stepped by hand (`timers.runUntil`), and tells
// `onDecision` what became of each line.
function serverStores(raceStore, ws, { clock, onDecision }) {
  const { createStore } = require("../services/normalizedStore");
  const createAdapterManager = require("../services/adapterManager");
  const { createJudgingService } = require("../services/judgingService");
  const { createDatabaseState } = require("../services/databaseState");
  const { createCommentaryService } = require("../services/commentary/commentaryService");
  const { createSpeechFeed } = require("../services/commentary/speechFeed");
  const { manualTimers } = require("../services/clock");
  const normalizedStore = createStore();
  const broadcast = () => ws.broadcast({ normalized: normalizedStore.getState(), status: normalizedStore.getState().status });
  const { judgingQueueState } = createJudgingService({ raceStore, normalizedStore, broadcast });
  const { databaseState } = createDatabaseState({ raceStore, judgingQueueState });
  normalizedStore.setState(...databaseState());
  const timers = manualTimers(clock);
  const speechFeed = createSpeechFeed({ normalizedStore, now: () => clock.now, schedule: timers.schedule, onDecision });
  createCommentaryService({ raceStore, normalizedStore, onWritten: speechFeed.add });
  const manager = createAdapterManager({ normalizedStore, raceStore, ws, state: require("../services/state"), baseState: databaseState });
  return { normalizedStore, manager, timers };
}

// Runs every timer the source has set, once, as one poll interval passing.
async function stepTimers(intervals) {
  for (const poll of [...intervals.values()]) await poll();
  await settle();
}

// Replays frames through one adapter, with the server's stores and its commentary, into the
// database DB_PATH names: a copy of `dbFile` when given, replaying into its active event, else a
// fresh one with a bare event. Hands each broadcast to `onBroadcast` with the frame it came
// from, and each speech feed decision to `onDecision`, and returns the raceStore. Runs in its own
// process: the database module reads DB_PATH when it loads.
async function replay(frames, mode, { capturePath = null, dbFile = null, headsUpLaps = null, onBroadcast = () => {}, onDecision = () => {} } = {}) {
  if (dbFile) copyDatabase(dbFile, process.env.DB_PATH);
  const clock = installFakeClock(frames.find((f) => f.body && f.at)?.at ?? Date.parse("2026-01-01T00:00:00Z"));
  const liveFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "replay-ingest-")), "race-frame.json");
  let serving = null;
  global.fetch = async () => ({ ok: true, status: 200, statusText: "OK", text: async () => JSON.stringify(serving?.body || {}) });

  const raceStore = require("../services/raceStore");
  if (!dbFile) seedEvent(raceStore, frames, headsUpLaps);

  let step = 0;
  const ws = { broadcast: (msg) => onBroadcast(step, msg) };
  const intervals = installManualIntervals();
  const { manager, timers } = serverStores(raceStore, ws, { clock, onDecision });
  const serve = (frame) => {
    serving = frame;
    if (frame.at) {
      // What the voice would have said up to this frame, before its lines are written.
      timers.runUntil(frame.at);
      clock.now = frame.at;
    }
    if (mode === "file" && frame.body) fs.writeFileSync(liveFile, JSON.stringify(frame.body));
  };

  // The file and URL adapters read a frame the moment they start, so one must be in place.
  const first = mode === "ndjson" ? 0 : frames.findIndex((f) => f.body);
  serve(frames[first]);
  await manager.start(...adapterArgs(mode, capturePath, liveFile));
  await settle();
  for (step = first + 1; step <= frames.length; step += 1) {
    if (step === frames.length) clock.now += 1000; // one poll past the end
    else if (mode !== "ndjson" && !frames[step].body) continue; // a recorded error: nothing to serve
    else serve(frames[step]);
    await stepTimers(intervals);
  }
  timers.runUntil(Infinity);
  return raceStore;
}

// A bare event racing `preset`, a built-in format, with as many pilots as its first draw seats,
// all entered.
function seedPresetEvent(raceStore, preset) {
  const { getPreset } = require("../services/formatEngine/presets");
  const { createEntrantsService } = require("../services/entrants");
  const { createFormatService } = require("../services/formatService");
  const format = getPreset(preset);
  if (!format) throw new Error(`There's no built-in format called "${preset}"`);
  const draw = Object.values(format.graph.nodes).find((node) => node.type === "draw");
  const seats = draw.lineups.reduce((sum, lineup) => sum + lineup.seats, 0);
  const event = raceStore.createEvent({ name: format.name, isActive: true });
  raceStore.setActiveEvent(event.id);
  const entrants = [...Array(seats).keys()].map((i) => raceStore.createPilot({ name: `Pilot ${i + 1}`, nickname: `Pilot ${i + 1}` }).id);
  const formatService = createFormatService({ raceStore });
  createEntrantsService({ raceStore, formatService }).change(event.id, { enter: entrants.map((pilotId) => ({ pilotId })) });
  formatService.createFromTemplate(event.id, { preset });
}

// Runs the mock source through each session of the active event's format in turn, as an operator
// would: an open-ended session stopped after `rounds` rounds, and the next session made active
// and the source started again once a session's running order runs out. Into the database
// DB_PATH names, as `replay` does; returns the raceStore.
async function mockEvent({ preset, dbFile, rounds, onDecision = () => {} }) {
  if (dbFile) copyDatabase(dbFile, process.env.DB_PATH);
  const clock = installFakeClock(Date.parse("2026-01-01T10:00:00Z"));
  const raceStore = require("../services/raceStore");
  if (!dbFile) seedPresetEvent(raceStore, preset);
  const intervals = installManualIntervals();
  const { normalizedStore, manager, timers } = serverStores(raceStore, { broadcast: () => {} }, { clock, onDecision });

  const graph = raceStore.getFormat(raceStore.resolveEventId())?.graph;
  if (!graph) throw new Error("The event has no format for the mock to race");
  for (const frame of graph.frames) {
    const sessionId = Number(frame.sessionId);
    const open = frame.nodes.some((id) => graph.nodes[id]?.repeats === "open");
    if (open && raceStore.getSession(sessionId).stopAfterRound == null) raceStore.setSessionStop(sessionId, { round: rounds, mode: "round" });
    raceStore.setActiveSession(sessionId);
    await manager.start("mock", { mockSeed: "replay", mockUpdateMs: MOCK_TICK_MS, mockRaceLaps: MOCK_RACE_LAPS });
    if (manager.getCurrent().status.state === "error") {
      console.error(`${raceStore.getSession(sessionId).name}: no race to run, skipped`);
      continue;
    }
    // Until its last race has the flag and nothing is left to run.
    const ranOut = (state) => state.raceFlags.state === "finished" && state.derived.nextHeat === null;
    for (let tick = 0; !ranOut(normalizedStore.getState()); tick += 1) {
      if (tick > MOCK_TICK_LIMIT) throw new Error(`${raceStore.getSession(sessionId).name} never ran out of races`);
      timers.runUntil(clock.now + MOCK_TICK_MS);
      await stepTimers(intervals);
    }
  }
  // Before the stop, which clears the speech feed's queue as a source stopping does.
  timers.runUntil(Infinity);
  await manager.stop();
  return raceStore;
}

// Replays one capture through one adapter and writes the recording.
async function recordOne(capturePath, mode, outPath, dbFile) {
  const frames = readFrames(capturePath);
  const broadcasts = [];
  const onBroadcast = (frame, msg) => broadcasts.push({ frame, msg: JSON.parse(JSON.stringify(msg)) });
  await replay(frames, mode, { capturePath, dbFile, onBroadcast });
  fs.writeFileSync(outPath, JSON.stringify({ mode, frames: frames.length, broadcasts, db: dumpTables() }));
  console.log(`${path.basename(outPath)}: ${frames.length} frames, ${broadcasts.length} broadcasts`);
}

// Prints the active event's commentary log to stdout, a line each: the clock time, the moment's
// kind and the line. With `decisions`, the speech feed's by line id, each line's spoken words
// instead, after what the feed made of it: "said +1.2s" (how long after it was written),
// "stale", "superseded" or "cleared"; and a count of each at the top.
function printLog(raceStore, decisions = null) {
  const eventId = raceStore.resolveEventId();
  const lines = raceStore.listCommentaryLines(eventId);
  const width = Math.max(0, ...lines.map((line) => line.kind.length));
  const out = [`${raceStore.getEvent(eventId).name}: ${lines.length} lines`];
  if (decisions) out[0] += ` (${speechSummary(lines, decisions)})`;
  lines.forEach((line) => {
    const said = decisions ? `${heard(line, decisions).padEnd(11)}  ${line.spoken}` : line.text;
    out.push(`${new Date(line.atMs).toTimeString().slice(0, 8)}  ${line.kind.padEnd(width)}  ${said}`);
  });
  process.stdout.write(`${out.join("\n")}\n`);
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;

// What the speech feed made of a line: "said +1.2s", or why it was not said.
function heard(line, decisions) {
  const { decision, atMs } = decisions.get(line.id) || { decision: "unsaid" };
  return decision === "said" ? `said +${seconds(atMs - line.atMs)}` : decision;
}

// How many lines the speech feed said and dropped, each way, and how long the said ones waited.
function speechSummary(lines, decisions) {
  const counts = {};
  lines.forEach((line) => {
    const decision = decisions.get(line.id)?.decision || "unsaid";
    counts[decision] = (counts[decision] || 0) + 1;
  });
  const waits = lines.filter((line) => decisions.get(line.id)?.decision === "said").map((line) => decisions.get(line.id).atMs - line.atMs);
  const tally = Object.entries(counts).map(([decision, n]) => `${decision} ${n}`);
  if (!waits.length) return tally.join(", ");
  return `${tally.join(", ")}; said ${seconds(waits.reduce((a, b) => a + b, 0) / waits.length)} after it was written on average, ${seconds(Math.max(...waits))} at most`;
}

// What the speech feed made of each line, by line id, and the listener that keeps it.
function keptDecisions() {
  const decisions = new Map();
  return { decisions, onDecision: ({ line, decision, atMs }) => decisions.set(line.id, { decision, atMs }) };
}

// Replays the captures one after another as one feed, through the URL path the server polls
// live, and prints the commentary log of the event they raced in, as it is said with `speech`.
async function logOne(captures, dbFile, headsUpLaps, speech) {
  const { decisions, onDecision } = keptDecisions();
  printLog(await replay(captures.flatMap(readFrames), "url", { dbFile, headsUpLaps, onDecision }), speech ? decisions : null);
}

// Races a whole event with the mock source and prints its commentary log, as it is said with
// `speech`.
async function mockOne(preset, dbFile, rounds, speech) {
  const { decisions, onDecision } = keptDecisions();
  printLog(await mockEvent({ preset, dbFile, rounds, onDecision }), speech ? decisions : null);
}

// Runs this script with `args` in a fresh process, on a scratch database deleted afterwards.
function inScratch(args, options) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "replay-ingest-db-"));
  const env = { ...process.env, DB_PATH: path.join(scratch, "db.sqlite"), SETTINGS_PATH: path.join(scratch, "config.json") };
  const run = spawnSync(process.execPath, [__filename, ...args], { env, ...options });
  if (run.status !== 0) process.exitCode = 1;
  fs.rmSync(scratch, { recursive: true, force: true });
  return run;
}

const dbArgs = (dbFile) => (dbFile ? [`--db=${dbFile}`] : []);
const speechArgs = (speech) => (speech ? ["--speech"] : []);

// Runs every capture through every adapter, each in a fresh process and database.
function record(outDir, captures, dbFile) {
  fs.mkdirSync(outDir, { recursive: true });
  captures.forEach((capture) => {
    MODES.forEach((mode) => {
      const out = path.join(outDir, `${path.basename(capture, ".ndjson")}-${mode}.json`);
      const run = inScratch(["--record-one", capture, mode, out, ...dbArgs(dbFile)], { encoding: "utf8" });
      process.stdout.write(run.stdout);
      if (run.status !== 0) process.stderr.write(run.stderr);
    });
  });
}

// Prints the commentary log of the captures replayed in turn, in one fresh process and database.
function log(captures, dbFile, headsUpLaps, speech) {
  inScratch(["--log-one", ...captures, ...dbArgs(dbFile), ...(headsUpLaps ? [`--heads-up=${headsUpLaps}`] : []), ...speechArgs(speech)], { stdio: "inherit" });
}

// Prints the commentary log of a whole event raced by the mock source, in one fresh process and
// database: a built-in format's, or the active event's of a copied database.
function mock(preset, dbFile, rounds, speech) {
  inScratch(["--mock-one", ...(preset ? [preset] : []), ...dbArgs(dbFile), `--rounds=${rounds}`, ...speechArgs(speech)], { stdio: "inherit" });
}

// Walks two values and reports each differing leaf path to `note`.
function walk(a, b, at, note) {
  if (a === b) return;
  const bothObjects = a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b);
  if (!bothObjects) {
    note(at, a, b);
    return;
  }
  if (Array.isArray(a) && a.length !== b.length) note(`${at}.length`, a.length, b.length);
  const keys = Array.isArray(a) ? [...a.keys()].filter((i) => i < b.length) : new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.forEach((key) => walk(a[key], b[key], Array.isArray(a) ? `${at}[${key}]` : `${at}.${key}`, note));
}

// Every path that differs between two recordings (array indices folded), with how often
// and a first example.
function diffRecordings(a, b, ignore) {
  const paths = new Map();
  const note = (where) => (at, x, y) => {
    const pattern = at.replace(/\[\d+\]/g, "[]");
    if (ignore.test(pattern)) return;
    const entry = paths.get(pattern) || { count: 0, example: `${where} ${at}: ${JSON.stringify(x)?.slice(0, 100)} -> ${JSON.stringify(y)?.slice(0, 100)}` };
    entry.count += 1;
    paths.set(pattern, entry);
  };
  const n = Math.max(a.broadcasts.length, b.broadcasts.length);
  for (let i = 0; i < n; i += 1) {
    walk(a.broadcasts[i], b.broadcasts[i], "broadcast", note(`#${i}`));
  }
  walk(a.db, b.db, "db", note("db"));
  return paths;
}

// Compares each recording in dirA with its namesake in dirB.
function diff(dirA, dirB, extraIgnore) {
  const ignore = new RegExp(extraIgnore ? `${ALWAYS_IGNORED}|${extraIgnore}` : ALWAYS_IGNORED);
  fs.readdirSync(dirA)
    .filter((name) => name.endsWith(".json") && fs.existsSync(path.join(dirB, name)))
    .forEach((name) => {
      const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      const paths = diffRecordings(read(dirA), read(dirB), ignore);
      console.log(`${name}: ${paths.size ? `${paths.size} differing paths` : "IDENTICAL"}`);
      [...paths.entries()].slice(0, 8).forEach(([p, e]) => console.log(`  ${String(e.count).padStart(5)}x ${p}\n         ${e.example}`));
      if (paths.size) process.exitCode = 1;
    });
}

// The replay against the URL path, frame by frame: each frame's last normalized state,
// leaving out what differs by design: status, clock, and the feed's `source`, which names
// the source running (race-frame-replay or race-frame-url).
function sources(dir) {
  const scrub = (normalized) =>
    JSON.stringify({ ...normalized, source: undefined }, (key, value) => (["status", "clock", "meta", "lastUpdateMs", "createdAt"].includes(key) ? undefined : value));
  const byFrame = (file) => {
    const frames = new Map();
    JSON.parse(fs.readFileSync(file, "utf8")).broadcasts.forEach((b) => frames.set(b.frame, scrub(b.msg.normalized)));
    return frames;
  };
  fs.readdirSync(dir)
    .filter((name) => name.endsWith("-ndjson.json") && fs.existsSync(path.join(dir, name.replace("-ndjson", "-url"))))
    .forEach((name) => {
      const replay = byFrame(path.join(dir, name));
      const live = byFrame(path.join(dir, name.replace("-ndjson", "-url")));
      const shared = [...replay.keys()].filter((f) => live.has(f));
      const differing = shared.filter((f) => replay.get(f) !== live.get(f));
      console.log(`${name.replace("-ndjson.json", "")}: ${shared.length} frames, ${differing.length} differ${differing.length ? `: ${differing.slice(0, 12).join(", ")}` : ""}`);
      if (differing.length) process.exitCode = 1;
    });
}

// Ends a child process when its run settles, failing it on an error.
function exitAfter(run) {
  run
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

const [command, ...rest] = process.argv.slice(2);
const option = (name) => rest.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const args = rest.filter((a) => !a.startsWith("--"));
const rounds = Number(option("rounds") ?? 4);
const headsUpLaps = option("heads-up") === null ? null : Number(option("heads-up"));
const speech = rest.includes("--speech");
const usage =
  "usage: replayIngest.js record <outDir> <capture.ndjson>... [--db=<file>] | diff <dirA> <dirB> [--ignore=<regex>] | sources <dir> | log <capture.ndjson>... [--db=<file>] [--heads-up=<laps>] [--speech] | mock <preset>|--db=<file> [--rounds=<n>] [--speech]";
// The inner commands race into the database DB_PATH names, which without one is the working
// database: `record`, `log` and `mock` run them on a scratch one. One run by hand raced a mock
// event into data/db.sqlite (29 Oct 2026).
if (command?.startsWith("--") && !process.env.DB_PATH) {
  console.error(`${command} is run by record, log and mock, on a scratch database; it needs DB_PATH`);
  process.exit(2);
}
if (command === "--record-one") {
  exitAfter(recordOne(...args, option("db")));
} else if (command === "--log-one" || command === "--mock-one") {
  // The log alone on stdout, so it can go to a file; whatever else the run prints, to stderr.
  console.log = console.error;
  exitAfter(command === "--log-one" ? logOne(args, option("db"), headsUpLaps, speech) : mockOne(args[0] ?? null, option("db"), rounds, speech));
} else if (command === "mock" && args.length + (option("db") ? 1 : 0) === 1 && Number.isInteger(rounds) && rounds > 0) {
  mock(args[0] ?? null, option("db"), rounds, speech);
} else if (command === "record" && args.length >= 2) {
  record(args[0], args.slice(1), option("db"));
} else if (command === "diff" && args.length >= 2) {
  diff(args[0], args[1], option("ignore"));
} else if (command === "sources" && args.length === 1) {
  sources(args[0]);
} else if (command === "log" && args.length >= 1 && (headsUpLaps === null || (Number.isInteger(headsUpLaps) && headsUpLaps > 0))) {
  log(args, option("db"), headsUpLaps, speech);
} else {
  console.error(usage);
  process.exitCode = 2;
}
