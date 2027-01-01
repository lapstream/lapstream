const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { normalizeLook } = require("../services/lookShape");
const { STARTER_LOOK } = require("../shared/looks.mjs");
const { courseLine } = require("../shared/trackLine.mjs");

// A temporary database for one test, with DB_PATH pointed at it. `at(version)` builds it as it
// stood after that migration, to seed; `open()` loads db.js afresh, so every pending migration
// runs against the file; `done(db)` closes it, puts DB_PATH back and deletes its folder.
function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "race-db-"));
  const file = path.join(dir, "db.sqlite");
  const prevPath = process.env.DB_PATH;
  process.env.DB_PATH = file;
  return {
    file,
    at(version) {
      const db = new (require("better-sqlite3"))(file);
      require("../db/db").applyMigrations(db, version);
      return db;
    },
    open() {
      delete require.cache[require.resolve("../db/db")];
      return require("../db/db").getDb();
    },
    done(db) {
      db.close();
      delete require.cache[require.resolve("../db/db")];
      process.env.DB_PATH = prevPath;
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Migration 109 does away with each event's own copy of a track, which the ones before it are about.
const EVENT_TRACKS_UNTIL = 108;

test("lap_sectors table and heats index exist after migrations", () => {
  const tmp = tempDb();
  const db = tmp.open();

  const lapSectorsTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='lap_sectors'")
    .get();
  assert.ok(lapSectorsTable, "lap_sectors table should be created");

  const indexes = db.prepare("PRAGMA index_list('heats')").all();
  const hasHeatUnique = indexes.some((idx) => idx.name === "idx_heats_session_heat");
  assert.ok(hasHeatUnique, "heats should have idx_heats_session_heat unique index");

  // Rounds were flattened into heats in migration 19.
  const roundsTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='rounds'")
    .get();
  assert.strictEqual(roundsTable, undefined, "rounds table should be dropped");
  const heatCols = db.prepare("PRAGMA table_info('heats')").all().map((c) => c.name);
  assert.ok(heatCols.includes("roundName"), "heats.roundName should exist");
  assert.ok(heatCols.includes("roundNumber"), "heats.roundNumber should exist");
  assert.ok(!heatCols.includes("roundId"), "heats.roundId should be gone");

  tmp.done(db);
});

// Migration 20 rebuilt `sessions` with scoring columns of its own, and 39 dropped them again:
// a race's rules live on its format group now (docs/design/format-graph.md).
test("sessions keep no scoring rules, and keep their active index through the rebuild", () => {
  const tmp = tempDb();
  const db = tmp.open();

  const cols = db.prepare("PRAGMA table_info('sessions')").all();
  const byName = Object.fromEntries(cols.map((c) => [c.name, c]));
  assert.ok(byName.isActive, "sessions.isActive should survive the rebuild (migration 19)");
  assert.ok(byName.raceType, "sessions.raceType should survive the rebuild");

  // The scoring columns are GONE, not merely unused -- startType in particular is derived,
  // never stored.
  ["rankingMode", "scoringLaps", "raceDistance"].forEach((name) =>
    assert.strictEqual(byName[name], undefined, `sessions.${name} should be dropped (migration 39)`)
  );
  assert.strictEqual(byName.scoringMode, undefined, "sessions.scoringMode should be dropped");
  assert.strictEqual(byName.startType, undefined, "sessions.startType should be dropped");
  assert.strictEqual(byName.lapQuota, undefined, "sessions.lapQuota should be dropped");

  const eventCols = db.prepare("PRAGMA table_info('events')").all();
  const eventScoringLaps = eventCols.find((c) => c.name === "scoringLaps");
  assert.ok(eventScoringLaps, "events.scoringLaps should exist: it is the default window");
  assert.strictEqual(eventScoringLaps.dflt_value, "3");

  // Dropped along with the old table if it is not recreated, and nothing would fail
  // loudly afterwards -- an event would just quietly end up with two active sessions.
  const indexes = db.prepare("PRAGMA index_list('sessions')").all();
  assert.ok(
    indexes.some((i) => i.name === "idx_sessions_active"),
    "idx_sessions_active must be recreated after the table swap"
  );

  tmp.done(db);
});

// The whole chain, driven from a real pre-migration database rather than a fresh one: a
// database stamped at version 19 upgrades, and its sessions keep who they are while their
// scoring rules go (to the format, migration 39).
test("a version-19 database upgrades, and its sessions keep their identity", () => {
  const tmp = tempDb();

  // Build the schema as it stood after migration 19, then let db.js run the rest over it.
  //
  // Only the tables the migrations under test read or rewrite are seeded. `results` is
  // here because it is not optional: a database stamped at version 19 has necessarily
  // run migration 1, which creates it, so a later migration is entitled to ALTER it
  // (migration 21 does). Leaving it out made this fixture a schema no real database has
  // ever had, and the chain failed on it. `judging_events` is here for the same reason,
  // now that migration 29 (well past 19) ALTERs it too, and `lap_sectors` (migration 7),
  // `speed_traps` and `pit_stops` (migration 9), which migration 67 clears.
  const Database = require("better-sqlite3");
  const seed = new Database(tmp.file);
  seed.exec(`
    CREATE TABLE events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      isActive INTEGER DEFAULT 0,
      judgingEnabled INTEGER DEFAULT 0,
      createdAt TEXT
    );
    CREATE TABLE results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pilotId INTEGER,
      heatId INTEGER,
      totalTime REAL,
      bestLap REAL,
      UNIQUE(pilotId, heatId)
    );
    -- pilots as migration 19 left them: migration 57 ALTERs it.
    CREATE TABLE pilots (
      id INTEGER PRIMARY KEY,
      name TEXT,
      code TEXT,
      teamColor TEXT,
      nickname TEXT,
      teamName TEXT,
      teamId INTEGER
    );
    -- Created well before migration 19: migration 58 clears rows from it.
    CREATE TABLE pilot_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      normalizedNickname TEXT,
      needsReview INTEGER DEFAULT 0
    );
    -- heats and laps as migration 19 left them: migrations 30-32 ALTER heats and build
    -- views over laps, so a version-19 database necessarily has both.
    CREATE TABLE heats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      eventId INTEGER,
      sessionId INTEGER,
      heatNumber INTEGER,
      label TEXT,
      raceName TEXT,
      roundName TEXT,
      roundNumber INTEGER,
      startedAt TEXT,
      finishedAt TEXT
    );
    CREATE UNIQUE INDEX idx_heats_session_heat ON heats(sessionId, heatNumber);
    CREATE TABLE laps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pilotId INTEGER,
      heatId INTEGER,
      lapTime REAL,
      lapNumber INTEGER,
      timestamp INTEGER
    );
    CREATE TABLE lap_sectors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lapId INTEGER NOT NULL,
      sectorIndex INTEGER NOT NULL,
      timeMs REAL,
      display TEXT,
      createdAt TEXT,
      FOREIGN KEY(lapId) REFERENCES laps(id) ON DELETE CASCADE
    );
    CREATE TABLE speed_traps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pilotId INTEGER NOT NULL,
      heatId INTEGER NOT NULL,
      lapStart INTEGER,
      lapFinish INTEGER,
      trapNumber INTEGER,
      speedKph REAL,
      createdAt TEXT
    );
    CREATE TABLE pit_stops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pilotId INTEGER NOT NULL,
      heatId INTEGER NOT NULL,
      lapStart INTEGER,
      lapFinish INTEGER,
      stopNumber INTEGER,
      timeMs REAL,
      createdAt TEXT
    );
    CREATE TABLE judging_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      eventId INTEGER NOT NULL,
      sessionId INTEGER,
      pilotId INTEGER,
      lapIdx INTEGER,
      timestamp INTEGER,
      reason TEXT,
      severity TEXT,
      status TEXT DEFAULT 'flagged',
      createdBy TEXT,
      createdAt TEXT,
      updatedAt TEXT,
      resolvedBy TEXT,
      resolvedAt TEXT,
      action TEXT,
      reasonOverride TEXT,
      note TEXT,
      adjustmentsJson TEXT,
      clipViewed INTEGER DEFAULT 0,
      clipStatus TEXT,
      clipPath TEXT,
      clipError TEXT,
      clipStartMs INTEGER,
      clipEndMs INTEGER
    );
    CREATE TABLE sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      eventId INTEGER NOT NULL,
      name TEXT,
      orderNumber INTEGER,
      createdAt TEXT,
      scoringMode TEXT,
      raceType TEXT,
      startType TEXT DEFAULT 'lap_only',
      lapQuota INTEGER,
      isActive INTEGER DEFAULT 0,
      FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
      UNIQUE(eventId, orderNumber)
    );
    INSERT INTO events (id, name, isActive) VALUES (1, 'Legacy Event', 1);
    INSERT INTO sessions (id, eventId, name, orderNumber, scoringMode, raceType, startType, lapQuota, isActive)
    VALUES
      (1, 1, 'One',   1, 'fastest_1',     'individual', 'lap_only', NULL, 1),
      (2, 1, 'Two',   2, 'fastest_2',     'individual', 'lap_only', NULL, 0),
      (3, 1, 'Three', 3, 'fastest_3',     'team',       'lap_only', NULL, 0),
      (4, 1, 'Final', 4, 'race_position', 'individual', 'heads_up', 3,    0);
  `);
  seed.pragma("user_version = 19");
  seed.close();

  const db = tmp.open();

  const rows = db.prepare("SELECT * FROM sessions ORDER BY id").all();
  assert.deepStrictEqual(rows.map((r) => [r.id, r.name]), [
    [1, "One"],
    [2, "Two"],
    [3, "Three"],
    [4, "Final"],
  ]);
  ["scoringMode", "startType", "lapQuota", "rankingMode", "scoringLaps", "raceDistance"].forEach((name) =>
    assert.ok(!(name in rows[0]), `sessions.${name} is gone`)
  );
  assert.strictEqual(rows[2].raceType, "team", "raceType must not be lost in the rebuild");
  assert.strictEqual(rows[0].isActive, 1, "the active session stays active");
  assert.strictEqual(db.prepare("SELECT scoringLaps FROM events WHERE id = 1").get().scoringLaps, 3);

  tmp.done(db);
});

// Migration 35 drops `laps.timestamp`. It was never a crossing time -- three writers put
// three different things in it -- and no source can supply one, so the column went rather
// than being renamed. The lap rows themselves must survive, and so must `v_laps`, which
// named the column and therefore had to be rebuilt around it.
test("migration 35 drops laps.timestamp and keeps the lap rows and v_laps", () => {
  const tmp = tempDb();

  // A version-34 database: `laps` still has the column, and the pre-35 view names it.
  const seed = tmp.at(34);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (901, 'Laps');
    INSERT INTO heats (id, eventId, label) VALUES (3, 901, 'Heat 1');
    INSERT INTO pilots (id, name, code) VALUES (7, 'Pilot 7', 'P7');
    INSERT INTO laps (id, pilotId, heatId, lapTime, lapNumber, timestamp) VALUES
      (1, 7, 3, 34.5, 1, 1700000000000),
      (2, 7, 3, 33.9, 2, 1700000000000);
    -- Points at laps.id, which is why migration 35 drops the column instead of rebuilding
    -- the table: a rebuild would have to preserve these ids by hand.
    INSERT INTO lap_sectors (lapId, sectorIndex, timeMs) VALUES (2, 1, 11000);
  `);
  seed.close();

  const db = tmp.open();

  const lapCols = db.prepare("PRAGMA table_info('laps')").all().map((c) => c.name);
  assert.strictEqual(lapCols.includes("timestamp"), false, "laps.timestamp should be dropped");
  assert.deepStrictEqual(lapCols, ["id", "pilotId", "heatId", "lapTime", "lapNumber"]);

  const laps = db.prepare("SELECT id, lapNumber, lapTime FROM laps ORDER BY lapNumber").all();
  assert.deepStrictEqual(
    laps,
    [
      { id: 1, lapNumber: 1, lapTime: 34.5 },
      { id: 2, lapNumber: 2, lapTime: 33.9 },
    ],
    "lap rows and their ids must survive the drop"
  );

  // The view had to be recreated, so prove it both exists and no longer names the column.
  const viewRows = db.prepare("SELECT lapNumber FROM v_laps ORDER BY lapNumber").all();
  assert.deepStrictEqual(viewRows.map((r) => r.lapNumber), [1, 2]);
  const viewSql = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='view' AND name='v_laps'")
    .get().sql;
  assert.strictEqual(/timestamp/.test(viewSql), false, "v_laps should not reference timestamp");

  assert.strictEqual(
    db.prepare("SELECT lapId FROM lap_sectors").get().lapId,
    2,
    "lap_sectors must still point at the same lap"
  );

  tmp.done(db);
});

// Migration 29 replaces the per-incident clip pipeline with one continuous recording per
// race: a new race_recordings table, plus judging_events getting a pointer into it.
test("migration 29 creates race_recordings and links judging_events to it", () => {
  const tmp = tempDb();
  const db = tmp.open();

  const recordingsTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='race_recordings'")
    .get();
  assert.ok(recordingsTable, "race_recordings table should be created");

  const recordingCols = db.prepare("PRAGMA table_info('race_recordings')").all().map((c) => c.name);
  ["eventId", "sessionId", "roundLabel", "heatLabel", "startedAtMs", "endedAtMs", "fileName", "filePath", "status", "hadAbort", "errorMessage"].forEach(
    (name) => assert.ok(recordingCols.includes(name), `race_recordings.${name} should exist`)
  );

  const judgingCols = db.prepare("PRAGMA table_info('judging_events')").all().map((c) => c.name);
  assert.ok(judgingCols.includes("recordingId"), "judging_events.recordingId should exist");
  assert.ok(judgingCols.includes("markerOffsetMs"), "judging_events.markerOffsetMs should exist");
  // The old clip columns are left in place, unused -- dropping them was judged unnecessary
  // risk for a purely additive change (see the migration's comment).
  assert.ok(judgingCols.includes("clipStatus"), "old clipStatus column should survive, unused");

  tmp.done(db);
});

// Migration 43: saved laps follow the feed, so the live detector's flags waiting on a human
// are applied as the feed would have applied them, and every automatic flag goes. Seeded at
// version 42 with the four flags the working database held on the 2026 Northern European
// Regional Finals.
test("migration 43 applies the waiting feed flags and logs them", () => {
  const tmp = tempDb();
  const seed = tmp.at(42);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (901, 'NERF');
    INSERT INTO heats (id, eventId, label) VALUES (901, 901, 'Heat 3/6');
    INSERT INTO pilots (id, name, code) VALUES (68, 'BigSplash', 'BSQ');
    INSERT INTO laps (id, pilotId, heatId, lapTime, lapNumber) VALUES
      (1, 68, 901, 13.843968, 1), (2, 68, 901, 31.891968, 2), (3, 68, 901, 27.798016, 3), (4, 68, 901, 28.537856, 4);
    INSERT INTO lap_sectors (lapId, sectorIndex, timeMs) VALUES (4, 1, 9000);
    INSERT INTO lap_corrections (heatId, pilotId, lapNumber, action, lapTimeMs, source, status, createdAt) VALUES
      (901, 68, 1, 'retime', 45736, 'feed_diff', 'pending', '2026-09-19T16:59:30.094Z'),
      (901, 68, 2, 'retime', 27798, 'feed_diff', 'pending', '2026-09-19T16:59:30.101Z'),
      (901, 68, 3, 'retime', 28538, 'feed_diff', 'pending', '2026-09-19T16:59:30.106Z'),
      (901, 68, 4, 'void', NULL, 'feed_diff', 'pending', '2026-09-19T16:59:30.111Z'),
      (901, 68, NULL, 'review', NULL, 'feed_diff', 'pending', '2026-09-19T16:59:31.000Z'),
      (901, 68, 1, 'retime', 99999, 'feed_diff', 'dismissed', '2026-09-19T16:59:32.000Z'),
      (901, 68, NULL, 'dns', NULL, 'operator', 'applied', '2026-09-19T17:00:00.000Z');
  `);
  seed.close();

  const db = tmp.at(43);

  assert.deepStrictEqual(
    db.prepare("SELECT lapNumber, lapTime FROM laps ORDER BY lapNumber").all(),
    [
      { lapNumber: 1, lapTime: 45.736 },
      { lapNumber: 2, lapTime: 27.798 },
      { lapNumber: 3, lapTime: 28.538 },
    ],
    "the laps are the feed's final ones; the dismissed retime is not applied"
  );
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM lap_sectors").get().n, 0, "the dropped lap's sectors go");
  assert.deepStrictEqual(
    db.prepare("SELECT lapNumber, fromMs, toMs, changedAt FROM feed_lap_changes ORDER BY id").all(),
    [
      { lapNumber: 1, fromMs: 13844, toMs: 45736, changedAt: "2026-09-19T16:59:30.094Z" },
      { lapNumber: 2, fromMs: 31892, toMs: 27798, changedAt: "2026-09-19T16:59:30.101Z" },
      { lapNumber: 3, fromMs: 27798, toMs: 28538, changedAt: "2026-09-19T16:59:30.106Z" },
      { lapNumber: 4, fromMs: 28538, toMs: null, changedAt: "2026-09-19T16:59:30.111Z" },
    ]
  );
  assert.deepStrictEqual(
    db.prepare("SELECT action, source FROM lap_corrections").all(),
    [{ action: "dns", source: "operator" }],
    "an operator's correction stays; every automatic flag goes"
  );

  tmp.done(db);
});

// Migration 44: each heat's official result becomes its first version, and where it came
// from moves off the rows onto that version.
test("migration 44 makes each held official result a version", () => {
  const tmp = tempDb();
  const seed = tmp.at(43);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (901, 'Versions');
    INSERT INTO heats (id, eventId, label) VALUES (901, 901, 'Heat 1/2'), (902, 901, 'Heat 2/2');
    INSERT INTO pilots (id, name, code) VALUES (68, 'BigSplash', 'BSQ');
    INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (68, 901, 31.0, 1), (68, 902, 30.5, 1);
    INSERT INTO official_results (id, heatId, pilotId, scoredLaps, source, targetId, snapshotId, updatedAt)
      VALUES (1, 901, 68, 1, 'scrape', 7, 11, '2026-09-30T10:00:00.000Z');
    INSERT INTO official_laps (resultId, heatId, lapNumber, lapTime) VALUES (1, 901, 1, 29.9);
  `);
  seed.close();
  // Only as far as 44: migration 65 later moves versions from heats onto slots.
  const db = tmp.at(44);

  assert.deepStrictEqual(
    db.prepare("SELECT heatId, source, targetId, snapshotId, savedAt FROM result_versions").all(),
    [{ heatId: 901, source: "scrape", targetId: 7, snapshotId: 11, savedAt: "2026-09-30T10:00:00.000Z" }],
    "one version per heat with a result, none for a heat on the feed"
  );
  const cols = db.prepare("PRAGMA table_info('official_results')").all().map((c) => c.name);
  ["source", "targetId", "snapshotId", "updatedAt"].forEach((name) =>
    assert.ok(!cols.includes(name), `official_results.${name} moved to the version`)
  );
  assert.deepStrictEqual(
    db.prepare("SELECT heatId, lapTime FROM v_laps ORDER BY heatId").all(),
    [
      { heatId: 901, lapTime: 29.9 },
      { heatId: 902, lapTime: 30.5 },
    ],
    "the official heat reads its version's laps, the other its live ones"
  );

  tmp.done(db);
});

// Migration 45: "did not start" moves onto the result's rows and the corrections overlay goes.
// A heat on the feed with corrections becomes a typed-in version of what they amounted to; a
// heat with an official result keeps it, since its corrections never counted.
test("migration 45 turns corrections into a typed-in version, and drops them", () => {
  const tmp = tempDb();
  const seed = tmp.at(44);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (901, 'DNS');
    INSERT INTO heats (id, eventId, label) VALUES (901, 901, 'D1 Mains'), (902, 901, 'D2 Mains');
    INSERT INTO pilots (id, name, code) VALUES (76, 'SamNav', 'DAV'), (77, 'Ace', 'ACE'), (78, 'Bee', 'BEE');
    INSERT INTO results (pilotId, heatId, scoredLaps, feedPosition) VALUES (76, 901, 0, 3), (77, 901, 3, 1), (78, 901, 2, 2);
    INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES
      (77, 901, 30.0, 1), (77, 901, 31.0, 2), (78, 901, 32.0, 1), (78, 901, 12.0, 2);
    INSERT INTO lap_corrections (heatId, pilotId, lapNumber, action, lapTimeMs, source, status, createdAt) VALUES
      (901, 76, NULL, 'dns', NULL, 'operator', 'applied', '2026-09-30T18:23:11.340Z'),
      (901, 78, 2, 'void', NULL, 'operator', 'applied', '2026-09-30T18:24:00.000Z'),
      (902, 76, NULL, 'dns', NULL, 'operator', 'applied', '2026-09-30T18:25:00.000Z');
    INSERT INTO result_versions (id, heatId, source, savedAt) VALUES (1, 902, 'scrape', '2026-09-30T10:00:00.000Z');
    INSERT INTO official_results (heatId, versionId, pilotId, scoredLaps) VALUES (902, 1, 76, 2);
  `);
  seed.close();
  // Only as far as 45: migration 65 later moves versions from heats onto slots.
  const db = tmp.at(45);

  assert.deepStrictEqual(
    db.prepare("SELECT heatId, source, savedAt FROM result_versions ORDER BY id").all(),
    [
      { heatId: 902, source: "scrape", savedAt: "2026-09-30T10:00:00.000Z" },
      { heatId: 901, source: "manual", savedAt: "2026-09-30T18:24:00.000Z" },
    ],
    "a typed-in version for the feed heat, saved when its last correction was"
  );
  const rows = db
    .prepare("SELECT id, pilotId, didNotStart, scoredLaps FROM official_results WHERE heatId = 901 ORDER BY pilotId")
    .all()
    .map(({ id, ...row }) => ({
      ...row,
      laps: db.prepare("SELECT lapTime FROM official_laps WHERE resultId = ? ORDER BY lapNumber").all(id).map((l) => l.lapTime),
    }));
  assert.deepStrictEqual(rows, [
    { pilotId: 76, didNotStart: 1, scoredLaps: 0, laps: [] },
    { pilotId: 77, didNotStart: 0, scoredLaps: 3, laps: [30, 31, null] },
    { pilotId: 78, didNotStart: 0, scoredLaps: 1, laps: [32] },
  ], "the DNS marked, the void applied, and the feed's credited lap kept for a pilot no correction touched");
  assert.strictEqual(db.prepare("SELECT didNotStart FROM v_results WHERE heatId = 901 AND pilotId = 76").get().didNotStart, 1);
  assert.strictEqual(
    db.prepare("SELECT name FROM sqlite_master WHERE name IN ('lap_corrections', 'v_corrections')").all().length,
    0,
    "the corrections table and its view are gone"
  );

  tmp.done(db);
});

// Migration 46: judging moves from an event-wide switch to the format's groups. An event that
// had it on keeps it, as advisory on every group of its current format.
test("migration 46 moves an event's judging switch onto its format's groups", () => {
  const tmp = tempDb();
  const seed = tmp.at(45);
  const graph = (judging) =>
    JSON.stringify({
      nodes: {
        q: { id: "q", type: "rankingGroup", ...(judging ? { judging } : {}) },
        b: { id: "b", type: "nodeGroup" },
        board: { id: "board", type: "board" },
      },
      frames: [],
    });
  seed.prepare("INSERT INTO events (id, name, judgingEnabled) VALUES (901, 'On', 1), (902, 'Off', 0), (903, 'On, no format', 1)").run();
  const addVersion = seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (?, ?, ?)");
  addVersion.run(901, 1, graph(null));
  addVersion.run(901, 2, graph("judged"));
  addVersion.run(902, 1, graph(null));
  seed.close();
  const db = tmp.open();

  const nodesOf = (eventId, version) =>
    JSON.parse(db.prepare("SELECT graph FROM format_versions WHERE eventId = ? AND version = ?").get(eventId, version).graph).nodes;
  assert.deepStrictEqual(
    [nodesOf(901, 2).q.judging, nodesOf(901, 2).b.judging, nodesOf(901, 2).board.judging],
    ["judged", "advisory", undefined],
    "the current version's groups: a mode already set stays, the rest become advisory"
  );
  assert.strictEqual(nodesOf(901, 1).q.judging, undefined, "an older version is history, and stays as it was");
  assert.strictEqual(nodesOf(902, 1).q.judging, undefined, "an event with judging off is unchanged");
  const cols = db.prepare("PRAGMA table_info('events')").all().map((c) => c.name);
  assert.ok(!cols.includes("judgingEnabled"), "events.judgingEnabled is gone");

  tmp.done(db);
});

test("migration 48 drops the lap edits' columns, and their flags read upheld", () => {
  const tmp = tempDb();
  const seed = tmp.at(47);
  seed.prepare("INSERT INTO events (id, name) VALUES (901, 'Judged')").run();
  const flag = seed.prepare("INSERT INTO judging_events (eventId, status, action, note) VALUES (901, ?, ?, ?)");
  flag.run("invalidated", "invalidateLap", "Lap 2 invalidated");
  flag.run("upheld", "invalidateLap", null);
  flag.run("rejected", "rejectFlag", null);
  flag.run("flagged", null, null);
  seed.close();
  const db = tmp.open();

  assert.deepStrictEqual(
    db.prepare("SELECT status, note FROM judging_events ORDER BY id").all().map((r) => [r.status, r.note]),
    [
      ["upheld", "Lap 2 invalidated"],
      ["upheld", null],
      ["rejected", null],
      ["flagged", null],
    ]
  );
  const cols = db.prepare("PRAGMA table_info('judging_events')").all().map((c) => c.name);
  ["action", "reasonOverride", "adjustmentsJson"].forEach((col) => assert.ok(!cols.includes(col), `${col} is gone`));

  tmp.done(db);
});

// Migration 52: a ranking group's `runs` becomes `repeats`, in every version and every saved format.
test("migration 52 renames a ranking group's runs to repeats everywhere it is saved", () => {
  const tmp = tempDb();
  const seed = tmp.at(51);
  const graph = JSON.stringify({
    nodes: {
      q: { id: "q", type: "rankingGroup", runs: "open" },
      a: { id: "a", type: "rankingGroup", runs: 3 },
      board: { id: "board", type: "board" },
    },
    frames: [],
  });
  seed.prepare("INSERT INTO events (id, name) VALUES (911, 'Renamed')").run();
  seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (911, 1, ?), (911, 2, ?)").run(graph, graph);
  seed.prepare("INSERT INTO format_templates (name, graph) VALUES ('Old', ?)").run(graph);
  seed.close();
  const db = tmp.open();

  const graphs = [
    ...db.prepare("SELECT graph FROM format_versions WHERE eventId = 911").all(),
    ...db.prepare("SELECT graph FROM saved_format_versions").all(),
  ].map((row) => JSON.parse(row.graph).nodes);
  assert.strictEqual(graphs.length, 3);
  graphs.forEach((nodes) => {
    assert.deepStrictEqual([nodes.q.repeats, nodes.a.repeats], ["open", 3]);
    assert.ok(!("runs" in nodes.q) && !("runs" in nodes.a), "the old name is gone");
    assert.deepStrictEqual(nodes.board, { id: "board", type: "board" });
  });

  tmp.done(db);
});

// Migration 53: a track's sector timers were "gates", which are the obstacles on a track.
test("migration 53 keeps a track's sector timers under their new name", () => {
  const tmp = tempDb();
  const seed = tmp.at(52);
  seed.prepare("INSERT INTO events (id, name) VALUES (912, 'Timed')").run();
  seed.prepare("INSERT INTO event_tracks (eventId, pointsJson, gatesJson, aspect) VALUES (912, '[]', '[[0.5,0.2]]', 1.5)").run();
  seed.close();
  const db = tmp.at(EVENT_TRACKS_UNTIL);

  assert.deepStrictEqual(JSON.parse(db.prepare("SELECT loneTimingPointsJson FROM event_tracks WHERE eventId = 912").get().loneTimingPointsJson).map(({ at }) => at), [[0.5, 0.2]]);
  const cols = db.prepare("PRAGMA table_info('event_tracks')").all().map((c) => c.name);
  assert.ok(!cols.includes("gatesJson"), "the old name is gone");

  tmp.done(db);
});

// Migration 54: a bracket says whether it is double elimination; every saved one was.
test("migration 54 marks every saved bracket as double elimination without a small final", () => {
  const tmp = tempDb();
  const seed = tmp.at(53);
  const graph = JSON.stringify({
    nodes: {
      bracket: { id: "bracket", type: "nodeGroup", bracket: "fai16", final: "single" },
      "bracket.R1": { id: "bracket.R1", type: "rankingGroup", parent: "bracket" },
    },
    frames: [],
  });
  seed.prepare("INSERT INTO events (id, name) VALUES (913, 'Bracketed')").run();
  seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (913, 1, ?)").run(graph);
  seed.prepare("INSERT INTO format_templates (name, graph) VALUES ('Bracketed', ?)").run(graph);
  seed.close();
  // Only as far as its own migration, as a later one may change the same nodes.
  const db = tmp.at(54);

  const graphs = [
    db.prepare("SELECT graph FROM format_versions WHERE eventId = 913").get(),
    db.prepare("SELECT graph FROM format_templates WHERE name = 'Bracketed'").get(),
  ].map((row) => JSON.parse(row.graph).nodes);
  graphs.forEach((nodes) => {
    assert.deepStrictEqual(nodes.bracket, { id: "bracket", type: "nodeGroup", bracket: "fai16", final: "single", doubleElimination: true, smallFinal: false });
    assert.deepStrictEqual(nodes["bracket.R1"], { id: "bracket.R1", type: "rankingGroup", parent: "bracket" });
  });

  tmp.done(db);
});

// Migration 55: the race commentary's log, kept with its event and gone with it.
test("migration 55 adds the commentary log, whose lines go when their event is deleted", () => {
  const tmp = tempDb();
  const seed = tmp.at(54);
  seed.prepare("INSERT INTO events (id, name) VALUES (914, 'Commentated')").run();
  seed.close();
  const db = tmp.open();

  db.prepare("INSERT INTO commentary_lines (eventId, atMs, kind, text, valuesJson) VALUES (914, 1, 'race-start', 'We are racing', '{}')").run();
  db.prepare("DELETE FROM events WHERE id = 914").run();
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM commentary_lines").get().n, 0);

  tmp.done(db);
});

// Migration 56: each commentary line as it is said; a line written before keeps its text.
test("migration 56 gives each commentary line its spoken words, its text for a line already written", () => {
  const tmp = tempDb();
  const seed = tmp.at(55);
  seed.prepare("INSERT INTO events (id, name) VALUES (915, 'Spoken')").run();
  seed.prepare("INSERT INTO commentary_lines (eventId, atMs, kind, text, valuesJson) VALUES (915, 1, 'winner', 'Moxie_FPV wins it, 1:30.4', '{}')").run();
  seed.close();
  const db = tmp.open();

  assert.deepStrictEqual(db.prepare("SELECT text, spoken FROM commentary_lines").get(), { text: "Moxie_FPV wins it, 1:30.4", spoken: "Moxie_FPV wins it, 1:30.4" });

  tmp.done(db);
});

// Migration 57: a pilot's "say it as", none to begin with.
test("migration 57 gives pilots a spoken name, empty for those already there", () => {
  const tmp = tempDb();
  const seed = tmp.at(56);
  seed.prepare("INSERT INTO pilots (id, name) VALUES (916, 'SuPeRNoVa')").run();
  seed.close();
  const db = tmp.open();

  assert.strictEqual(db.prepare("SELECT spokenName FROM pilots WHERE id = 916").get().spokenName, null);

  tmp.done(db);
});

// Migration 58: aliases left waiting on review for a nickname a pilot already has.
test("migration 58 clears only the aliases waiting on a nickname a pilot has", () => {
  const tmp = tempDb();
  const seed = tmp.at(57);
  seed.prepare("INSERT INTO pilots (id, name, nickname) VALUES (917, 'Mock', 'Pilot 1'), (918, 'Real', 'Real One'), (919, 'None', NULL)").run();
  const alias = seed.prepare("INSERT INTO pilot_aliases (pilotId, rawNickname, normalizedNickname, matchedBy, needsReview) VALUES (?, ?, ?, ?, ?)");
  alias.run(null, "Pilot 1", "pilot 1", "mock-unmatched", 1);
  alias.run(null, "Team Tempest", "team tempest", "unmatched", 1);
  alias.run(918, "Real One", "real one", "manual", 0);
  seed.close();
  const db = tmp.open();

  assert.deepStrictEqual(db.prepare("SELECT rawNickname FROM pilot_aliases ORDER BY id").all().map((a) => a.rawNickname), ["Team Tempest", "Real One"]);

  tmp.done(db);
});

// Migration 60: the Format page's new words reach the formats and locks already saved.
// A format saved both ways a migration has to reach, an event's version and a saved format. Returns
// the event's id.
function saveFormat(seed, graph) {
  const event = seed.prepare("INSERT INTO events (name) VALUES ('E')").run().lastInsertRowid;
  seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (?, 1, ?)").run(event, graph);
  seed.prepare("INSERT INTO format_templates (name, graph) VALUES ('T', ?)").run(graph);
  return event;
}

// What saveFormat saved, and its nodes, as the migrations left them: the version's, then the saved format's, which 104
// and 107 move.
function savedGraphs(db) {
  const savedFormats = db.pragma("user_version", { simple: true }) < 104 ? "format_templates" : "saved_format_versions";
  return ["format_versions", savedFormats].map((table) => JSON.parse(db.prepare(`SELECT graph FROM ${table}`).get().graph));
}
const savedNodes = (db) => savedGraphs(db).map((graph) => graph.nodes);

test("migration 60 renames draws, pooled rankings, a bracket's distance and hand locks", () => {
  const tmp = tempDb();
  const seed = tmp.at(59);
  const graph = JSON.stringify({
    nodes: {
      d: { id: "d", type: "heatGenerator", title: "Heat generator 2", pattern: "snake" },
      own: { id: "own", type: "heatGenerator", title: "Qualifying draw", pattern: "hand" },
      m: { id: "m", type: "merged", title: "Merged ranking", combine: "best" },
      b: { id: "b", type: "nodeGroup", bracket: "fai16", laps: 4 },
      g: { id: "g", type: "rankingGroup", title: "Merged in name only", raceDistance: 3 },
    },
    frames: [],
  });
  const event = saveFormat(seed, graph);
  const lock = seed.prepare("INSERT INTO lineup_locks (eventId, nodeId, lineupIndex, pilotIds, reason, keptSignature) VALUES (?, ?, ?, '[1,2]', ?, ?)");
  lock.run(event, "g", 0, "confirmed", "sig");
  lock.run(event, "g", 1, "raced", null);
  seed.close();

  // Only as far as its own migration, as a later one may change the same nodes.
  const db = tmp.at(60);
  savedNodes(db).forEach((nodes) => {
    assert.deepStrictEqual(nodes.d, { id: "d", type: "draw", title: "Draw 2", seeding: "snake" });
    assert.deepStrictEqual(nodes.own, { id: "own", type: "draw", title: "Qualifying draw", seeding: "hand" });
    assert.deepStrictEqual(nodes.m, { id: "m", type: "pooled", title: "Pooled ranking", combine: "best" });
    assert.deepStrictEqual(nodes.b, { id: "b", type: "nodeGroup", bracket: "fai16", raceDistance: 4 });
    assert.deepStrictEqual(nodes.g, { id: "g", type: "rankingGroup", title: "Merged in name only", raceDistance: 3 });
  });
  assert.deepStrictEqual(
    db.prepare("SELECT lineupIndex, reason, keptSignature FROM lineup_locks ORDER BY lineupIndex").all(),
    [{ lineupIndex: 0, reason: "hand", keptSignature: "sig" }, { lineupIndex: 1, reason: "raced", keptSignature: null }]
  );
  assert.throws(() => db.prepare("UPDATE lineup_locks SET reason = 'confirmed'").run(), /CHECK/);
  tmp.done(db);
});

test("migration 61 wires each Standings node's qualifying ranking in from what fed its draw", () => {
  const tmp = tempDb();
  const seed = tmp.at(60);
  const r0 = [{ node: "q", out: "rank" }];
  const graph = JSON.stringify({
    nodes: {
      q: { id: "q", type: "rankingGroup" },
      d: { id: "d", type: "draw", ins: { in: [{ node: "q", out: "top" }] } },
      unfed: { id: "unfed", type: "draw" },
      b: { id: "b", type: "nodeGroup", ins: { in: [{ node: "q", out: "rank" }] } },
      "b.in": { id: "b.in", type: "groupInput", parent: "b" },
      "b.seeding": { id: "b.seeding", type: "draw", parent: "b", ins: { in: [{ node: "b.in", out: "seeds" }] } },
      plain: { id: "plain", type: "standings", seedFrom: "d", ins: { r0 } },
      inner: { id: "inner", type: "standings", parent: "b", seedFrom: "b.seeding" },
      outer: { id: "outer", type: "standings", seedFrom: "b.seeding" },
      blank: { id: "blank", type: "standings", seedFrom: null, ins: { r0 } },
      nothing: { id: "nothing", type: "standings", seedFrom: "unfed" },
      untouched: { id: "untouched", type: "standings", ins: { r0 } },
    },
    frames: [],
  });
  saveFormat(seed, graph);
  seed.close();

  const db = tmp.open();
  savedNodes(db).forEach((nodes) => {
    assert.deepStrictEqual(nodes.plain, { id: "plain", type: "standings", ins: { r0, qualifying: [{ node: "q", out: "top" }] } });
    assert.deepStrictEqual(nodes.inner.ins, { qualifying: [{ node: "b.in", out: "seeds" }] }, "inside the bracket, from its Group Input");
    assert.deepStrictEqual(nodes.outer.ins, { qualifying: [{ node: "q", out: "rank" }] }, "outside the bracket, from what feeds it");
    assert.deepStrictEqual(nodes.blank, { id: "blank", type: "standings", ins: { r0 } });
    assert.deepStrictEqual(nodes.nothing, { id: "nothing", type: "standings" });
    assert.deepStrictEqual(nodes.untouched, { id: "untouched", type: "standings", ins: { r0 } });
  });
  db.close();
});

test("migration 63 keeps only ranking groups, brackets and draws in a session", () => {
  const tmp = tempDb();
  const seed = tmp.at(62);
  const running = { order: "linear", sequence: ["g"] };
  const graph = JSON.stringify({
    nodes: {
      g: { id: "g", type: "rankingGroup" },
      d: { id: "d", type: "draw" },
      s: { id: "s", type: "standings" },
      b: { id: "b", type: "board" },
      r: { id: "r", type: "reroute" },
    },
    frames: [{ id: "f", sessionId: 1, nodes: ["d", "g", "s", "b", "r"], running }],
  });
  saveFormat(seed, graph);
  seed.close();

  const db = tmp.open();
  savedGraphs(db).forEach((saved) => {
    assert.deepStrictEqual(saved.frames, [{ id: "f", sessionId: 1, nodes: ["d", "g"], running }]);
    assert.ok(saved.nodes.s && saved.nodes.b && saved.nodes.r, "the nodes stay, out of the session");
  });
  db.close();
});

test("migration 62 makes a Standings node's rows tiers, and the rows of Combined points and Pooled rankings rankings", () => {
  const tmp = tempDb();
  const seed = tmp.at(61);
  const q = [{ node: "q", out: "rank" }];
  const graph = JSON.stringify({
    nodes: {
      s: { id: "s", type: "standings", rows: [{ label: "Row 1", elim: false }, { label: "A Final", elim: true }], ins: { r0: q, r1: q, qualifying: q } },
      p: { id: "p", type: "points", rows: [{ label: "Row 2", points: [3] }], ins: { r0: q } },
      m: { id: "m", type: "pooled", rows: [{ label: "Saturday" }], ins: { r0: q } },
      g: { id: "g", type: "rankingGroup", ins: { lu0: q } },
    },
    frames: [],
  });
  saveFormat(seed, graph);
  seed.close();

  // Only as far as its own migration, as a later one may change the same nodes.
  const db = tmp.at(62);
  savedNodes(db).forEach((nodes) => {
    assert.deepStrictEqual(nodes.s, { id: "s", type: "standings", tiers: [{ label: "Tier 1", elim: false }, { label: "A Final", elim: true }], ins: { t0: q, t1: q, qualifying: q } });
    assert.deepStrictEqual(nodes.p, { id: "p", type: "points", rankings: [{ label: "Ranking 2", points: [3] }], ins: { r0: q } });
    assert.deepStrictEqual(nodes.m, { id: "m", type: "pooled", rankings: [{ label: "Saturday" }], ins: { r0: q } });
    assert.deepStrictEqual(nodes.g, { id: "g", type: "rankingGroup", ins: { lu0: q } });
  });
  db.close();
});

// Migration 65: saved results and results-site pages move from the race onto the slot it fills;
// a race keeps only the feed's record. A version on a race in no slot has nowhere to go.
test("migration 65 moves saved results and site pages onto the slot each race fills", () => {
  const tmp = tempDb();
  const seed = tmp.at(64);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (901, 'Slots');
    INSERT INTO sessions (id, eventId, name, orderNumber) VALUES (901, 901, 'Quals', 1);
    INSERT INTO heats (id, eventId, sessionId, label) VALUES (901, 901, 901, 'Heat 1'), (902, 901, 901, 'Heat 2');
    INSERT INTO pilots (id, name, code) VALUES (68, 'BigSplash', 'BSQ');
    INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (68, 901, 31.0, 1), (68, 902, 30.5, 1);
    INSERT INTO slots (eventId, slotKey, heatId, seq) VALUES (901, 'q:1:0', 901, 1);
    INSERT INTO result_versions (id, heatId, source, savedAt) VALUES
      (1, 901, 'scrape', '2026-09-30T10:00:00.000Z'), (2, 902, 'manual', '2026-09-30T11:00:00.000Z');
    INSERT INTO official_results (id, heatId, versionId, pilotId, scoredLaps) VALUES (1, 901, 1, 68, 1), (2, 902, 2, 68, 1);
    INSERT INTO official_laps (resultId, heatId, lapNumber, lapTime) VALUES (1, 901, 1, 29.9), (2, 902, 1, 28.0);
    INSERT INTO scrape_targets (id, eventId, url, kind, heatId, matchedBy) VALUES
      (1, 901, 'https://x/1', 'race_result', 901, 'key'), (2, 901, 'https://x/2', 'race_result', 902, 'operator');
  `);
  seed.close();
  const db = tmp.at(65);

  assert.deepStrictEqual(
    db.prepare("SELECT id, eventId, slotKey, source FROM result_versions").all(),
    [{ id: 1, eventId: 901, slotKey: "q:1:0", source: "scrape" }],
    "the slotted race's version is its slot's; the other race's had no slot to go to"
  );
  assert.deepStrictEqual(db.prepare("SELECT versionId FROM official_results").all(), [{ versionId: 1 }]);
  assert.deepStrictEqual(
    db.prepare("SELECT id, slotKey, matchedBy FROM scrape_targets ORDER BY id").all(),
    [
      { id: 1, slotKey: "q:1:0", matchedBy: "key" },
      { id: 2, slotKey: null, matchedBy: null },
    ],
    "a page bound to a race in no slot is left unbound"
  );
  assert.deepStrictEqual(
    db.prepare("SELECT heatId, lapTime FROM v_laps ORDER BY heatId").all(),
    [
      { heatId: 901, lapTime: 29.9 },
      { heatId: 902, lapTime: 30.5 },
    ],
    "the slotted race reads its slot's saved laps, the other its feed record"
  );
  ["result_versions", "official_results", "official_laps", "scrape_targets"].forEach((table) =>
    assert.ok(
      !db.prepare(`PRAGMA table_info('${table}')`).all().some((c) => c.name === "heatId"),
      `${table} no longer names a race`
    )
  );
  tmp.done(db);
});

test("migration 67 removes the races made only to hold a site result, and their slots keep it", () => {
  const tmp = tempDb();
  const seed = tmp.at(66);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (911, 'Site fills');
    INSERT INTO sessions (id, eventId, name, orderNumber) VALUES (911, 911, 'Quals', 1);
    INSERT INTO heats (id, eventId, sessionId, label, source) VALUES (911, 911, 911, 'Heat 1', 'scrape'), (912, 911, 911, 'Heat 2', 'feed');
    INSERT INTO pilots (id, name, code) VALUES (68, 'BigSplash', 'BSQ');
    INSERT INTO laps (id, pilotId, heatId, lapTime, lapNumber) VALUES (911, 68, 911, 29.9, 1), (912, 68, 912, 30.5, 1);
    INSERT INTO lap_sectors (lapId, sectorIndex, timeMs) VALUES (911, 1, 9900);
    INSERT INTO results (pilotId, heatId, scoredLaps) VALUES (68, 911, 1), (68, 912, 1);
    INSERT INTO slots (eventId, slotKey, heatId, seq) VALUES (911, 'q:1:0', 911, 1), (911, 'q:1:1', 912, 2);
    INSERT INTO result_versions (id, eventId, slotKey, source, savedAt) VALUES (1, 911, 'q:1:0', 'scrape', '2026-09-30T10:00:00.000Z');
    INSERT INTO official_results (id, versionId, pilotId, scoredLaps) VALUES (1, 1, 68, 1);
    INSERT INTO official_laps (resultId, lapNumber, lapTime) VALUES (1, 1, 29.9);
    INSERT INTO scrape_targets (id, eventId, url, kind, slotKey, matchedBy) VALUES (1, 911, 'https://x/1', 'race_result', 'q:1:0', 'key');
  `);
  seed.close();
  const db = tmp.at(67);

  assert.deepStrictEqual(db.prepare("SELECT id FROM heats WHERE eventId = 911").all(), [{ id: 912 }], "the feed's race stays");
  assert.deepStrictEqual(db.prepare("SELECT slotKey, heatId FROM slots WHERE eventId = 911").all(), [{ slotKey: "q:1:1", heatId: 912 }]);
  ["laps", "results"].forEach((table) =>
    assert.strictEqual(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE heatId = 911`).get().n, 0, `its ${table} go with it`)
  );
  assert.strictEqual(db.prepare("SELECT COUNT(*) AS n FROM lap_sectors").get().n, 0);
  assert.deepStrictEqual(db.prepare("SELECT slotKey FROM scrape_targets").all(), [{ slotKey: "q:1:0" }], "the page stays on its slot");
  assert.deepStrictEqual(
    db.prepare("SELECT slotKey, heatId, lapTime FROM v_slot_laps WHERE eventId = 911 ORDER BY slotKey").all(),
    [
      { slotKey: "q:1:0", heatId: null, lapTime: 29.9 },
      { slotKey: "q:1:1", heatId: 912, lapTime: 30.5 },
    ],
    "the slot counts its site result with no race"
  );
  assert.deepStrictEqual(db.prepare("SELECT heatId FROM v_laps WHERE heatId IS NULL").all(), [], "and the race views keep to races");
  tmp.done(db);
});

test("migration 69 gives every saved ranking group and bracket a new group's race rules", () => {
  const tmp = tempDb();
  const seed = tmp.at(68);
  const graph = JSON.stringify({
    nodes: {
      quali: { id: "quali", type: "rankingGroup", rankingMode: "consecutive" },
      bracket: { id: "bracket", type: "nodeGroup", bracket: "fai16" },
      "bracket.R1": { id: "bracket.R1", type: "rankingGroup", parent: "bracket" },
      board: { id: "board", type: "board", name: "quali" },
    },
    frames: [],
  });
  seed.prepare("INSERT INTO events (id, name) VALUES (914, 'Race rules')").run();
  seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (914, 1, ?)").run(graph);
  seed.prepare("INSERT INTO format_templates (name, graph) VALUES ('Race rules', ?)").run(graph);
  seed.close();
  const db = tmp.at(69);

  const rules = { timeLimitSeconds: null, windowSeconds: 30, minLapSeconds: 3, countdown: "random" };
  [
    db.prepare("SELECT graph FROM format_versions WHERE eventId = 914").get(),
    db.prepare("SELECT graph FROM format_templates WHERE name = 'Race rules'").get(),
  ]
    .map((row) => JSON.parse(row.graph).nodes)
    .forEach((nodes) => {
      assert.deepStrictEqual(nodes.quali, { id: "quali", type: "rankingGroup", rankingMode: "consecutive", ...rules });
      assert.deepStrictEqual(nodes.bracket, { id: "bracket", type: "nodeGroup", bracket: "fai16", ...rules });
      assert.deepStrictEqual(nodes["bracket.R1"], { id: "bracket.R1", type: "rankingGroup", parent: "bracket", ...rules });
      assert.deepStrictEqual(nodes.board, { id: "board", type: "board", name: "quali" });
    });
  tmp.done(db);
});

test("migration 70 gives every saved group the standard channels for its most seats, and a bracket's races the bracket's", () => {
  const tmp = tempDb();
  const seed = tmp.at(69);
  const graph = JSON.stringify({
    nodes: {
      quali: { id: "quali", type: "rankingGroup", lineups: [{ seats: 4 }, { seats: 6 }] },
      small: { id: "small", type: "rankingGroup", lineups: [{ seats: 3 }] },
      big: { id: "big", type: "rankingGroup", lineups: [{ seats: 8 }] },
      bracket: { id: "bracket", type: "nodeGroup", bracket: "fai16" },
      "bracket.R1": { id: "bracket.R1", type: "rankingGroup", parent: "bracket", lineups: [{ seats: 4 }] },
    },
    frames: [],
  });
  seed.prepare("INSERT INTO events (id, name) VALUES (915, 'Channels')").run();
  seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (915, 1, ?)").run(graph);
  seed.close();
  const db = tmp.at(70);

  const nodes = JSON.parse(db.prepare("SELECT graph FROM format_versions WHERE eventId = 915").get().graph).nodes;
  const four = [5658, 5732, 5843, 5917];
  assert.deepStrictEqual(nodes.quali.channelsMhz, [5658, 5695, 5760, 5800, 5880, 5917], "IMD6 for six");
  assert.deepStrictEqual(nodes.small.channelsMhz, four);
  assert.deepStrictEqual(nodes.big.channelsMhz, [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917]);
  assert.deepStrictEqual([nodes.bracket.channelsMhz, nodes["bracket.R1"].channelsMhz], [four, four]);
  tmp.done(db);
});

test("migration 71 gives each race a place to name its race log, empty for races already recorded", () => {
  const tmp = tempDb();
  const seed = tmp.at(70);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (916, 'Logs');
    INSERT INTO sessions (id, eventId, name, orderNumber) VALUES (916, 916, 'Quals', 1);
    INSERT INTO heats (id, eventId, sessionId, label, source) VALUES (916, 916, 916, 'Heat 1', 'feed');
  `);
  seed.close();
  const db = tmp.at(71);
  assert.deepStrictEqual(db.prepare("SELECT raceLog FROM heats WHERE id = 916").get(), { raceLog: null });
  tmp.done(db);
});

test("migration 72 gives each event a switch for checking the pads, off for every event already made", () => {
  const tmp = tempDb();
  const seed = tmp.at(71);
  seed.exec("INSERT INTO events (id, name) VALUES (917, 'Pads');");
  seed.close();
  const db = tmp.at(72);
  assert.deepStrictEqual(db.prepare("SELECT checkPads FROM events WHERE id = 917").get(), { checkPads: 0 });
  tmp.done(db);
});

test("migration 74 takes out the results site's reading and keeps what it imported, as typed in", () => {
  const tmp = tempDb();
  const seed = tmp.at(73);
  seed.exec(`
    INSERT INTO events (id, name, resultsUrl, checkResultsSite) VALUES (918, 'Site', 'https://example.com/results', 1);
    INSERT INTO scrape_targets (id, eventId, url, kind) VALUES (918, 918, 'https://example.com/race', 'race_result');
    INSERT INTO result_snapshots (id, targetId, contentHash) VALUES (918, 918, 'abc');
    INSERT INTO result_versions (id, eventId, slotKey, source, targetId, snapshotId) VALUES (918, 918, 'q:1:0', 'scrape', 918, 918);
    INSERT INTO result_versions (id, eventId, slotKey, source) VALUES (919, 918, 'q:1:0', 'feed');
  `);
  seed.close();
  const db = tmp.at(74);
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  assert.deepStrictEqual(db.prepare("SELECT id, source FROM result_versions ORDER BY id").all(), [
    { id: 918, source: "manual" },
    { id: 919, source: "feed" },
  ]);
  assert.ok(!columns("result_versions").includes("targetId") && !columns("result_versions").includes("snapshotId"));
  assert.ok(!columns("events").includes("resultsUrl") && !columns("events").includes("checkResultsSite"));
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE name IN ('scrape_targets', 'result_snapshots')").all();
  assert.deepStrictEqual(tables, []);
  tmp.done(db);
});

test("migration 75 clears the version rows of deleted races and keeps the rest", () => {
  const tmp = tempDb();
  const seed = tmp.at(74);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (920, 'Versions');
    INSERT INTO sessions (id, eventId, name, orderNumber) VALUES (920, 920, 'Quals', 1);
    INSERT INTO heats (id, eventId, sessionId, label) VALUES (920, 920, 920, 'Heat 1');
    INSERT INTO heat_versions (heatId, version) VALUES (920, 3), (921, 5);
  `);
  seed.close();
  const db = tmp.at(75);
  assert.deepStrictEqual(db.prepare("SELECT heatId FROM heat_versions WHERE heatId IN (920, 921)").all(), [
    { heatId: 920 },
  ]);
  tmp.done(db);
});

test("migration 79 moves saved results onto races, making a typed-in race for a slot that had none", () => {
  const tmp = tempDb();
  const seed = tmp.at(78);
  const graph = { nodes: { q: { id: "q", type: "rankingGroup" } }, frames: [{ id: "f", sessionId: 930, nodes: ["q"] }] };
  seed.exec(`
    INSERT INTO events (id, name) VALUES (930, 'Races');
    INSERT INTO sessions (id, eventId, name, orderNumber) VALUES (930, 930, 'Quals', 1);
    INSERT INTO format_versions (eventId, version, graph) VALUES (930, 1, '${JSON.stringify(graph)}');
    INSERT INTO heats (id, eventId, sessionId, heatNumber, source, finishedAt) VALUES
      (931, 930, 930, 1, 'feed', '2026-11-09T12:00:00.000Z'), (933, 930, 930, 3, 'manual', NULL), (934, 930, 930, 4, 'manual', NULL);
    INSERT INTO pilots (id, name, code) VALUES (68, 'BigSplash', 'BSQ');
    INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (68, 931, 31.0, 1), (68, 934, 32.0, 1);
    INSERT INTO commentary_lines (id, eventId, heatId, atMs, kind, text, valuesJson) VALUES (930, 930, 933, 0, 'heat', 'Heat 3 is on', '{}');
    INSERT INTO slots (eventId, slotKey, heatId, seq) VALUES (930, 'q:1:0', 931, 1);
    INSERT INTO result_versions (id, eventId, slotKey, source, savedAt) VALUES
      (1, 930, 'q:1:0', 'manual', '2026-11-09T12:10:00.000Z'), (2, 930, 'q:1:0', 'feed', '2026-11-09T12:20:00.000Z'),
      (3, 930, 'q:1:1', 'manual', '2026-11-09T13:00:00.000Z'), (4, 930, 'q:1:1', 'manual', '2026-11-09T13:30:00.000Z'),
      (5, 930, 'gone:1:0', 'manual', '2026-11-09T14:00:00.000Z');
    INSERT INTO official_results (id, versionId, pilotId, scoredLaps) VALUES (1, 1, 68, 1), (3, 3, 68, 1), (4, 4, 68, 2), (5, 5, 68, 1);
    INSERT INTO official_laps (resultId, lapNumber, lapTime) VALUES (1, 1, 29.9), (3, 1, 28.0), (4, 1, 28.0), (4, 2, 27.5), (5, 1, 26.0);
  `);
  seed.close();
  const db = tmp.at(79);

  const typedIn = db.prepare("SELECT id, sessionId, heatNumber, roundNumber, heatInRound, finishedAt FROM heats WHERE source = 'manual' AND id > 934 ORDER BY id").all();
  assert.deepStrictEqual(
    typedIn.map(({ id, ...race }) => race),
    [
      { sessionId: 930, heatNumber: 5, roundNumber: null, heatInRound: null, finishedAt: "2026-11-09T13:30:00.000Z" },
      { sessionId: null, heatNumber: 1, roundNumber: null, heatInRound: null, finishedAt: "2026-11-09T14:00:00.000Z" },
    ],
    "a typed-in race for the slot in its frame's session, and one for the group gone from the format"
  );
  const [slotRace, goneRace] = typedIn.map((race) => race.id);
  assert.deepStrictEqual(db.prepare("SELECT heatId, slotKey, seq, countsByHand FROM slot_races WHERE eventId = 930 ORDER BY slotKey").all(), [
    { heatId: 931, slotKey: "q:1:0", seq: 1, countsByHand: 0 },
    { heatId: slotRace, slotKey: "q:1:1", seq: null, countsByHand: 0 },
  ]);
  assert.deepStrictEqual(db.prepare("SELECT id, heatId FROM result_versions ORDER BY id").all(), [
    { id: 1, heatId: 931 },
    { id: 2, heatId: 931 },
    { id: 3, heatId: slotRace },
    { id: 4, heatId: slotRace },
    { id: 5, heatId: goneRace },
  ]);
  assert.deepStrictEqual(db.prepare("SELECT id, finishedAt IS NOT NULL AS finished FROM heats WHERE id IN (933, 934)").all(), [{ id: 934, finished: 1 }], "the empty typed-in race goes, the one with laps stays, finished");
  assert.strictEqual(db.prepare("SELECT heatId FROM commentary_lines WHERE id = 930").get().heatId, null);
  assert.deepStrictEqual(
    db.prepare("SELECT slotKey, heatId, lapTime FROM v_slot_laps WHERE eventId = 930 ORDER BY slotKey, lapNumber").all(),
    [
      { slotKey: "q:1:0", heatId: 931, lapTime: 31.0 },
      { slotKey: "q:1:1", heatId: slotRace, lapTime: 28.0 },
      { slotKey: "q:1:1", heatId: slotRace, lapTime: 27.5 },
    ],
    "the timed race back on its feed counts its own laps; the typed-in race its newest version"
  );
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE name IN ('slots', 'slot_versions')").all();
  assert.deepStrictEqual(tables, []);
  assert.deepStrictEqual(db.pragma("foreign_key_check"), []);
  tmp.done(db);
});

// Migration 81: `heats.label` holds only the label the timing system sent.
test("migration 81 leaves each race only the label its timing sent", () => {
  const tmp = tempDb();
  const seed = tmp.at(80);
  seed.exec(`
    INSERT INTO events (id, name) VALUES (940, 'Labels');
    INSERT INTO sessions (id, eventId, name, orderNumber) VALUES (940, 940, 'Quals', 1);
  `);
  const heat = seed.prepare("INSERT INTO heats (id, eventId, sessionId, heatNumber, runNumber, source, label, raceLog) VALUES (?, 940, 940, ?, ?, ?, ?, ?)");
  heat.run(941, 1, 2, "feed", "Heat 3/6 (run 2)", null);
  heat.run(942, 2, 1, "feed", "Final (run 2)", null);
  heat.run(943, 3, 3, "feed", "A1 Mains (run 2)", null);
  heat.run(944, 4, 2, "feed", "Heat 3 (run 2)", "race.ndjson");
  heat.run(945, 5, 1, "manual", "", null);
  heat.run(946, 6, 1, "feed", "Pro", null);
  seed.close();
  const db = tmp.open();

  assert.deepStrictEqual(db.prepare("SELECT label FROM heats WHERE eventId = 940 ORDER BY id").all().map((row) => row.label), [
    "Heat 3/6",
    "Final (run 2)",
    "A1 Mains (run 2)",
    null,
    null,
    "Pro",
  ], "a re-run's own suffix goes, not words a label was sent with; race control's labels and empty ones go; a stand-in stays");

  tmp.done(db);
});

test("migration 83 moves the channels, minimum lap and countdown every new group was given onto the event, and keeps any other as the group's own", () => {
  const tmp = tempDb();
  const seed = tmp.at(82);
  const four = [5658, 5732, 5843, 5917];
  const imd6 = [5658, 5695, 5760, 5800, 5880, 5917];
  const asMade = { minLapSeconds: 3, countdown: "random" };
  const nodes = {
    quali: { type: "rankingGroup", lineups: [{ seats: 4 }, { seats: 6 }], channelsMhz: imd6, ...asMade },
    // Four pilots on the channels for six: someone's choice, or the group was once bigger.
    small: { type: "rankingGroup", lineups: [{ seats: 4 }], channelsMhz: imd6, minLapSeconds: 5, countdown: "beeps" },
    bracket: { type: "nodeGroup", channelsMhz: four, ...asMade },
    "bracket.R1": { type: "rankingGroup", parent: "bracket", lineups: [{ seats: 4 }], channelsMhz: four, ...asMade },
    board: { type: "board" },
  };
  Object.entries(nodes).forEach(([id, n]) => Object.assign(n, { id }));
  seed.prepare("INSERT INTO events (id, name) VALUES (917, 'Once')").run();
  seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (917, 1, ?)").run(JSON.stringify({ nodes, frames: [] }));
  seed.close();
  const db = tmp.at(83);

  assert.deepStrictEqual(db.prepare("SELECT channelsMhz, minLapSeconds, countdown FROM events WHERE id = 917").get(), { channelsMhz: null, ...asMade });
  const saved = JSON.parse(db.prepare("SELECT graph FROM format_versions WHERE eventId = 917").get().graph).nodes;
  const fromEvent = { channelsMhz: null, minLapSeconds: null, countdown: null };
  assert.deepStrictEqual(saved, {
    ...nodes,
    quali: { ...nodes.quali, ...fromEvent },
    bracket: { ...nodes.bracket, ...fromEvent },
    "bracket.R1": { ...nodes["bracket.R1"], ...fromEvent },
  });
  tmp.done(db);
});

test("migration 84 keeps the channels of the line-ups already locked, the nth for seat n", () => {
  const tmp = tempDb();
  const seed = tmp.at(83);
  const group = (id, seats, own = {}) => ({ id, type: "rankingGroup", lineups: [{ seats }], channelsMhz: null, ...own });
  const nodes = {
    standard: group("standard", 4),
    own: group("own", 4, { channelsMhz: [5880, 5695] }),
    bracket: { id: "bracket", type: "nodeGroup", channelsMhz: null },
    "bracket.R1": group("bracket.R1", 4, { parent: "bracket" }),
    "bracket.F": group("bracket.F", 6, { parent: "bracket" }),
  };
  const event = seed.prepare("INSERT INTO events (id, name, channelsMhz) VALUES (?, ?, ?)");
  event.run(950, "Standard", null);
  event.run(951, "Its own", "[5800,5732,5658]");
  const format = seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (?, 1, ?)");
  [950, 951].forEach((id) => format.run(id, JSON.stringify({ nodes, frames: [] })));
  const lock = seed.prepare("INSERT INTO lineup_locks (eventId, nodeId, lineupIndex, pilotIds, reason) VALUES (?, ?, 0, ?, 'raced')");
  lock.run(950, "standard", "[2,1]");
  lock.run(950, "own", "[3,1,2]");
  lock.run(950, "bracket.R1", "[4,5]");
  lock.run(951, "standard", "[7,6]");
  lock.run(951, "gone", "[1]");
  seed.close();
  const db = tmp.open();

  assert.deepStrictEqual(
    db.prepare("SELECT eventId, nodeId, pilotId, frequencyMhz FROM lineup_channels ORDER BY eventId, nodeId, frequencyMhz").all().map(Object.values),
    [
      [950, "bracket.R1", 4, 5658],
      [950, "bracket.R1", 5, 5695],
      [950, "own", 1, 5695],
      [950, "own", 3, 5880],
      [950, "standard", 2, 5658],
      [950, "standard", 1, 5732],
      [951, "standard", 6, 5732],
      [951, "standard", 7, 5800],
    ],
    "a bracket's channels are for its biggest race, and one there was no channel for has none"
  );
  tmp.done(db);
});

// Migration 87: a track's sector timers are its timing points, each with an id, in course order.
test("migration 87 puts a track's sector timers in the order the lap meets them, as timing points", () => {
  const tmp = tempDb();
  const seed = tmp.at(86);
  seed.prepare("INSERT INTO events (id, name) VALUES (931, 'Traced'), (932, 'Layout only')").run();
  const insert = seed.prepare("INSERT INTO event_tracks (eventId, pointsJson, sectorTimersJson, aspect) VALUES (?, ?, ?, 2)");
  insert.run(931, "[[0.1,0.9],[0.1,0.1],[0.9,0.1],[0.9,0.9]]", "[[0.9,0.5],[0.12,0.5],[0.5,0.9]]");
  insert.run(932, "[]", "[]");
  seed.close();
  const db = tmp.at(EVENT_TRACKS_UNTIL);

  const saved = (id) => JSON.parse(db.prepare("SELECT loneTimingPointsJson FROM event_tracks WHERE eventId = ?").get(id).loneTimingPointsJson);
  assert.deepStrictEqual(saved(931), [{ id: "1", at: [0.12, 0.5] }, { id: "2", at: [0.9, 0.5] }, { id: "3", at: [0.5, 0.9] }]);
  assert.deepStrictEqual(saved(932), []);

  tmp.done(db);
});

// Migration 89: a track is a course of obstacles and bends, and its line is worked out from that.
test("migration 89 keeps each traced point on the line, and its timing points", () => {
  const tmp = tempDb();
  const seed = tmp.at(88);
  const points = [[0.1, 0.9], [0.1, 0.1], [0.9, 0.1], [0.9, 0.9]];
  seed.prepare("INSERT INTO events (id, name) VALUES (941, 'Traced')").run();
  seed.prepare("INSERT INTO event_tracks (eventId, pointsJson, timingPointsJson, aspect) VALUES (941, ?, ?, 2)").run(JSON.stringify(points), JSON.stringify([{ id: "a-2nd", at: [0.5, 0.1] }]));
  seed.close();
  const db = tmp.at(EVENT_TRACKS_UNTIL);

  const { courseJson, obstaclesJson, loneTimingPointsJson } = db.prepare("SELECT * FROM event_tracks WHERE eventId = 941").get();
  const line = courseLine({ course: JSON.parse(courseJson), obstacles: JSON.parse(obstaclesJson), loneTimingPoints: JSON.parse(loneTimingPointsJson) }, 2);
  assert.deepStrictEqual(line.marks.map((mark) => line.places[mark].at), points);
  assert.deepStrictEqual(line.timingPoints.map(({ id }) => id), ["a-2nd"]);

  tmp.done(db);
});

// Migration 91: a track has a real size, and each obstacle a height off the ground.
test("migration 91 stands every obstacle on the ground, and leaves the size to be asked", () => {
  const tmp = tempDb();
  const seed = tmp.at(90);
  const gate = { id: "g", kind: "gate", name: "", at: [0.5, 0.1], orientation: 0, high: 2 };
  seed.prepare("INSERT INTO events (id, name) VALUES (951, 'Drawn')").run();
  seed.prepare("INSERT INTO event_tracks (eventId, courseJson, obstaclesJson, loneTimingPointsJson, aspect) VALUES (951, '[]', ?, '[]', 2)").run(JSON.stringify([gate]));
  seed.prepare("INSERT INTO saved_tracks (name, courseJson, obstaclesJson, loneTimingPointsJson, aspect) VALUES ('Kept', '[]', ?, '[]', 2)").run(JSON.stringify([gate]));
  seed.close();
  const db = tmp.at(EVENT_TRACKS_UNTIL);

  for (const table of ["event_tracks", "saved_tracks"]) {
    const { obstaclesJson, sizeJson } = db.prepare(`SELECT obstaclesJson, sizeJson FROM ${table}`).get();
    assert.deepStrictEqual([JSON.parse(obstaclesJson), sizeJson], [[{ ...gate, raised: 0 }], null], table);
  }

  tmp.done(db);
});

// Migration 92: the lights, and what they do.
test("migration 92 leaves an event the look every event starts with, which is one of the saved ones", () => {
  const tmp = tempDb();
  const seed = tmp.at(91);
  seed.prepare("INSERT INTO events (id, name) VALUES (961, 'Unlit')").run();
  seed.close();
  const db = tmp.open();

  assert.strictEqual(db.prepare("SELECT lookJson FROM events WHERE id = 961").get().lookJson, null);
  const saved = db.prepare("SELECT name, momentsJson, leader FROM saved_looks ORDER BY id").all().map(({ name, momentsJson, leader }) => ({ name, moments: JSON.parse(momentsJson), leader }));
  assert.deepStrictEqual(saved[0], STARTER_LOOK);
  for (const look of saved) assert.deepStrictEqual(normalizeLook(look), look);

  tmp.done(db);
});

// Migration 93: a look says what the lights do once a pilot leads.
test("migration 93 has an event's own look follow the leader, and keeps the rest of it", () => {
  const tmp = tempDb();
  const seed = tmp.at(92);
  const { leader: _, ...own } = { ...STARTER_LOOK, name: "Ours" };
  seed.prepare("INSERT INTO events (id, name, lookJson) VALUES (971, 'Lit', ?)").run(JSON.stringify(own));
  seed.close();
  const db = tmp.open();
  const look = JSON.parse(db.prepare("SELECT lookJson FROM events WHERE id = 971").get().lookJson);
  assert.deepStrictEqual(normalizeLook(look), { ...own, leader: "round" });
  tmp.done(db);
});

// Migration 95: a control point is what a bend was, and what flying over the top of a gate did.
test("migration 95 has control points for bends and passes over the top, and each flag on the side it was", () => {
  const tmp = tempDb();
  const seed = tmp.at(94);
  const obstacle = (id, at, orientation, kind = "gate") => ({ id, kind, name: "", at, orientation, high: 1, raised: 0 });
  const obstacles = [obstacle("start", [0.5, 0.9], 180), obstacle("split", [0.1, 0.5], 270), obstacle("in", [0.4, 0.15], 90, "flag"), obstacle("out", [0.6, 0.15], 270, "flag")];
  const pass = (id, flown = "through", over = {}) => ({ obstacle: id, level: 1, flown, ...over });
  const course = [pass("start", "over"), pass("split", "over-back", { timingPoint: "a" }), { bend: [0.1, 0.15] }, pass("in"), pass("out"), { bend: [0.9, 0.15] }];
  seed.prepare("INSERT INTO events (id, name) VALUES (981, 'Bent')").run();
  const values = [JSON.stringify(course), JSON.stringify(obstacles)];
  seed.prepare("INSERT INTO event_tracks (eventId, courseJson, obstaclesJson, loneTimingPointsJson, aspect, sizeJson) VALUES (981, ?, ?, '[]', 1, '{\"width\":50,\"gate\":2}')").run(...values);
  seed.prepare("INSERT INTO saved_tracks (name, courseJson, obstaclesJson, loneTimingPointsJson, aspect) VALUES ('Bent', ?, ?, '[]', 1)").run(...values);
  seed.close();
  const db = tmp.at(EVENT_TRACKS_UNTIL);

  const [ours, saved] = ["event_tracks", "saved_tracks"].map((table) => JSON.parse(db.prepare(`SELECT courseJson FROM ${table}`).get().courseJson));
  const place = ({ obstacle: id, controlPoint }) => id ?? controlPoint;
  assert.deepStrictEqual(ours.map(place), ["start", [0.1, 0.5], [0.1, 0.55], "split", [0.1, 0.15], "in", "out", [0.9, 0.15], [0.5, 0.9], [0.45, 0.9]], "it still starts at the start gate");
  assert.deepStrictEqual([ours[0].flown, ours[3]], ["back", pass("split", "through", { timingPoint: "a" })]);
  assert.ok(ours[1].height > ours[2].height && ours[2].height > 1, "over it, and down again beyond it");
  assert.deepStrictEqual([ours[5].flown, ours[6].flown], ["anticlockwise", "clockwise"]);
  assert.deepStrictEqual(saved.map(place), ours.map(place));
  assert.strictEqual(saved.find(({ controlPoint }) => controlPoint).height, undefined, "no height on a track with no size");
  assert.ok(courseLine({ course: ours, obstacles, loneTimingPoints: [] }, 1).outline);

  tmp.done(db);
});

// Migration 98: the levels events kept go to profiles.
test("migration 98 makes the active event's levels Default, and keeps any that differ in a profile named after their event", () => {
  const tmp = tempDb();
  const seed = tmp.at(97);
  const setup = (threshold, { gain = null, background = null } = {}) => ({ timerSlots: [{ inUse: false, threshold, background, measuredAtMs: background && 1000 }], receivers: [{ gain }], exitBelowPercent: 20 });
  const levels = (threshold, gain = null) => ({ timerSlots: [{ threshold }], receivers: [{ gain }], exitBelowPercent: 20 });
  const here = (background = null, gain) => ({ timerSlots: [{ inUse: false, background, measuredAtMs: background && 1000 }], ...(background && { measuredGain: gain }) });
  const add = seed.prepare("INSERT INTO events (id, name, isActive, timing) VALUES (?, ?, ?, ?)");
  const timed = (setups) => JSON.stringify({ source: "race-control", raceControlTimers: [{ id: 1 }], raceControlTimerSetups: setups });
  seed.prepare("UPDATE events SET isActive = 0").run();
  add.run(970, "Same levels", 0, timed({ "timer 1": setup(100, { gain: 30 }) }));
  add.run(971, "Outdoors", 0, timed({ "timer 1": setup(60) }));
  add.run(972, "Outdoors", 0, timed({ "timer 1": setup(70), "timer 3": setup(1) }));
  add.run(973, "Outdoors again", 0, timed({ "timer 1": setup(60) }));
  add.run(974, "default", 0, timed({ "timer 1": setup(40) }));
  add.run(975, "Another timer", 0, timed({ "timer 2": setup(90) }));
  add.run(976, "Now", 1, timed({ "timer 1": setup(100, { gain: 30, background: 34 }) }));
  add.run(977, "Another system", 0, JSON.stringify({ source: "race-frame-url" }));
  add.run(978, "Nothing chosen", 0, null);
  seed.close();
  const db = tmp.open();

  const profiles = db.prepare("SELECT * FROM timer_profiles ORDER BY id").all();
  assert.deepStrictEqual(Object.fromEntries(profiles.map(({ name, levels: kept }) => [name, JSON.parse(kept)])), {
    Default: { "timer 1": levels(100, 30), "timer 2": levels(90) },
    "default 2": { "timer 1": levels(40) },
    "Outdoors again": { "timer 1": levels(60) },
    Outdoors: { "timer 1": levels(70), "timer 3": levels(1) },
  });
  const timingOf = (id) => JSON.parse(db.prepare("SELECT timing FROM events WHERE id = ?").get(id).timing);
  const profileOf = (id) => profiles.find((profile) => profile.id === timingOf(id).raceControlProfile).name;
  assert.deepStrictEqual([976, 975, 970, 977].map(profileOf), ["Default", "Default", "Default", "Default"], "levels the same as Default's, or for a timer it had none for");
  assert.deepStrictEqual([974, 973, 972, 971].map(profileOf), ["default 2", "Outdoors again", "Outdoors", "Outdoors again"], "events with the same levels share a profile");
  assert.deepStrictEqual(timingOf(976).raceControlTimerSetups, { "timer 1": here(34, 30) }, "the event keeps its backgrounds, and the gain they were measured at");
  assert.deepStrictEqual(timingOf(971).raceControlTimerSetups, { "timer 1": here() });
  assert.strictEqual(db.prepare("SELECT timing FROM events WHERE id = 978").get().timing, null);

  tmp.done(db);
});

// Migration 97: a timer is one of yours, named by id, where each event gave its type and address.
test("migration 97 makes one timer of the same address at two events, and keeps each event's own setup of it", () => {
  const tmp = tempDb();
  const seed = tmp.at(96);
  const add = seed.prepare("INSERT INTO events (id, name, timing) VALUES (?, ?, ?)");
  const first = {
    source: "race-control",
    mockRaceLaps: 7,
    raceControlTimers: [{ type: "laprf", address: "192.168.1.10" }, { type: "fpvgate", address: "192.168.7.1", timingPoint: "b" }],
    raceControlTimerSetups: { "laprf 192.168.1.10": { at: "first" }, "laprf 10.0.0.9": { at: "once used" }, "fpvgate 192.168.7.1": { at: "split" } },
    raceControlStoppedTimers: ["fpvgate 192.168.7.1"],
  };
  const second = {
    source: "race-control",
    raceControlTimers: [{ type: "laprf", address: "192.168.1.11" }, { type: "laprf", address: "192.168.1.10" }],
    raceControlTimerSetups: { "laprf 192.168.1.10": { at: "second" } },
    raceControlStoppedTimers: [],
  };
  const madeUp = { source: "race-control", raceControlTimers: [{ type: "virtual" }, { type: "virtual", number: 2, timingPoint: "a" }], raceControlTimerSetups: { "virtual 2": { at: "made up" } }, raceControlStoppedTimers: ["virtual 2"] };
  add.run(981, "First", JSON.stringify(first));
  add.run(982, "Second", JSON.stringify(second));
  add.run(983, "Demo", JSON.stringify(madeUp));
  add.run(984, "Another system", JSON.stringify({ source: "race-frame-url", raceFrameUrl: "http://10.0.0.1" }));
  add.run(985, "Nothing chosen", null);
  seed.close();
  const db = tmp.at(97);

  const timers = db.prepare("SELECT * FROM timers ORDER BY id").all();
  assert.deepStrictEqual(
    timers.map(({ name, type, address }) => [name, type, address]),
    [
      ["LapRF 1", "laprf", "192.168.1.10"],
      ["FPVGate 1", "fpvgate", "192.168.7.1"],
      ["LapRF 2", "laprf", "192.168.1.11"],
      ["LapRF 3", "laprf", "10.0.0.9"],
    ],
    "those on a course first, then one an event only kept a setup for"
  );
  assert.ok(timers.every(({ reportedId, nameTyped }) => reportedId === null && nameTyped === 0), "each still to take its own ID as its name");

  const timingOf = (id) => JSON.parse(db.prepare("SELECT timing FROM events WHERE id = ?").get(id).timing);
  const [laprf, fpvgate, other, onceUsed] = timers.map(({ id }) => id);
  assert.deepStrictEqual(timingOf(981), {
    ...first,
    raceControlTimers: [{ id: laprf }, { id: fpvgate, timingPoint: "b" }],
    raceControlTimerSetups: { [`timer ${laprf}`]: { at: "first" }, [`timer ${onceUsed}`]: { at: "once used" }, [`timer ${fpvgate}`]: { at: "split" } },
    raceControlStoppedTimers: [`timer ${fpvgate}`],
  });
  assert.deepStrictEqual([timingOf(982).raceControlTimers, timingOf(982).raceControlTimerSetups], [[{ id: other }, { id: laprf }], { [`timer ${laprf}`]: { at: "second" } }]);
  assert.deepStrictEqual(timingOf(983), madeUp, "the virtual LapRF is no timer of yours");
  assert.strictEqual(timingOf(984).raceFrameUrl, "http://10.0.0.1");
  assert.strictEqual(db.prepare("SELECT timing FROM events WHERE id = 985").get().timing, null);

  tmp.done(db);
});

// Migration 100: who is entered, with their disciplines and class, leaves the format for the event.
test("migration 100 moves the entrants to the event, each Entrants node a discipline of its own", () => {
  const tmp = tempDb();
  const seed = tmp.at(99);
  [1, 2, 3, 4].forEach((id) => seed.prepare("INSERT INTO pilots (id, name) VALUES (?, ?)").run(id, `Pilot ${id}`));
  [991, 992, 993].forEach((id) => seed.prepare("INSERT INTO events (id, name) VALUES (?, ?)").run(id, `Event ${id}`));
  const entrants = (id, title, pilots, classes) => ({ id, type: "entrants", title, pilots, ...(classes ? { classes } : {}), ins: {} });
  const draw = (id, ...from) => ({ id, type: "draw", ins: { in: from.map((node) => ({ node, out: "out" })) } });
  const graphOf = (...nodes) => JSON.stringify({ nodes: Object.fromEntries(nodes.map((n) => [n.id, n])), frames: [] });
  const saveVersion = (eventId, version, ...nodes) => seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (?, ?, ?)").run(eventId, version, graphOf(...nodes));
  // One Entrants node, naming a pilot since deleted, and a class nobody is in yet.
  const filter = { id: "f", type: "classFilter", classes: ["Pro", "Sport"], ins: {} };
  saveVersion(991, 1, entrants("before", "Entrants", [4]), draw("d", "before"));
  saveVersion(991, 2, entrants("e", "Entrants", [3, 999, 1], { 3: "Pro" }), draw("d", "e"), filter);
  // Two, with a pilot in both, whose class differs, and an earlier version with a third.
  const whoops = entrants("w", "Tinywhoop", [1, 2], { 1: "Pro", 2: "Sport" });
  const five = entrants("v", "5-inch", [4, 1], { 1: "Sport" });
  saveVersion(992, 1, whoops, five, entrants("gone", "Wings", [3]), draw("d", "w"), draw("dv", "v"), draw("dg", "gone"));
  saveVersion(992, 2, whoops, five, draw("d", "w"), draw("dv", "v"));
  const saveByName = (name, ...nodes) => seed.prepare("INSERT INTO format_templates (name, graph) VALUES (?, ?)").run(name, graphOf(...nodes));
  saveByName("One", entrants("e", "Entrants", []), draw("d", "e"));
  saveByName("Two", entrants("w", "Heats", []), entrants("v", "Heats", []), draw("d", "w"), draw("dv", "v"));
  seed.close();

  const db = tmp.at(100);
  const rows = (sql, ...values) => db.prepare(sql).raw().all(...values);
  const disciplinesOf = (id) =>
    rows("SELECT id, key, name FROM event_disciplines WHERE eventId = ? ORDER BY position", id).map(([disciplineId, key, name]) => [
      key,
      name,
      rows("SELECT pilotId FROM entrant_disciplines WHERE disciplineId = ? ORDER BY position", disciplineId).flat(),
    ]);
  const entrantsOf = (id) => rows("SELECT e.pilotId, c.name FROM event_entrants e LEFT JOIN event_classes c ON c.id = e.classId WHERE e.eventId = ? ORDER BY e.position", id);
  const classesOf = (id) => rows("SELECT name FROM event_classes WHERE eventId = ? ORDER BY position", id).flat();
  assert.deepStrictEqual(disciplinesOf(991), [["out", null, [3, 1]]]);
  assert.deepStrictEqual(entrantsOf(991), [[3, "Pro"], [1, null]]);
  assert.deepStrictEqual(classesOf(991), ["Pro", "Sport"]);
  assert.deepStrictEqual(disciplinesOf(992), [["out", "Tinywhoop", [1, 2]], ["d2", "5-inch", [4, 1]]]);
  assert.deepStrictEqual(entrantsOf(992), [[1, "Sport"], [2, "Sport"], [4, null]], "the later node's class, as the engine had it");
  assert.deepStrictEqual([disciplinesOf(993), entrantsOf(993), classesOf(993)], [[["out", null, []]], [], []], "an event with no format yet");

  const versionOf = (eventId, version) => JSON.parse(db.prepare("SELECT graph FROM format_versions WHERE eventId = ? AND version = ?").get(eventId, version).graph).nodes;
  const wired = (nodes, id) => nodes[id].ins.in ?? null;
  assert.deepStrictEqual(versionOf(991, 2).e, { id: "e", type: "entrants", title: "Entrants", ins: {} });
  assert.deepStrictEqual(wired(versionOf(991, 1), "d"), [{ node: "before", out: "out" }], "an earlier version's own node");
  const earlier = versionOf(992, 1);
  assert.deepStrictEqual(Object.keys(earlier), ["w", "d", "dv", "dg"]);
  assert.strictEqual(earlier.w.title, "Entrants");
  assert.deepStrictEqual(["d", "dv", "dg"].map((id) => wired(earlier, id)), [[{ node: "w", out: "out" }], [{ node: "w", out: "d2" }], null], "nothing says who Wings were");
  assert.deepStrictEqual(wired(versionOf(992, 2), "dv"), [{ node: "w", out: "d2" }]);

  const savedAs = (name) => JSON.parse(db.prepare("SELECT graph FROM format_templates WHERE name = ?").get(name).graph);
  assert.strictEqual("disciplines" in savedAs("One"), false);
  assert.deepStrictEqual(savedAs("Two").disciplines, [{ key: "out", name: "Heats" }, { key: "d2", name: "Heats 2" }]);
  assert.deepStrictEqual(wired(savedAs("Two").nodes, "dv"), [{ node: "w", out: "d2" }]);
  tmp.done(db);
});

test("migration 101 makes a format's one event result the first of its list", () => {
  const tmp = tempDb();
  const seed = tmp.at(100);
  seed.prepare("INSERT INTO events (id, name) VALUES (995, 'Results')").run();
  const saveVersion = (version, graph) => seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (995, ?, ?)").run(version, JSON.stringify(graph));
  saveVersion(1, { nodes: {}, frames: [], sink: null });
  saveVersion(2, { nodes: { places: { id: "places", type: "standings" } }, frames: [], sink: "places" });
  seed.prepare("INSERT INTO format_templates (name, graph) VALUES ('Saved', ?)").run(JSON.stringify({ nodes: {}, frames: [], sink: "places" }));
  seed.close();
  const db = tmp.at(101);
  const graphs = db.prepare("SELECT graph FROM format_versions WHERE eventId = 995 ORDER BY version").all().map((row) => JSON.parse(row.graph));
  assert.deepStrictEqual(graphs, [{ nodes: {}, frames: [], results: [] }, { nodes: { places: { id: "places", type: "standings" } }, frames: [], results: ["places"] }]);
  assert.deepStrictEqual(JSON.parse(db.prepare("SELECT graph FROM format_templates WHERE name = 'Saved'").get().graph).results, ["places"]);
  tmp.done(db);
});

test("migration 102 names a saved format's classes, those its Class filters tick", () => {
  const tmp = tempDb();
  const seed = tmp.at(101);
  const save = (name, nodes) => seed.prepare("INSERT INTO format_templates (name, graph) VALUES (?, ?)").run(name, JSON.stringify({ nodes, frames: [], results: [] }));
  const filter = (id, classes) => ({ id, type: "classFilter", ins: {}, classes });
  save("Split", { a: filter("a", ["Pro"]), b: filter("b", ["Sport", "Pro"]) });
  save("Together", { e: { id: "e", type: "entrants", ins: {} } });
  seed.close();
  const db = tmp.at(102);
  const classesOf = (name) => JSON.parse(db.prepare("SELECT graph FROM format_templates WHERE name = ?").get(name).graph).classes;
  assert.deepStrictEqual([classesOf("Split"), classesOf("Together")], [["Pro", "Sport"], undefined]);
  tmp.done(db);
});

test("migration 103 moves the changes made by hand to the event, those of its current version", () => {
  const tmp = tempDb();
  const seed = tmp.at(102);
  seed.prepare("INSERT INTO events (id, name) VALUES (996, 'By hand')").run();
  [1, 2, 3, 4, 5].forEach((id) => seed.prepare("INSERT INTO pilots (id, name) VALUES (?, ?)").run(9960 + id, `By hand ${id}`));
  const lineups = [{ key: "H1", label: "Heat 1", seats: 6 }, { key: "H2", label: "Heat 2", seats: 6, filledByHand: true }];
  const draw = (changes) => ({ id: "draw", type: "draw", ins: {}, lineups, ...changes });
  const drawn = draw({ seeding: "hand", hand: { H1: [9961, 9962], H2: [9963] }, pins: { 9962: "H2" }, withdrawn: [9964, 9999], sinceDealt: { 9965: { seat: null, placedAt: null }, 9962: { seat: "H1", placedAt: "2026-12-31T10:00:00.000Z" } } });
  const save = (version, node) => seed.prepare("INSERT INTO format_versions (eventId, version, graph) VALUES (996, ?, ?)").run(version, JSON.stringify({ nodes: { draw: node }, frames: [], results: [] }));
  save(1, draw({ seeding: "random", hand: {}, pins: { 9961: "H2" }, withdrawn: [] }));
  save(2, drawn);
  seed.close();
  const db = tmp.at(103);
  assert.deepStrictEqual(db.prepare("SELECT pilotId, lineupKey, withdrawn, seatDealt, placedAt FROM hand_changes WHERE eventId = 996 ORDER BY pilotId").raw().all(), [
    [9961, "H1", 0, null, null],
    [9962, "H2", 0, '"H1"', "2026-12-31T10:00:00.000Z"],
    [9963, "H2", 0, null, null],
    [9964, null, 1, null, null],
    [9965, null, 0, "null", null],
  ]);
  assert.deepStrictEqual(db.prepare("SELECT nodeId, lineupKey FROM undealt_lineups WHERE eventId = 996").raw().all(), [["draw", "H2"]]);
  const [first] = db.prepare("SELECT graph FROM format_versions WHERE eventId = 996 ORDER BY version").all().map((row) => JSON.parse(row.graph).nodes.draw);
  assert.deepStrictEqual(first, { id: "draw", type: "draw", ins: {}, seeding: "random", lineups: lineups.map(({ key, label, seats }) => ({ key, label, seats })) });
  tmp.done(db);
});

test("migration 104 makes a saved format the first version of itself, going with it when it is deleted", () => {
  const tmp = tempDb();
  const seed = tmp.at(103);
  const graph = JSON.stringify({ nodes: { places: { id: "places", type: "standings" } }, frames: [], results: ["places"] });
  const { lastInsertRowid: id } = seed.prepare("INSERT INTO format_templates (name, graph, createdAt) VALUES ('Club night', ?, '2026-12-01T10:00:00.000Z')").run(graph);
  seed.close();
  const db = tmp.at(104);
  const versions = () => db.prepare("SELECT templateId, version, graph, note, createdAt FROM format_template_versions").raw().all();
  assert.deepStrictEqual(versions(), [[id, 1, graph, null, "2026-12-01T10:00:00.000Z"]]);
  assert.deepStrictEqual(db.prepare("SELECT name, description FROM format_templates").raw().all(), [["Club night", null]]);
  db.prepare("DELETE FROM format_templates").run();
  assert.deepStrictEqual(versions(), []);
  tmp.done(db);
});

test("migration 107 calls templates saved formats, in their tables and in the notes of what was built from them", () => {
  const tmp = tempDb();
  const seed = tmp.at(106);
  seed.prepare("INSERT INTO events (id, name) VALUES (997, 'Renamed')").run();
  const notes = ["Built from the template Club night", "Tinywhoop: built from the template Club night", "Built from Practice", "Renamed Heats to The template"];
  notes.forEach((note, i) => seed.prepare("INSERT INTO format_versions (eventId, version, graph, note) VALUES (997, ?, '{}', ?)").run(i + 1, note));
  const { lastInsertRowid: id } = seed.prepare("INSERT INTO format_templates (name, description) VALUES ('Club night', 'Ours')").run();
  seed.prepare("INSERT INTO format_template_versions (templateId, version, graph) VALUES (?, 1, '{}')").run(id);
  seed.close();
  const db = tmp.at(107);
  assert.deepStrictEqual(db.prepare("SELECT note FROM format_versions WHERE eventId = 997 ORDER BY version").raw().all().flat(), [
    "Built from the saved format Club night",
    "Tinywhoop: built from the saved format Club night",
    "Built from Practice",
    "Renamed Heats to The template",
  ]);
  const versions = () => db.prepare("SELECT savedFormatId, version FROM saved_format_versions").raw().all();
  assert.deepStrictEqual(versions(), [[id, 1]]);
  db.prepare("DELETE FROM saved_formats").run();
  assert.deepStrictEqual(versions(), [], "its versions still go with it");
  tmp.done(db);
});

test("migration 108 reads what an event's format was built from in its versions' notes", () => {
  const tmp = tempDb();
  const seed = tmp.at(107);
  const { lastInsertRowid: club } = seed.prepare("INSERT INTO saved_formats (name) VALUES ('Club night')").run();
  const addEvent = (id, name) => seed.prepare("INSERT INTO events (id, name) VALUES (?, ?)").run(id, name);
  const addVersion = (eventId, version, note) => Number(seed.prepare("INSERT INTO format_versions (eventId, version, graph, note) VALUES (?, ?, '{}', ?)").run(eventId, version, note).lastInsertRowid);
  addEvent(1, "May");
  addVersion(1, 1, "Built from the saved format Club night. Heat 3 added to Qualifying, for the pilots entered");
  const changed = addVersion(1, 2, "Added Board");
  addEvent(2, "May (copy)");
  addVersion(2, 1, "Copied from May");
  addVersion(1, 3, "Went back to version 1");
  addEvent(3, "Practice");
  addVersion(3, 1, "Built from Practice");
  const mixed = addVersion(3, 2, "Tinywhoop: built from Practice");
  addEvent(4, "Renamed since");
  const unknown = addVersion(4, 1, "Built from the saved format Long gone");
  const copyOfUnknown = (addEvent(5, "Somewhere"), addVersion(5, 1, "Copied from Nowhere"));
  seed.close();
  const db = tmp.at(108);
  const origins = db.prepare("SELECT eventId, version, savedFormatId, preset, changedIn FROM format_versions ORDER BY eventId, version").raw().all();
  assert.deepStrictEqual(origins, [
    [1, 1, club, null, null],
    [1, 2, club, null, changed],
    [1, 3, club, null, null],
    [2, 1, club, null, changed],
    [3, 1, null, "practice", null],
    [3, 2, null, null, mixed],
    [4, 1, null, null, unknown],
    [5, 1, null, null, copyOfUnknown],
  ]);
  tmp.done(db);
});

test("migration 109 gives each event one of the tracks: the saved one like its own, another event's, or one named after it", () => {
  const tmp = tempDb();
  const seed = tmp.at(108);
  const fileOf = (folder, id) => path.join(path.dirname(tmp.file), folder, `${id}.png`);
  const keepImage = (folder, id, bytes) => {
    fs.mkdirSync(path.dirname(fileOf(folder, id)), { recursive: true });
    fs.writeFileSync(fileOf(folder, id), bytes);
  };
  const course = (x) => JSON.stringify([{ controlPoint: [x, 0.5] }]);
  const { lastInsertRowid: hall } = seed.prepare("INSERT INTO saved_tracks (name, courseJson, obstaclesJson, loneTimingPointsJson, aspect, layoutExt) VALUES ('Hall eight', ?, '[]', '[]', 1, 'png')").run(course(0.1));
  keepImage("saved-track-layouts", hall, "the hall");
  const addEvent = (id, name, { at = null, from = null, image = null } = {}) => {
    seed.prepare("INSERT INTO events (id, name) VALUES (?, ?)").run(id, name);
    if (at === null) return;
    seed.prepare("INSERT INTO event_tracks (eventId, courseJson, loneTimingPointsJson, aspect, layoutExt, savedTrackId) VALUES (?, ?, '[]', 1, ?, ?)").run(id, at ? course(at) : "[]", image && "png", from);
    if (image) keepImage("track-layouts", id, image);
  };
  addEvent(1, "As saved", { at: 0.1, from: hall, image: "the hall" });
  addEvent(2, "Changed there", { at: 0.2, from: hall, image: "the hall" });
  addEvent(3, "The same as that", { at: 0.2, image: "the hall" });
  addEvent(4, "hall eight", { at: 0.3 });
  addEvent(5, "Another picture", { at: 0.1, from: hall, image: "a tent" });
  addEvent(6, "Nothing drawn", { at: 0 });
  addEvent(7, "Never opened");
  addEvent(8, "Only a picture", { at: 0, image: "a field" });
  seed.close();

  const db = tmp.open();
  const used = db.prepare("SELECT e.id, t.id AS trackId, t.name, t.courseJson FROM events e LEFT JOIN tracks t ON t.id = e.trackId WHERE e.id < 9 ORDER BY e.id").all();
  assert.deepStrictEqual(
    used.map(({ name, courseJson }) => [name, courseJson]),
    [["Hall eight", course(0.1)], ["Changed there", course(0.2)], ["Changed there", course(0.2)], ["hall eight (2)", course(0.3)], ["Another picture", course(0.1)], [null, null], [null, null], ["Only a picture", "[]"]]
  );
  assert.strictEqual(used[2].trackId, used[1].trackId);
  const pictures = used.map(({ trackId }) => (trackId && fs.existsSync(fileOf("layout-images", trackId)) ? fs.readFileSync(fileOf("layout-images", trackId), "utf8") : null));
  assert.deepStrictEqual(pictures, ["the hall", "the hall", "the hall", null, "a tent", null, null, "a field"]);
  assert.ok(fs.existsSync(fileOf("track-layouts", 5)) && fs.existsSync(fileOf("saved-track-layouts", hall)), "the copy from before the upgrade still has its images");
  tmp.done(db);
});
