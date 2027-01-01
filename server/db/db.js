const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");
const { normalizeToken } = require("../services/raceStore/utils");
const { withControlPoints } = require("./controlPoints");
const { upgradeDatabase } = require("./upgrade");
const { CALLED, withYourTimers } = require("./yourTimers");
const { withProfile } = require("./timerProfiles");
const { enteredIn, withoutEntrants } = require("./entrants");
const { handChangesIn } = require("./handChanges");
const { originsOf } = require("./builtFrom");
const { tracksOfTheirOwn } = require("./ownTracks");
const { STARTER_LOOK } = require("../shared/looks.mjs");

let dbInstance = null;
const READ_ONLY_DB = process.env.READ_ONLY_DB === "1";

// For migrations that change the format graph's shape: calls `edit(graph)` on every version of an event's
// format and every saved format, and saves the result. Since migration 107 a saved format's graphs are in
// saved_format_versions, so a later one needs that table in place of format_templates, and the same
// change made to files in services/formatFile.js.
function editSavedGraphs(db, edit) {
  ["format_versions", "format_templates"].forEach((table) => {
    db.prepare(`SELECT id, graph FROM ${table}`)
      .all()
      .forEach((row) => {
        const graph = JSON.parse(row.graph);
        edit(graph);
        db.prepare(`UPDATE ${table} SET graph = ? WHERE id = ?`).run(JSON.stringify(graph), row.id);
      });
  });
}

// The same, calling `edit(node, graph)` on each of their nodes.
function editSavedNodes(db, edit) {
  editSavedGraphs(db, (graph) => Object.values(graph.nodes || {}).forEach((n) => edit(n, graph)));
}

// Migration 79: the race each slot's saved results move onto, by "eventId|slotKey". A slot with
// no race gets a typed-in one, filled with no `seq`; a key whose group the current format no
// longer has gets one in no slot.
function raceForEachSlotResult(db) {
  const graphs = new Map(
    db
      .prepare("SELECT eventId, graph FROM format_versions f WHERE version = (SELECT MAX(version) FROM format_versions WHERE eventId = f.eventId)")
      .all()
      .map((row) => [row.eventId, JSON.parse(row.graph)])
  );
  const sessionOfGroup = (eventId, groupId) => {
    const frame = (graphs.get(eventId)?.frames || []).find((f) => f.sessionId != null && (f.nodes || []).includes(groupId));
    const sessionId = frame ? Number(frame.sessionId) : null;
    return sessionId && db.prepare("SELECT 1 FROM sessions WHERE id = ? AND eventId = ?").get(sessionId, eventId) ? sessionId : null;
  };
  const addRace = db.prepare(
    `INSERT INTO heats (eventId, sessionId, heatNumber, sortOrder, finishedAt, source)
     VALUES (@eventId, @sessionId, @heatNumber, @heatNumber, @finishedAt, 'manual')`
  );
  const addFill = db.prepare("INSERT INTO slot_races (heatId, eventId, slotKey, seq, filledAt) VALUES (?, ?, ?, NULL, ?)");
  const raceOfSlot = new Map();
  db.prepare(
    `SELECT v.eventId, v.slotKey, sr.heatId, MIN(v.savedAt) AS firstAt, MAX(v.savedAt) AS lastAt
       FROM result_versions v LEFT JOIN slot_races sr ON sr.eventId = v.eventId AND sr.slotKey = v.slotKey
      GROUP BY v.eventId, v.slotKey ORDER BY MIN(v.id)`
  )
    .all()
    .forEach((slot) => {
      let heatId = slot.heatId;
      if (heatId == null) {
        const groupId = slot.slotKey.split(":")[0];
        const inFormat = Boolean(graphs.get(slot.eventId)?.nodes?.[groupId]);
        const sessionId = inFormat ? sessionOfGroup(slot.eventId, groupId) : null;
        const heatNumber = db.prepare("SELECT COALESCE(MAX(heatNumber), 0) + 1 AS n FROM heats WHERE sessionId IS ?").get(sessionId).n;
        heatId = Number(addRace.run({ eventId: slot.eventId, sessionId, heatNumber, finishedAt: slot.lastAt }).lastInsertRowid);
        if (inFormat) addFill.run(heatId, slot.eventId, slot.slotKey, slot.firstAt);
      }
      raceOfSlot.set(`${slot.eventId}|${slot.slotKey}`, heatId);
    });
  return raceOfSlot;
}

// Migration 79: `result_versions` rebuilt keyed by race, its ids kept, with triggers bumping the
// race's `heat_versions` as before migration 65.
function keyResultVersionsByRace(db, raceOfSlot) {
  db.exec(`
    CREATE TABLE result_versions_new (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      heatId       INTEGER NOT NULL,
      source       TEXT NOT NULL CHECK (source IN ('manual', 'feed')),
      restoredFrom INTEGER,
      savedAt      TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE
    );
  `);
  const moveVersion = db.prepare(
    "INSERT INTO result_versions_new (id, heatId, source, restoredFrom, savedAt) VALUES (@id, @heatId, @source, @restoredFrom, @savedAt)"
  );
  db.prepare("SELECT * FROM result_versions ORDER BY id")
    .all()
    .forEach((v) => moveVersion.run({ ...v, heatId: raceOfSlot.get(`${v.eventId}|${v.slotKey}`) }));

  const bump = (heatId) =>
    `INSERT INTO heat_versions (heatId, version) SELECT ${heatId}, 1 WHERE ${heatId} IS NOT NULL
       ON CONFLICT(heatId) DO UPDATE SET version = version + 1;`;
  db.exec(`
    DROP TABLE result_versions;
    ALTER TABLE result_versions_new RENAME TO result_versions;
    CREATE INDEX idx_result_versions_heat ON result_versions(heatId, id);
    CREATE TRIGGER result_versions_version_insert AFTER INSERT ON result_versions BEGIN ${bump("NEW.heatId")} END;
    CREATE TRIGGER result_versions_version_delete AFTER DELETE ON result_versions BEGIN ${bump("OLD.heatId")} END;
    -- A row relinked to a pilot after an alias was added changes what its race scores.
    CREATE TRIGGER official_results_version_update AFTER UPDATE ON official_results BEGIN
      INSERT INTO heat_versions (heatId, version) SELECT heatId, 1 FROM result_versions WHERE id = NEW.versionId
        ON CONFLICT(heatId) DO UPDATE SET version = version + 1;
    END;
  `);
}

// Migration 79: a typed-in race in no slot and holding nothing goes. Foreign keys are off while
// migrations run, so every table naming it is cleared by hand, as in migration 67. The rest are
// given a finish, as a typed-in race is a result, not a race still to fly.
function tidyTypedInRaces(db) {
  const empty = db
    .prepare(
      `SELECT id FROM heats h WHERE source = 'manual'
          AND NOT EXISTS (SELECT 1 FROM slot_races WHERE heatId = h.id)
          AND NOT EXISTS (SELECT 1 FROM result_versions WHERE heatId = h.id)
          AND NOT EXISTS (SELECT 1 FROM laps WHERE heatId = h.id)
          AND NOT EXISTS (SELECT 1 FROM results WHERE heatId = h.id)`
    )
    .all()
    .map((row) => row.id);
  if (empty.length) {
    const races = empty.join(", ");
    db.exec(`
      DELETE FROM speed_traps WHERE heatId IN (${races});
      DELETE FROM pit_stops WHERE heatId IN (${races});
      DELETE FROM feed_lap_changes WHERE heatId IN (${races});
      DELETE FROM penalties WHERE heatId IN (${races});
      DELETE FROM heat_versions WHERE heatId IN (${races});
      UPDATE judging_events SET heatId = NULL WHERE heatId IN (${races});
      UPDATE commentary_lines SET heatId = NULL WHERE heatId IN (${races});
      DELETE FROM heats WHERE id IN (${races});
    `);
  }
  db.exec(`
    UPDATE heats SET finishedAt = COALESCE(
        (SELECT MAX(savedAt) FROM result_versions WHERE heatId = heats.id), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
     WHERE source = 'manual' AND finishedAt IS NULL;
  `);
}

const MIGRATIONS = [
  {
    version: 1,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS pilots (
          id INTEGER PRIMARY KEY,
          name TEXT,
          code TEXT,
          teamColor TEXT
        );

        CREATE TABLE IF NOT EXISTS heats (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          round INTEGER,
          heatNumber INTEGER,
          label TEXT,
          raceName TEXT,
          startedAt TEXT,
          finishedAt TEXT,
          UNIQUE(round, heatNumber)
        );

        CREATE TABLE IF NOT EXISTS laps (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          pilotId INTEGER,
          heatId INTEGER,
          lapTime REAL,
          lapNumber INTEGER,
          timestamp INTEGER,
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          FOREIGN KEY(heatId) REFERENCES heats(id)
        );

        CREATE TABLE IF NOT EXISTS results (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          pilotId INTEGER,
          heatId INTEGER,
          totalTime REAL,
          bestLap REAL,
          UNIQUE(pilotId, heatId),
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          FOREIGN KEY(heatId) REFERENCES heats(id)
        );

        CREATE INDEX IF NOT EXISTS idx_results_pilot ON results(pilotId);
        CREATE INDEX IF NOT EXISTS idx_laps_pilot ON laps(pilotId);
        CREATE INDEX IF NOT EXISTS idx_laps_heat ON laps(heatId);
      `);
    },
  },
  {
    version: 2,
    up(db) {
      db.exec(`
        ALTER TABLE pilots ADD COLUMN nickname TEXT;
        ALTER TABLE pilots ADD COLUMN teamName TEXT;
      `);
    },
  },
  {
    version: 3,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS teams (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          color TEXT,
          logoExt TEXT
        );

        ALTER TABLE pilots ADD COLUMN teamId INTEGER REFERENCES teams(id);

        INSERT OR IGNORE INTO teams (name, color)
        SELECT DISTINCT teamName, teamColor FROM pilots
        WHERE teamName IS NOT NULL AND teamName != '';

        UPDATE pilots
        SET teamId = (SELECT id FROM teams t WHERE t.name = pilots.teamName)
        WHERE teamName IS NOT NULL AND teamName != '' AND teamId IS NULL;

        UPDATE pilots
        SET teamColor = (SELECT color FROM teams t WHERE t.id = pilots.teamId)
        WHERE teamId IS NOT NULL;
      `);
    },
  },
  {
    version: 4,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          isActive INTEGER DEFAULT 0,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_events_active ON events(isActive) WHERE isActive = 1;

        CREATE TABLE IF NOT EXISTS rounds (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId INTEGER NOT NULL,
          name TEXT,
          orderNumber INTEGER,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          UNIQUE(eventId, orderNumber)
        );

        ALTER TABLE heats ADD COLUMN eventId INTEGER;
        ALTER TABLE heats ADD COLUMN roundId INTEGER;

        CREATE INDEX IF NOT EXISTS idx_heats_event ON heats(eventId);
        CREATE INDEX IF NOT EXISTS idx_heats_round ON heats(roundId);
      `);

      // An old database's heats need an event to belong to. A new one has none, and gets no
      // event: a fresh install starts with none (docs/design/timing-page.md).
      const heats = db.prepare("SELECT id, round, heatNumber, raceName FROM heats").all();
      if (!heats.length) return;

      const activeEvent = db.prepare("SELECT id FROM events WHERE isActive = 1 LIMIT 1").get();
      let eventId = activeEvent?.id;

      if (!eventId) {
        const res = db.prepare("INSERT INTO events (name, isActive) VALUES (?, 1)").run("Default Event");
        eventId = res.lastInsertRowid;
      }

      const roundIdCache = new Map();

      heats.forEach((heat) => {
        const orderNumber = typeof heat.round === "number" ? heat.round : Number(heat.round) || 0;
        const roundKey = Number.isFinite(orderNumber) ? orderNumber : 0;

        if (!roundIdCache.has(roundKey)) {
          db.prepare(
            `
              INSERT OR IGNORE INTO rounds (eventId, orderNumber, name)
              VALUES (@eventId, @orderNumber, @name)
            `
          ).run({
            eventId,
            orderNumber: roundKey,
            name: heat.raceName ? `Round ${roundKey || 1}: ${heat.raceName}` : `Round ${roundKey || 1}`,
          });
          const roundRow = db
            .prepare("SELECT id FROM rounds WHERE eventId = @eventId AND orderNumber = @orderNumber")
            .get({ eventId, orderNumber: roundKey });
          roundIdCache.set(roundKey, roundRow?.id || null);
        }

        const roundId = roundIdCache.get(roundKey) || null;
        db.prepare("UPDATE heats SET eventId = @eventId, roundId = @roundId WHERE id = @id").run({
          eventId,
          roundId,
          id: heat.id,
        });
      });
    },
  },
  {
    version: 5,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS sessions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId INTEGER NOT NULL,
          name TEXT,
          orderNumber INTEGER,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          UNIQUE(eventId, orderNumber)
        );

        ALTER TABLE heats ADD COLUMN sessionId INTEGER;
      `);

      db.exec(`
        CREATE TABLE IF NOT EXISTS rounds_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId INTEGER NOT NULL,
          sessionId INTEGER NOT NULL,
          name TEXT,
          orderNumber INTEGER,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          FOREIGN KEY(sessionId) REFERENCES sessions(id) ON DELETE CASCADE,
          UNIQUE(sessionId, orderNumber)
        );
      `);

      const events = db.prepare("SELECT id, name FROM events").all();
      const rounds = db.prepare("SELECT id, eventId, name, orderNumber, createdAt FROM rounds").all();

      const sessionForEvent = new Map();
      const insertSession = db.prepare(`
        INSERT INTO sessions (eventId, name, orderNumber)
        VALUES (@eventId, @name, @orderNumber)
      `);
      const selectSession = db.prepare(`
        SELECT id FROM sessions WHERE eventId = @eventId AND orderNumber = @orderNumber
      `);

      events.forEach((evt) => {
        let sessionRow = selectSession.get({ eventId: evt.id, orderNumber: 1 });
        if (!sessionRow) {
          const res = insertSession.run({
            eventId: evt.id,
            name: "Session 1",
            orderNumber: 1,
          });
          sessionRow = { id: res.lastInsertRowid };
        }
        if (sessionRow?.id) {
          sessionForEvent.set(evt.id, sessionRow.id);
        }
      });

      const insertRound = db.prepare(`
        INSERT INTO rounds_new (id, eventId, sessionId, name, orderNumber, createdAt)
        VALUES (@id, @eventId, @sessionId, @name, @orderNumber, @createdAt)
      `);

      rounds.forEach((round) => {
        const sessionId = sessionForEvent.get(round.eventId);
        insertRound.run({
          id: round.id,
          eventId: round.eventId,
          sessionId,
          name: round.name,
          orderNumber: round.orderNumber,
          createdAt: round.createdAt,
        });
      });

      db.exec("DROP TABLE rounds");
      db.exec("ALTER TABLE rounds_new RENAME TO rounds");

      db.exec("CREATE INDEX IF NOT EXISTS idx_rounds_event ON rounds(eventId)");
      db.exec("CREATE INDEX IF NOT EXISTS idx_rounds_session ON rounds(sessionId)");
      db.exec("CREATE INDEX IF NOT EXISTS idx_heats_session ON heats(sessionId)");

      db.exec(`
        UPDATE heats
        SET sessionId = (
          SELECT r.sessionId FROM rounds r WHERE r.id = heats.roundId
        ),
        eventId = (
          SELECT r.eventId FROM rounds r WHERE r.id = heats.roundId
        )
        WHERE roundId IS NOT NULL
      `);
    },
  },
  {
    version: 6,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS pilot_aliases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId INTEGER,
          pilotId INTEGER,
          sourcePilotId INTEGER,
          rawName TEXT,
          rawNickname TEXT,
          rawCode TEXT,
          normalizedName TEXT,
          normalizedNickname TEXT,
          normalizedCode TEXT,
          confidence REAL DEFAULT 0,
          matchedBy TEXT,
          needsReview INTEGER DEFAULT 0,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          updatedAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          FOREIGN KEY(eventId) REFERENCES events(id)
        );
      `);

      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_alias_event_source ON pilot_aliases(eventId, sourcePilotId);
        CREATE INDEX IF NOT EXISTS idx_alias_pilot ON pilot_aliases(pilotId);
        CREATE INDEX IF NOT EXISTS idx_alias_review ON pilot_aliases(needsReview);
        CREATE INDEX IF NOT EXISTS idx_alias_norm_name ON pilot_aliases(normalizedName);
      `);
    },
  },
  {
    version: 7,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS lap_sectors (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          lapId INTEGER NOT NULL,
          sectorIndex INTEGER NOT NULL,
          timeMs REAL,
          display TEXT,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(lapId) REFERENCES laps(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_lap_sectors_lap ON lap_sectors(lapId);
        CREATE INDEX IF NOT EXISTS idx_lap_sectors_idx ON lap_sectors(sectorIndex);
      `);
    },
  },
  {
    version: 8,
    up(db) {
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_heats_round_heat
        ON heats(roundId, heatNumber);
      `);
    },
  },
  {
    version: 9,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS speed_traps (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          pilotId INTEGER NOT NULL,
          heatId INTEGER NOT NULL,
          lapStart INTEGER,
          lapFinish INTEGER,
          trapNumber INTEGER,
          speedKph REAL,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          FOREIGN KEY(heatId) REFERENCES heats(id)
        );

        CREATE TABLE IF NOT EXISTS pit_stops (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          pilotId INTEGER NOT NULL,
          heatId INTEGER NOT NULL,
          lapStart INTEGER,
          lapFinish INTEGER,
          stopNumber INTEGER,
          timeMs REAL,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          FOREIGN KEY(heatId) REFERENCES heats(id)
        );

        CREATE INDEX IF NOT EXISTS idx_speed_traps_pilot ON speed_traps(pilotId);
        CREATE INDEX IF NOT EXISTS idx_speed_traps_heat ON speed_traps(heatId);
        CREATE INDEX IF NOT EXISTS idx_pit_stops_pilot ON pit_stops(pilotId);
        CREATE INDEX IF NOT EXISTS idx_pit_stops_heat ON pit_stops(heatId);
      `);
    },
  },
  {
    version: 10,
    up(db) {
      db.exec(`
        ALTER TABLE sessions ADD COLUMN scoringMode TEXT;
        UPDATE sessions SET scoringMode = 'fastest_1' WHERE scoringMode IS NULL;
      `);
    },
  },
  {
    version: 11,
    up(db) {
      db.exec(`
        ALTER TABLE events ADD COLUMN judgingEnabled INTEGER DEFAULT 0;
        UPDATE events SET judgingEnabled = 0 WHERE judgingEnabled IS NULL;
      `);
    },
  },
  {
    version: 12,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS judging_events (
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
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          updatedAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          resolvedBy TEXT,
          resolvedAt TEXT,
          action TEXT,
          reasonOverride TEXT,
          note TEXT,
          adjustmentsJson TEXT,
          clipViewed INTEGER DEFAULT 0,
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          FOREIGN KEY(sessionId) REFERENCES sessions(id) ON DELETE SET NULL,
          FOREIGN KEY(pilotId) REFERENCES pilots(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_judging_events_event ON judging_events(eventId);
        CREATE INDEX IF NOT EXISTS idx_judging_events_session ON judging_events(sessionId);
        CREATE INDEX IF NOT EXISTS idx_judging_events_pilot ON judging_events(pilotId);
        CREATE INDEX IF NOT EXISTS idx_judging_events_status ON judging_events(status);
        CREATE INDEX IF NOT EXISTS idx_judging_events_created ON judging_events(createdAt);

        CREATE TABLE IF NOT EXISTS relay_stints (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId INTEGER NOT NULL,
          sessionId INTEGER,
          teamId INTEGER,
          pilotId INTEGER,
          effectiveAt INTEGER NOT NULL,
          endedAt INTEGER,
          createdBy TEXT,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          updatedAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          FOREIGN KEY(sessionId) REFERENCES sessions(id) ON DELETE SET NULL,
          FOREIGN KEY(teamId) REFERENCES teams(id) ON DELETE SET NULL,
          FOREIGN KEY(pilotId) REFERENCES pilots(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_relay_stints_event ON relay_stints(eventId);
        CREATE INDEX IF NOT EXISTS idx_relay_stints_session ON relay_stints(sessionId);
        CREATE INDEX IF NOT EXISTS idx_relay_stints_team ON relay_stints(teamId);
        CREATE INDEX IF NOT EXISTS idx_relay_stints_pilot ON relay_stints(pilotId);
        CREATE INDEX IF NOT EXISTS idx_relay_stints_effective ON relay_stints(effectiveAt);
      `);
    },
  },
  {
    version: 13,
    up(db) {
      db.exec(`
        ALTER TABLE sessions ADD COLUMN raceType TEXT;
        UPDATE sessions SET raceType = 'individual' WHERE raceType IS NULL;
      `);
    },
  },
  {
    version: 14,
    // Add clip metadata columns to judging_events for ffmpeg capture.
    up(db) {
      db.exec(`
        ALTER TABLE judging_events ADD COLUMN clipStatus TEXT;
        ALTER TABLE judging_events ADD COLUMN clipPath TEXT;
        ALTER TABLE judging_events ADD COLUMN clipError TEXT;
        ALTER TABLE judging_events ADD COLUMN clipStartMs INTEGER;
        ALTER TABLE judging_events ADD COLUMN clipEndMs INTEGER;
      `);
    },
  },
  {
    version: 15,
    // Event branding for the pilot grid's title block: "<organiser> - <location>" sits
    // above the event name. Neither is in the timing feed -- they describe the event, not
    // the race -- so they live here and are edited on the Events admin screen.
    up(db) {
      db.exec(`
        ALTER TABLE events ADD COLUMN organiser TEXT;
        ALTER TABLE events ADD COLUMN location TEXT;
      `);
    },
  },
  {
    version: 16,
    // Pilot short codes must be unique, case-insensitively and ignoring surrounding
    // space. `getPilotByCode()` already looks up with `LOWER(code) = LOWER(?)` and returns
    // a single row, so duplicates were always ambiguous; the live track graphic labels
    // pilots by code, where two identical labels would be worse than ambiguous.
    //
    // Partial index: pilots without a code are unconstrained, and there may be many.
    //
    // Guarded on purpose. A migration that throws stops the app booting, and an existing
    // database out in the field may already hold duplicates. If it does, the index is
    // skipped and the clashes are logged so they can be fixed by hand -- application-level
    // validation still blocks NEW duplicates either way.
    up(db) {
      const clashes = db
        .prepare(
          `SELECT UPPER(TRIM(code)) AS key, COUNT(*) AS n, GROUP_CONCAT(name, ' | ') AS who
             FROM pilots
            WHERE code IS NOT NULL AND TRIM(code) <> ''
            GROUP BY UPPER(TRIM(code))
           HAVING n > 1`
        )
        .all();
      if (clashes.length) {
        console.warn(
          "[db] pilot short codes are not unique; skipping the unique index. Fix these, " +
            "then re-run to enforce it -- " +
            clashes.map((c) => `${c.key}: ${c.who}`).join("; ")
        );
        return;
      }
      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_pilots_code_unique
          ON pilots (UPPER(TRIM(code)))
          WHERE code IS NOT NULL AND TRIM(code) <> '';
      `);
    },
  },
  {
    version: 17,
    // The race director's estimated lap time for this event, in milliseconds.
    //
    // Last step of the live-graphics pace cascade: a pilot's own laps, then the field
    // average from pilots who have already flown, then this. It only ever applies before
    // ANYONE has completed a lap -- the very first heat of an event -- because one flown
    // lap from any pilot is better evidence than an estimate. Null is fine and normal;
    // markers simply do not move until the first crossing.
    //
    // Deliberately NOT scaled by the pace bias multiplier the way estimator output is:
    // this is a human's estimate of a real lap, and they can pad it themselves.
    up(db) {
      db.exec(`ALTER TABLE events ADD COLUMN estimatedLapTimeMs INTEGER;`);
    },
  },
  {
    version: 18,
    // Race format, split into two independent axes alongside the existing scoringMode:
    //
    //  - `startType` -- 'lap_only' (qualifying: a timed window, each pilot begins their
    //    run at their own first crossing, grid-to-line time is not recorded and does not
    //    matter) or 'heads_up' (a standing grid, common start tone, ranked on total race
    //    time from the tone). The old code inferred a "holeshot" from the feed; it is a
    //    property of the format, not something to guess. Default 'lap_only' -- the
    //    conservative choice, and what every existing session was.
    //  - `lapQuota` -- the N in "first to N laps" for heads-up. Not carried by the timing
    //    feed (which only states a time cap), and only needed to label a pilot as a
    //    finisher vs a DNF. Null means "infer from the leader's lap count".
    //
    up(db) {
      db.exec(`
        ALTER TABLE sessions ADD COLUMN startType TEXT DEFAULT 'lap_only';
        UPDATE sessions SET startType = 'lap_only' WHERE startType IS NULL;
        ALTER TABLE sessions ADD COLUMN lapQuota INTEGER;
      `);
    },
  },
  {
    version: 19,
    // Two changes that go together:
    //
    //  1. Sessions become activatable -- exactly one active session per event, the same
    //     pattern as events.isActive. Feed-started heats attach to the event's active
    //     session instead of the adapter conjuring one from the feed's RoundType fields
    //     with default settings (which landed live races in misconfigured sessions).
    //
    //  2. Rounds are flattened into heats. A round only ever carried a `name` and an
    //     `orderNumber` -- no format, no scoring, nothing -- so that identity moves onto
    //     the heat as `roundName` / `roundNumber` (nullable, populated from the feed for
    //     the overlay title block and the Program tree). The `rounds` table, the
    //     `heats.roundId` column and the legacy `heats.round` column are dropped, and
    //     heat numbering / uniqueness moves from (roundId, heatNumber) to
    //     (sessionId, heatNumber).
    up(db) {
      // The heats rebuild below drops and recreates `heats` (which `laps` / `results` /
      // `speed_traps` / `pit_stops` hold foreign keys into) to renumber heats and drop the
      // `round` / `roundId` columns. `applyMigrations` runs with FK enforcement disabled
      // and runs a `foreign_key_check` afterwards -- heat ids are preserved through the
      // swap, so nothing is actually orphaned.

      // --- 1. sessions.isActive -------------------------------------------------
      db.exec("ALTER TABLE sessions ADD COLUMN isActive INTEGER DEFAULT 0;");
      // The first session (lowest orderNumber) of each event becomes the active one.
      const firstSessions = db
        .prepare("SELECT eventId, MIN(orderNumber) AS ord FROM sessions GROUP BY eventId")
        .all();
      const activateSession = db.prepare(
        "UPDATE sessions SET isActive = 1 WHERE eventId = @eventId AND orderNumber = @ord"
      );
      firstSessions.forEach((row) => activateSession.run(row));
      db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_active ON sessions(eventId) WHERE isActive = 1;"
      );

      // --- 2. flatten rounds into heats --------------------------------------------
      db.exec(`
        ALTER TABLE heats ADD COLUMN roundName TEXT;
        ALTER TABLE heats ADD COLUMN roundNumber INTEGER;
      `);
      db.exec(`
        UPDATE heats SET
          roundName = (SELECT r.name FROM rounds r WHERE r.id = heats.roundId),
          roundNumber = (SELECT r.orderNumber FROM rounds r WHERE r.id = heats.roundId)
        WHERE roundId IS NOT NULL;

        UPDATE heats SET
          sessionId = COALESCE(
            heats.sessionId,
            (SELECT r.sessionId FROM rounds r WHERE r.id = heats.roundId)
          ),
          eventId = COALESCE(
            heats.eventId,
            (SELECT r.eventId FROM rounds r WHERE r.id = heats.roundId)
          )
        WHERE roundId IS NOT NULL;
      `);

      // Rebuild heats without `round` / `roundId`. SQLite can't drop a column that a
      // UNIQUE table constraint mentions, so swap tables (precedent: migration 5).
      db.exec(`
        CREATE TABLE heats_new (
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
      `);

      // Renumber heats contiguously within each session -- the old
      // (roundId, heatNumber) uniqueness let every round restart at heat 1, and those
      // would now collide on (sessionId, heatNumber). Heat identity for display is the
      // label / raceName / roundNumber, not heatNumber, so renumbering is safe.
      const heats = db
        .prepare(
          `SELECT id, eventId, sessionId, heatNumber, label, raceName, roundName, roundNumber, startedAt, finishedAt
             FROM heats
            ORDER BY sessionId, roundNumber, heatNumber, id`
        )
        .all();
      const seqBySession = new Map();
      const insertHeat = db.prepare(`
        INSERT INTO heats_new
          (id, eventId, sessionId, heatNumber, label, raceName, roundName, roundNumber, startedAt, finishedAt)
        VALUES
          (@id, @eventId, @sessionId, @heatNumber, @label, @raceName, @roundName, @roundNumber, @startedAt, @finishedAt)
      `);
      heats.forEach((heat) => {
        const key = heat.sessionId == null ? `null:${heat.id}` : String(heat.sessionId);
        const next = (seqBySession.get(key) || 0) + 1;
        seqBySession.set(key, next);
        insertHeat.run({ ...heat, heatNumber: next });
      });

      db.exec("DROP TABLE heats;");
      db.exec("ALTER TABLE heats_new RENAME TO heats;");
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_heats_event ON heats(eventId);
        CREATE INDEX IF NOT EXISTS idx_heats_session ON heats(sessionId);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_heats_session_heat ON heats(sessionId, heatNumber);
      `);
      db.exec("DROP TABLE IF EXISTS rounds;");
    },
  },
  {
    version: 20,
    // Race format collapses from four overlapping numbers to three fields that each mean
    // exactly one thing. See docs/design/ranking-modes.md.
    //
    //  - `rankingMode` -- 'consecutive' (best N laps back to back) or 'race_result'
    //    (laps then total race time). Replaces `scoringMode` AND `startType`: a heat
    //    scored on consecutive laps is always a self-start window, and a heat scored on
    //    race result always runs from a common tone, so the start type is derivable and
    //    does not need storing. `resolveSessionFormat()` derives it.
    //  - `scoringLaps` -- the N in "best N consecutive". A plain integer, not the fixed
    //    1/2/3 the old `fastest_N` modes allowed. NULL on a session means "inherit the
    //    event default", which is why `events.scoringLaps` exists: N is the club's
    //    yardstick and the key a pilot's personal best is compared at, so it is set once
    //    per event rather than per session.
    //  - `raceDistance` -- laps actually flown, which is a DIFFERENT number from the
    //    scoring window: a heat may score best-3-consecutive while letting pilots fly as
    //    many laps as they can inside a time window. NULL means exactly that -- an open,
    //    time-limited distance. Replaces `lapQuota`, and also feeds the track bar, which
    //    previously had no settable source at all (the feed only ever states a time cap).
    up(db) {
      db.exec("ALTER TABLE events ADD COLUMN scoringLaps INTEGER DEFAULT 3;");
      db.exec("UPDATE events SET scoringLaps = 3 WHERE scoringLaps IS NULL;");

      // Three columns come off `sessions`, so this is a table swap rather than a set of
      // drops (precedent: migrations 5 and 19). Session ids are carried through, so
      // `heats.sessionId` stays valid -- `applyMigrations` runs with FK enforcement off
      // and does a `foreign_key_check` once everything has run.
      db.exec(`
        CREATE TABLE sessions_new (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId      INTEGER NOT NULL,
          name         TEXT,
          orderNumber  INTEGER,
          rankingMode  TEXT DEFAULT 'consecutive',
          scoringLaps  INTEGER,
          raceDistance INTEGER,
          raceType     TEXT,
          isActive     INTEGER DEFAULT 0,
          createdAt    TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          UNIQUE(eventId, orderNumber)
        );
      `);

      // The mapping is lossless but not load-bearing -- every field is one dropdown away
      // from being reset by hand. It is here because a CASE in a SELECT that has to run
      // anyway costs nothing, so existing programs survive the upgrade.
      db.exec(`
        INSERT INTO sessions_new
          (id, eventId, name, orderNumber, rankingMode, scoringLaps, raceDistance,
           raceType, isActive, createdAt)
        SELECT
          id, eventId, name, orderNumber,
          CASE WHEN scoringMode = 'race_position' THEN 'race_result' ELSE 'consecutive' END,
          CASE scoringMode WHEN 'fastest_1' THEN 1 WHEN 'fastest_2' THEN 2 ELSE 3 END,
          lapQuota,
          raceType, isActive, createdAt
        FROM sessions;
      `);

      db.exec("DROP TABLE sessions;");
      db.exec("ALTER TABLE sessions_new RENAME TO sessions;");
      // Dropped with the old table. Without it the "exactly one active session per
      // event" guarantee from migration 19 is silently gone -- nothing would fail loudly,
      // an event would just quietly end up with two.
      db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_sessions_active ON sessions(eventId) WHERE isActive = 1;"
      );
    },
  },
  {
    version: 21,
    up(db) {
      // The OFFICIAL scored lap count, straight from the feed's `Drivers[].Laps`.
      //
      // Why it has to be stored rather than derived: the race director can CREDIT a pilot
      // a lap the timing system missed, and the feed carries that award in `Laps` alone --
      // no lap object is ever added to `LapsData`, and no lap time for it exists anywhere,
      // not even on the official results page. Counting rows in `laps` therefore
      // undercounts exactly the pilots who were corrected.
      //
      // Observed in poll-2026-08-30T12-47-53.ndjson, Bracket (Losers) 2-2: Sam "Zap"
      // Riley finished on an official 3/1:25.986 with two laps listed ([60.410, 25.576] --
      // the 60.410 is two laps merged by a missed detection at the line). Ranking is laps-then-time, so
      // counting rows put him 4th behind a pilot 39s slower. In the same session's heat
      // 1-2 he WON on 3 laps with `LapsData` completely empty.
      //
      // Null for heats persisted before this migration, and for any source that does not
      // publish a scored count -- readers fall back to counting lap rows.
      db.exec("ALTER TABLE results ADD COLUMN scoredLaps INTEGER;");
    },
  },
  {
    version: 22,
    up(db) {
      // Corrections are an OVERLAY on the ingested laps, never an edit to them.
      //
      // `laps` stays exactly what the timing feed said, and this table records what
      // somebody decided afterwards. That is deliberate:
      //   - re-ingesting a capture cannot silently discard a correction;
      //   - a contested result keeps its audit trail (who, when, why), which matters
      //     because these are settled by video evidence hours after the race;
      //   - undo is a row, not a reconstruction of what was overwritten.
      //
      // `action` is one of:
      //   `void`    the lap did not count. It stays visible but is excluded from the lap
      //             count, total time, best lap and the scoring window. This is the only
      //             way a void can be attributed to a specific lap: the feed publishes a
      //             scored COUNT and never says which lap went, and position cannot
      //             identify it (proved in the 30 Aug captures -- see docs).
      //   `retime`  the lap's time is wrong; `lapTimeMs` replaces it.
      //   `award`   a lap the timing system missed. `lapTimeMs` is normally NULL, because
      //             no time for such a lap exists anywhere -- it counts toward the lap
      //             count and nothing else, which is what the official scoring does.
      //
      // Deliberately NOT included: a `split` action. Zap's 60.410 lap in Bracket (Losers)
      // 2-2 is two laps merged by a missed detection at the line, and splitting it into two untimed laps
      // was the obvious move -- but it would discard 60.410s of time that was genuinely
      // flown, and the official result does not do it either. It keeps the merged lap and
      // credits an untimed one, which `award` already expresses.
      //
      // `status`: `applied` affects the resolved laps; `pending` is a proposal awaiting a
      // human (the scraper and the live feed-diff detector raise these) and changes
      // nothing; `dismissed` is a proposal that was looked at and rejected.
      //
      // `supersededBy` is the undo: corrections are append-only, so reversing one means
      // pointing it at the row that replaced it rather than deleting history.
      db.exec(`
        CREATE TABLE IF NOT EXISTS lap_corrections (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          heatId       INTEGER NOT NULL,
          pilotId      INTEGER NOT NULL,
          lapNumber    INTEGER,
          action       TEXT NOT NULL,
          lapTimeMs    REAL,
          reason       TEXT,
          source       TEXT NOT NULL DEFAULT 'operator',
          status       TEXT NOT NULL DEFAULT 'applied',
          createdAt    TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          createdBy    TEXT,
          supersededBy INTEGER,
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE,
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          FOREIGN KEY(supersededBy) REFERENCES lap_corrections(id)
        );

        CREATE INDEX IF NOT EXISTS idx_lap_corrections_heat ON lap_corrections(heatId);
        CREATE INDEX IF NOT EXISTS idx_lap_corrections_pilot ON lap_corrections(pilotId, heatId);
      `);
    },
  },
  {
    version: 23,
    up(db) {
      // The published-results archive, dropped again by migration 74.
      //
      // The timing feed is a rolling snapshot that gets overwritten and carries no history,
      // so it cannot say that a result was AMENDED after the race -- which is what happens
      // when a placing is settled by video review, hours later. The results site is the only
      // durable public record of what the official result said, and it changes silently.
      //
      // So the load-bearing artefact is a TIMESTAMPED ARCHIVE, not a comparison: the value
      // comes from diffing one snapshot of a page against an earlier snapshot of the same
      // page. Comparing against our own data is the secondary use.
      //
      // `events.resultsUrl` is the single address an operator pastes for an event. Every
      // race, the entry list, the round rankings and the brackets are then DISCOVERED by
      // following links from it -- the site's page ids
      // are unpredictable and non-consecutive because it is multi-tenant, so nothing may
      // guess them.
      db.exec("ALTER TABLE events ADD COLUMN resultsUrl TEXT;");

      db.exec(`
        CREATE TABLE IF NOT EXISTS scrape_targets (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId       INTEGER NOT NULL,
          url           TEXT NOT NULL,
          kind          TEXT NOT NULL,
          label         TEXT,
          roundName     TEXT,
          raceNumber    INTEGER,
          className     TEXT,
          heatNumber    INTEGER,
          heatCount     INTEGER,
          completedAtText TEXT,
          heatId        INTEGER,
          matchedBy     TEXT,
          etag          TEXT,
          lastModified  TEXT,
          lastHash      TEXT,
          lastFetchedAt TEXT,
          lastStatus    TEXT,
          createdAt     TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          UNIQUE(eventId, url),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          FOREIGN KEY(heatId) REFERENCES heats(id)
        );

        CREATE TABLE IF NOT EXISTS result_snapshots (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          targetId    INTEGER NOT NULL,
          fetchedAt   TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          contentHash TEXT NOT NULL,
          etag        TEXT,
          rawGzip     BLOB,
          parsed      TEXT,
          FOREIGN KEY(targetId) REFERENCES scrape_targets(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_scrape_targets_event ON scrape_targets(eventId, kind);
        CREATE INDEX IF NOT EXISTS idx_result_snapshots_target ON result_snapshots(targetId, fetchedAt);
      `);
    },
  },
  {
    version: 24,
    up(db) {
      // Which event index a target was discovered from.
      //
      // Changing an event's `resultsUrl` -- correcting a wrong one, most likely -- used to
      // leave every page discovered from the old address in place. The two sets then sat
      // side by side under one event id, so a sweep mixed two meetings together and the
      // matcher tried to bind another meeting's races to this event's heats.
      //
      // Recording the origin makes the cleanup surgical: pages from a superseded index can
      // be dropped without touching the archive of the one that is current. Null on rows
      // written before this existed, which are only ever removed by an explicit full clear.
      db.exec("ALTER TABLE scrape_targets ADD COLUMN discoveredFrom TEXT;");
    },
  },
  {
    version: 25,
    up(db) {
      // When this race was last compared against our data.
      //
      // It cannot be inferred from the corrections: a check that finds nothing wrong -- the
      // outcome you want -- creates no rows at all, so without this there is no difference
      // between "checked, all agreed" and "never checked". The operator needs to see that
      // something happened.
      db.exec("ALTER TABLE scrape_targets ADD COLUMN lastCheckedAt TEXT;");
    },
  },
  {
    version: 26,
    // The DRAW: the running order an operator builds by hand before racing, and the three
    // pieces of state that turn it into "what is next". Removed in migration 38 for the
    // format's running order.
    //
    // Deliberately not stored on `heats`. That table is what RAN -- feed-created, numbered
    // as races happen, with `(2)` suffixes for re-runs. The draw is what is MEANT to run,
    // which is a different question and so a different table (AGENTS.md, "duplicate vs
    // abstraction"). Nothing derives one from the other.
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS draw_heats (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          sessionId     INTEGER NOT NULL,
          orderNumber   INTEGER NOT NULL,
          label         TEXT,
          setAsideRound INTEGER,
          createdAt     TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(sessionId) REFERENCES sessions(id) ON DELETE CASCADE,
          UNIQUE(sessionId, orderNumber)
        );

        CREATE TABLE IF NOT EXISTS draw_entries (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          drawHeatId INTEGER NOT NULL,
          pilotId    INTEGER NOT NULL,
          seat       INTEGER NOT NULL,
          FOREIGN KEY(drawHeatId) REFERENCES draw_heats(id) ON DELETE CASCADE,
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          UNIQUE(drawHeatId, seat)
        );

        CREATE INDEX IF NOT EXISTS idx_draw_heats_session ON draw_heats(sessionId, orderNumber);
        CREATE INDEX IF NOT EXISTS idx_draw_entries_heat ON draw_entries(drawHeatId, seat);
      `);

      // `setAsideRound` is the ROUND a heat was jumped over in, not a boolean. A heat
      // deferred in round 3 is due again in its normal slot in round 4, so "is it set
      // aside" is only ever a question about the round being run.

      // Does the draw repeat? Qualifying runs the same six heats every round, so the order
      // wraps; a session that runs its list once turns this off. Default on, because that
      // is every session this was built for.
      db.exec("ALTER TABLE sessions ADD COLUMN drawWraps INTEGER DEFAULT 1;");
      // The bookmark: the draw heat that last ran IN THE NATURAL ORDER. A re-run, or a
      // deferred heat caught up later, deliberately does not move it -- otherwise one
      // deviation throws the running order off for the rest of the day.
      db.exec("ALTER TABLE sessions ADD COLUMN drawLastHeatId INTEGER;");
      // The round the bookmarked race ran in. Not read off the feed at resolve time on
      // purpose: the feed is BEHIND -- that lag is the whole reason this feature exists --
      // so "which round is the next heat in" has to be answered from what we last counted,
      // not from what the timing system currently has loaded. It is what lets a wrapped
      // draw say "Round 4, Heat 1" while the feed still shows round 3.
      db.exec("ALTER TABLE sessions ADD COLUMN drawLastRound INTEGER;");
      // Operator override, cleared as soon as that heat runs. The only way the system
      // learns something it cannot see: that a heat is being skipped, or slotted back in.
      db.exec("ALTER TABLE sessions ADD COLUMN drawPinnedHeatId INTEGER;");
    },
  },
  {
    version: 27,
    // The `heats` row that last moved the running order on -- what RAN, where
    // `drawLastHeatId` is what was MEANT to run. Different ids from different tables, and
    // deliberately not derivable from one another.
    //
    // It is the idempotency key for the finish hook. A checkered flag can reach
    // `recordRaceFinish` more than once for a single race -- the URL adapter re-fires whenever
    // any field in the payload changes -- and counting one race twice would cost the
    // session a heat every time it happened.
    //
    // Its own migration rather than part of 26: by the time this was needed, 26 had already
    // been applied to a working database, so editing it would have left that database at
    // version 26 without the column and every draw query broken.
    up(db) {
      db.exec("ALTER TABLE sessions ADD COLUMN drawLastRaceHeatId INTEGER;");
    },
  },
  {
    version: 28,
    // The last time a finished race did not have the people the running order expected.
    //
    // A warning, never a decision: the order still advances, because the alternative is a
    // graphic that stops dead whenever a pilot does not turn up. It records WHICH race
    // disagreed and WHICH draw heat was expected, because by the time an operator looks the
    // bookmark has moved on and neither could be worked out again.
    //
    // Cleared when the position is set (the operator has just said where things are, which
    // settles it) or dismissed by hand.
    up(db) {
      db.exec("ALTER TABLE sessions ADD COLUMN drawMismatchRaceHeatId INTEGER;");
      db.exec("ALTER TABLE sessions ADD COLUMN drawMismatchDrawHeatId INTEGER;");
    },
  },
  {
    version: 29,
    // Replaces the per-incident clip pipeline (judging_events.clipStatus/clipPath/...,
    // v14) with one continuous recording per race: `race_recordings` holds one row per
    // ffmpeg capture (started on the staging flag, stopped ~10s after the checkered), and
    // judging_events gets a pointer to which recording it happened during plus a
    // precomputed offset into it, so playback never has to re-derive "where in the file is
    // this incident" from wall-clock time. The old clip* columns are left in place --
    // unused, but dropping them is unnecessary risk for an additive change.
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS race_recordings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId INTEGER NOT NULL,
          sessionId INTEGER,
          roundLabel TEXT,
          heatLabel TEXT,
          startedAtMs INTEGER NOT NULL,
          endedAtMs INTEGER,
          fileName TEXT,
          filePath TEXT,
          status TEXT DEFAULT 'recording',
          hadAbort INTEGER DEFAULT 0,
          errorMessage TEXT,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          updatedAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          FOREIGN KEY(sessionId) REFERENCES sessions(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_race_recordings_event ON race_recordings(eventId);
        CREATE INDEX IF NOT EXISTS idx_race_recordings_session ON race_recordings(sessionId);
        CREATE INDEX IF NOT EXISTS idx_race_recordings_status ON race_recordings(status);

        ALTER TABLE judging_events ADD COLUMN recordingId INTEGER REFERENCES race_recordings(id) ON DELETE SET NULL;
        ALTER TABLE judging_events ADD COLUMN markerOffsetMs INTEGER;
      `);
    },
  },
  {
    version: 30,
    // A heat's position within its round, editable directly -- decoupled from
    // `heatNumber`, which is really just "whichever slot was free when this row was
    // created" (see raceStore/heats.js: createHeat, startHeatRun) and gets handed to a
    // new heat once an old one is deleted, so two completely unrelated heats can end up
    // wearing the same number over an event's life. `sortOrder` is what the Program page
    // shows and lets an operator set instead -- recreating a heat that ran fourth means
    // typing 4, not hunting for whichever internal number is free right now.
    //
    // Backfilled from `heatNumber` so existing events keep their current order exactly;
    // nothing moves until somebody edits a heat.
    up(db) {
      db.exec("ALTER TABLE heats ADD COLUMN sortOrder INTEGER;");
      db.exec("UPDATE heats SET sortOrder = heatNumber WHERE sortOrder IS NULL;");
    },
  },
  {
    version: 31,
    // A heat's IDENTITY: session + round number + heat-within-round + run number.
    //
    // Before this, nothing in the system knew which heat a race was. The live feed matched
    // on label text ("Heat 2/5" -- identical in every round) plus "not finished yet", the
    // scrape matched on pilot sets and a clock offset, and the Program page grouped rounds
    // by name text. Every one of those was a guess, and on 12 Sep 2026 they went wrong
    // together: a live race took over heats that had been created by hand for an earlier
    // round, and every checkered flag left an empty duplicate behind. See docs/dev-notes.md.
    //
    // The outside sources of the day stated the key outright -- the timing feed's round and
    // heat numbers, the results site's "Qualifier Round N" and "Heat X/Y" -- and on that
    // event every hand-matched pair agreed on both numbers. So every path now finds or
    // creates THE heat for a key, and the unique index below makes a duplicate impossible
    // rather than merely unlikely. A heat with no round or heat number (a bracket race, a
    // hand-made heat with neither) sits outside the index and is matched by hand.
    //
    // `runNumber` separates a heat run again in the same round: 1, 2, ... A new run only
    // starts when the feed goes green after the previous run finished, or after laps were
    // flown and the race restarted.
    //
    // `source` records who created the row -- 'feed', 'manual' or 'scrape' -- so the feed's
    // one remaining fallback (a race stating no round or heat number) can never claim a
    // heat a person or the scrape made.
    //
    // Backfill reads the legacy label and round name ONCE, here, because that is all an
    // existing row has. Nothing parses them at runtime after this.
    up(db) {
      db.exec("ALTER TABLE heats ADD COLUMN heatInRound INTEGER;");
      db.exec("ALTER TABLE heats ADD COLUMN runNumber INTEGER NOT NULL DEFAULT 1;");
      db.exec("ALTER TABLE heats ADD COLUMN source TEXT;");

      const rows = db
        .prepare(
          `SELECT h.id, h.label, h.roundName, h.roundNumber, h.startedAt,
                  EXISTS (SELECT 1 FROM scrape_targets t WHERE t.heatId = h.id) AS scraped
             FROM heats h ORDER BY h.id`
        )
        .all();
      const update = db.prepare(
        "UPDATE heats SET heatInRound = @heatInRound, roundNumber = @roundNumber, source = @source WHERE id = @id"
      );
      rows.forEach((row) => {
        const heatMatch = /Heat\s+(\d+)\s*\/\s*\d+/i.exec(row.label || "");
        const roundMatch = /Round\s+(\d+)/i.exec(row.roundName || "");
        update.run({
          id: row.id,
          heatInRound: heatMatch ? Number(heatMatch[1]) : null,
          roundNumber: row.roundNumber ?? (roundMatch ? Number(roundMatch[1]) : null),
          source: row.startedAt ? "feed" : row.scraped ? "scrape" : "manual",
        });
      });

      // Run numbers in creation order within each key.
      const keyed = db
        .prepare(
          `SELECT id, sessionId, roundNumber, heatInRound FROM heats
            WHERE roundNumber IS NOT NULL AND heatInRound IS NOT NULL
            ORDER BY sessionId, roundNumber, heatInRound, id`
        )
        .all();
      const setRun = db.prepare("UPDATE heats SET runNumber = @runNumber WHERE id = @id");
      let lastKey = null;
      let runNumber = 0;
      keyed.forEach((row) => {
        const key = `${row.sessionId}:${row.roundNumber}:${row.heatInRound}`;
        runNumber = key === lastKey ? runNumber + 1 : 1;
        lastKey = key;
        setRun.run({ id: row.id, runNumber });
      });

      db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_heats_identity
          ON heats(sessionId, roundNumber, heatInRound, runNumber)
          WHERE roundNumber IS NOT NULL AND heatInRound IS NOT NULL;
      `);
    },
  },
  {
    version: 32,
    // OFFICIAL results, kept apart from what the live feed captured.
    //
    // The scrape used to overwrite `laps`/`results` in place, which meant deleting to
    // replace -- and a callsign the roster did not recognise was deleted and never put
    // back. Now the published result (or one typed in by hand) lives here, the live
    // capture stays untouched in `laps`/`results`, and the read side picks: a heat with an
    // official result is scored from it, any other heat from the live capture.
    //
    // A site row whose callsign matches nobody keeps `pilotId` NULL and its `driverName`,
    // so it is shown as unmatched instead of vanishing. It does not score until it is linked.
    //
    // The three views are that choice, made once. Everything that READS laps, results or
    // corrections to score or display goes through them; everything that WRITES still
    // targets the base tables. Corrections are dropped for official heats: the published
    // result already has the race director's decisions in it.
    //
    // Official lap ids are negated in `v_laps` so they cannot collide with live lap ids.
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS official_results (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          heatId      INTEGER NOT NULL,
          pilotId     INTEGER,
          driverName  TEXT,
          carNumber   TEXT,
          position    INTEGER,
          scoredLaps  INTEGER,
          totalTime   REAL,
          bestLap     REAL,
          source      TEXT NOT NULL DEFAULT 'scrape',
          targetId    INTEGER,
          updatedAt   TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE,
          FOREIGN KEY(pilotId) REFERENCES pilots(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_official_results_heat ON official_results(heatId);
        CREATE INDEX IF NOT EXISTS idx_official_results_pilot ON official_results(pilotId);

        CREATE TABLE IF NOT EXISTS official_laps (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          resultId  INTEGER NOT NULL,
          heatId    INTEGER NOT NULL,
          lapNumber INTEGER NOT NULL,
          lapTime   REAL,
          FOREIGN KEY(resultId) REFERENCES official_results(id) ON DELETE CASCADE,
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_official_laps_result ON official_laps(resultId);
        CREATE INDEX IF NOT EXISTS idx_official_laps_heat ON official_laps(heatId);

        CREATE VIEW IF NOT EXISTS v_laps AS
          SELECT l.id, l.pilotId, l.heatId, l.lapTime, l.lapNumber, l.timestamp
            FROM laps l
           WHERE NOT EXISTS (SELECT 1 FROM official_results o WHERE o.heatId = l.heatId)
          UNION ALL
          SELECT -ol.id, o.pilotId, ol.heatId, ol.lapTime, ol.lapNumber, NULL
            FROM official_laps ol
            JOIN official_results o ON o.id = ol.resultId
           WHERE o.pilotId IS NOT NULL;

        CREATE VIEW IF NOT EXISTS v_results AS
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM official_results o WHERE o.heatId = r.heatId)
          UNION ALL
          SELECT -o.id, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps
            FROM official_results o
           WHERE o.pilotId IS NOT NULL;

        CREATE VIEW IF NOT EXISTS v_corrections AS
          SELECT c.* FROM lap_corrections c
           WHERE NOT EXISTS (SELECT 1 FROM official_results o WHERE o.heatId = c.heatId);
      `);
    },
  },
  {
    version: 33,
    // WHICH reading of the results page an imported result came from. A published result
    // can be amended hours later (an appeal, a mistake spotted), and the only way to say
    // "the site has changed since you imported this" is to compare the snapshot that was
    // imported with the newest one read since. Null for hand-entered rows and for imports
    // made before this column existed (those fall back to comparing times).
    up(db) {
      db.exec("ALTER TABLE official_results ADD COLUMN snapshotId INTEGER;");
    },
  },
  {
    version: 34,
    // The feed's start time for a race, as a UTC instant: the one thing the feed says about
    // a race that no later frame changes and no other race shares. Round and heat numbers
    // are not that -- they can be renumbered under a loaded race (12 Sep 2026), and the
    // session is whichever one the operator has active NOW, so a finished race still on
    // screen when the session changed was copied into the new one (13 Sep 2026, "Heat
    // 5/6"). The live feed finds a race by this first, in any session of the event.
    //
    // Separate from `startedAt`, which is the feed's local-time spelling and editable by
    // hand; this is the identity and nothing but the feed writes it. Not unique: the 12 Sep
    // duplicates already share one, and are left for a person to clean up.
    up(db) {
      db.exec("ALTER TABLE heats ADD COLUMN feedStartUtc TEXT;");
      const update = db.prepare("UPDATE heats SET feedStartUtc = @feedStartUtc WHERE id = @id");
      db.prepare("SELECT id, startedAt FROM heats WHERE source = 'feed' AND startedAt IS NOT NULL")
        .all()
        .forEach((row) => {
          const ms = Date.parse(row.startedAt);
          if (Number.isFinite(ms)) update.run({ id: row.id, feedStartUtc: new Date(ms).toISOString() });
        });
      db.exec("CREATE INDEX IF NOT EXISTS idx_heats_feed_start ON heats(eventId, feedStartUtc);");
    },
  },
  {
    version: 35,
    // Drop `laps.timestamp`. It sat next to `lapTime` and `lapNumber` reading like a crossing
    // time and was never one: the live path stamped the poll tick a lap was first seen on, the
    // finish path stamped every lap of a heat with the heat's finish time, and the feed's
    // mapper left it null. Three meanings in one column, none of them stated in the row.
    //
    // No source can supply the real thing -- the feed's lap records carry only a number and a
    // duration -- but a crossing instant is DERIVABLE from a start anchor plus cumulative lap
    // time, so storing it was never the way.
    //
    // `DROP COLUMN` rather than the table rebuild of migrations 5, 19 and 20: those rebuilt
    // tables nothing referenced, whereas `lap_sectors.lapId` points at `laps.id`, so a rebuild
    // would have to preserve row ids by hand for no gain. The view has to go first -- SQLite
    // refuses to drop a column a view names.
    up(db) {
      db.exec(`
        DROP VIEW IF EXISTS v_laps;
        ALTER TABLE laps DROP COLUMN timestamp;
        CREATE VIEW v_laps AS
          SELECT l.id, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM laps l
           WHERE NOT EXISTS (SELECT 1 FROM official_results o WHERE o.heatId = l.heatId)
          UNION ALL
          SELECT -ol.id, o.pilotId, ol.heatId, ol.lapTime, ol.lapNumber
            FROM official_laps ol
            JOIN official_results o ON o.id = ol.resultId
           WHERE o.pilotId IS NOT NULL;
      `);
    },
  },
  {
    version: 36,
    // The format graph and the state around it (docs/design/format-graph.md).
    //
    // `format_versions` is append-only, apart from node positions: positions aren't versioned,
    // so a move rewrites the current version (since 1 Oct 2026). The current format is an
    // event's highest version, and going back means saving an old version again, so the
    // history is the undo.
    //
    // `slots` joins what ran to what was meant to run: which race filled which run of which
    // line-up. A re-run takes over its slot; the aborted race stays in `heats` for the record.
    // `seq` orders fills, because the running order carries on from the most recent one.
    //
    // `lineup_locks` freezes who sits in a line-up once it is confirmed or has raced.
    // `keptSignature` is a later change the operator saw and chose not to take.
    //
    // Stop and pin describe how a session is being run, so they sit on the session.
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS format_versions (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId   INTEGER NOT NULL,
          version   INTEGER NOT NULL,
          graph     TEXT NOT NULL,
          note      TEXT,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          UNIQUE(eventId, version),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS slots (
          eventId  INTEGER NOT NULL,
          slotKey  TEXT NOT NULL,
          heatId   INTEGER NOT NULL UNIQUE,
          seq      INTEGER NOT NULL,
          filledAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          PRIMARY KEY(eventId, slotKey),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE,
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS lineup_locks (
          eventId       INTEGER NOT NULL,
          nodeId        TEXT NOT NULL,
          lineupIndex   INTEGER NOT NULL,
          pilotIds      TEXT NOT NULL,
          reason        TEXT NOT NULL CHECK (reason IN ('confirmed', 'raced')),
          keptSignature TEXT,
          lockedAt      TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          PRIMARY KEY(eventId, nodeId, lineupIndex),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );

        ALTER TABLE sessions ADD COLUMN stopAfterRound INTEGER;
        ALTER TABLE sessions ADD COLUMN stopMode TEXT CHECK (stopMode IN ('round', 'now'));
        ALTER TABLE sessions ADD COLUMN pinnedSlot TEXT;
      `);
    },
  },
  {
    version: 37,
    // A version per heat, bumped by triggers on every write to the tables its results are read
    // from, so a scored race can be kept until its own data changes: the format scores every
    // race on every feed tick otherwise. Triggers rather than a bump in each write path,
    // because laps, results, official results and corrections are written from many places
    // and one that forgot would serve stale results. During a race only the live heat's
    // version moves.
    //
    // No foreign key to `heats`: deleting a heat cascades into official results and laps,
    // whose triggers would then write a version for a heat that is mid-delete. `deleteHeat`
    // clears the row once the heat is gone (migration 75).
    up(db) {
      db.exec("CREATE TABLE IF NOT EXISTS heat_versions (heatId INTEGER PRIMARY KEY, version INTEGER NOT NULL)");
      // `WHERE` does double duty: it skips a null heat id, and an upsert from a SELECT needs one.
      const bump = (heatId, also = "") =>
        `INSERT INTO heat_versions (heatId, version) SELECT ${heatId}, 1 WHERE ${heatId} IS NOT NULL${also}
           ON CONFLICT(heatId) DO UPDATE SET version = version + 1;`;
      ["laps", "results", "official_results", "official_laps", "lap_corrections"].forEach((table) => {
        db.exec(`
          CREATE TRIGGER IF NOT EXISTS ${table}_version_insert AFTER INSERT ON ${table}
          BEGIN ${bump("NEW.heatId")} END;
          CREATE TRIGGER IF NOT EXISTS ${table}_version_update AFTER UPDATE ON ${table}
          BEGIN ${bump("NEW.heatId")} ${bump("OLD.heatId", " AND OLD.heatId IS NOT NEW.heatId")} END;
          CREATE TRIGGER IF NOT EXISTS ${table}_version_delete AFTER DELETE ON ${table}
          BEGIN ${bump("OLD.heatId")} END;
        `);
      });
    },
  },
  {
    version: 38,
    // The hand-built draw goes: the event's format is the running order now
    // (docs/design/format-graph.md). Its tables, and the bookmark, pin, wrap and roster-warning
    // columns it kept on `sessions`. None of those columns is indexed or a foreign key, so
    // `DROP COLUMN` needs no table rebuild.
    up(db) {
      db.exec(`
        DROP TABLE IF EXISTS draw_entries;
        DROP TABLE IF EXISTS draw_heats;
        ALTER TABLE sessions DROP COLUMN drawWraps;
        ALTER TABLE sessions DROP COLUMN drawLastHeatId;
        ALTER TABLE sessions DROP COLUMN drawLastRound;
        ALTER TABLE sessions DROP COLUMN drawPinnedHeatId;
        ALTER TABLE sessions DROP COLUMN drawLastRaceHeatId;
        ALTER TABLE sessions DROP COLUMN drawMismatchRaceHeatId;
        ALTER TABLE sessions DROP COLUMN drawMismatchDrawHeatId;
      `);
    },
  },
  {
    version: 39,
    // A race's rules live on the format group whose slot it fills (docs/design/format-graph.md),
    // so the session's own ranking mode, scoring window and distance go. A race outside the
    // format is scored on the defaults: a consecutive window at the event's scoring laps, open
    // distance. `events.scoringLaps` stays as that default. None of the three is indexed.
    up(db) {
      db.exec(`
        ALTER TABLE sessions DROP COLUMN rankingMode;
        ALTER TABLE sessions DROP COLUMN scoringLaps;
        ALTER TABLE sessions DROP COLUMN raceDistance;
      `);
    },
  },
  {
    version: 40,
    // The finishing position the timing system gave each pilot at the checkered. It decides
    // what our figures can't: two pilots with no laps are level on everything we store, but
    // the timing system has seen who crossed the start line, and its order is the published one.
    // `v_results` carries it as `sourcePosition`, beside the published position of an
    // imported result, so both kinds of race answer the same question.
    up(db) {
      db.exec(`
        ALTER TABLE results ADD COLUMN feedPosition INTEGER;
        DROP VIEW IF EXISTS v_results;
        CREATE VIEW v_results AS
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition AS sourcePosition
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM official_results o WHERE o.heatId = r.heatId)
          UNION ALL
          SELECT -o.id, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position
            FROM official_results o
           WHERE o.pilotId IS NOT NULL;
      `);
    },
  },
  {
    version: 41,
    // The timing system's own "did not start" flag on a result. A pilot who did not start scores
    // nothing; the operator usually says so with a `dns` correction, since no race director
    // set this flag in any capture we hold, but when the feed says it, it counts too. An
    // imported result has no such flag (NULL).
    up(db) {
      db.exec(`
        ALTER TABLE results ADD COLUMN didNotStart INTEGER NOT NULL DEFAULT 0;
        DROP VIEW IF EXISTS v_results;
        CREATE VIEW v_results AS
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition AS sourcePosition,
                 r.didNotStart
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM official_results o WHERE o.heatId = r.heatId)
          UNION ALL
          SELECT -o.id, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position, NULL
            FROM official_results o
           WHERE o.pilotId IS NOT NULL;
      `);
    },
  },
  {
    version: 42,
    // Saved format templates (docs/design/format-graph.md): a format with its pilots, hand
    // edits and sessions taken out, for any event to start from. Each session frame keeps its
    // session's name as `label`, so a new event can find or make a session of that name.
    up(db) {
      db.exec(`
        CREATE TABLE format_templates (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          name      TEXT NOT NULL UNIQUE COLLATE NOCASE,
          graph     TEXT NOT NULL,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
      `);
    },
  },
  {
    version: 43,
    // A race's saved laps follow the feed while the race is on it, so a lap the timing system
    // retimes or drops after sending it is rewritten in `laps` (raceStore/heats.js:
    // recordLaps). `feed_lap_changes` is the record of each such rewrite; `toMs` NULL means
    // the feed dropped the lap.
    //
    // It replaces the live detector's pending corrections, which a human had to apply. Those
    // still waiting are applied here, as the feed would have done, and every automatic flag
    // goes. A dismissed or undone one is dropped without being applied. FK enforcement is off
    // during migrations, so a dropped lap's sectors are deleted by hand.
    up(db) {
      db.exec(`
        CREATE TABLE feed_lap_changes (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          heatId    INTEGER NOT NULL,
          pilotId   INTEGER NOT NULL,
          lapNumber INTEGER NOT NULL,
          fromMs    INTEGER,
          toMs      INTEGER,
          changedAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE,
          FOREIGN KEY(pilotId) REFERENCES pilots(id)
        );
        CREATE INDEX idx_feed_lap_changes_heat ON feed_lap_changes(heatId);
      `);

      const flags = db
        .prepare(
          `SELECT * FROM lap_corrections
            WHERE source = 'feed_diff' AND action IN ('retime', 'void')
              AND status != 'dismissed' AND supersededBy IS NULL
            ORDER BY id`
        )
        .all();
      const findLap = db.prepare(
        "SELECT id, lapTime FROM laps WHERE heatId = @heatId AND pilotId = @pilotId AND lapNumber = @lapNumber"
      );
      const logChange = db.prepare(
        `INSERT INTO feed_lap_changes (heatId, pilotId, lapNumber, fromMs, toMs, changedAt)
         VALUES (@heatId, @pilotId, @lapNumber, @fromMs, @toMs, @changedAt)`
      );
      flags.forEach((flag) => {
        const lap = findLap.get(flag);
        if (!lap) return;
        const toMs = flag.action === "retime" ? Math.round(flag.lapTimeMs) : null;
        logChange.run({
          heatId: flag.heatId,
          pilotId: flag.pilotId,
          lapNumber: flag.lapNumber,
          fromMs: Number.isFinite(lap.lapTime) ? Math.round(lap.lapTime * 1000) : null,
          toMs,
          changedAt: flag.createdAt,
        });
        if (toMs === null) {
          db.prepare("DELETE FROM lap_sectors WHERE lapId = ?").run(lap.id);
          db.prepare("DELETE FROM laps WHERE id = ?").run(lap.id);
        } else {
          db.prepare("UPDATE laps SET lapTime = ? WHERE id = ?").run(toMs / 1000, lap.id);
        }
      });
      db.exec("DELETE FROM lap_corrections WHERE source IN ('feed_diff', 'scraper')");
    },
  },
  {
    version: 44,
    // Every result a heat is scored from is kept as a version: typed in (`manual`), imported
    // from the results site (`scrape`), or a switch back to the timing feed (`feed`, which
    // has no rows). A heat's current result is its newest version; a heat with none has only
    // ever been scored from the feed. Versions are append-only -- restoring one saves it
    // again -- so the history is the undo, as for `format_versions` (migration 36).
    //
    // Where a result came from and when it was saved are facts about the version, so
    // `source`, `targetId`, `snapshotId` and `updatedAt` move off `official_results`. The
    // views read the current version's rows through `v_official_results`; old versions'
    // rows stay in the tables. A switch to the feed writes no rows, so `result_versions`
    // bumps `heat_versions` itself (migration 37).
    up(db) {
      db.exec(`
        CREATE TABLE result_versions (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          heatId       INTEGER NOT NULL,
          source       TEXT NOT NULL CHECK (source IN ('manual', 'scrape', 'feed')),
          targetId     INTEGER,
          snapshotId   INTEGER,
          restoredFrom INTEGER,
          savedAt      TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE
        );
        CREATE INDEX idx_result_versions_heat ON result_versions(heatId, id);
        ALTER TABLE official_results ADD COLUMN versionId INTEGER REFERENCES result_versions(id) ON DELETE CASCADE;
        CREATE INDEX idx_official_results_version ON official_results(versionId);
      `);

      const heldResults = db
        .prepare(
          `SELECT heatId, MIN(source) AS source, MIN(targetId) AS targetId, MIN(snapshotId) AS snapshotId,
                  MAX(updatedAt) AS savedAt
             FROM official_results GROUP BY heatId ORDER BY heatId`
        )
        .all();
      const addVersion = db.prepare(
        `INSERT INTO result_versions (heatId, source, targetId, snapshotId, savedAt)
         VALUES (@heatId, @source, @targetId, @snapshotId, @savedAt)`
      );
      const claimRows = db.prepare("UPDATE official_results SET versionId = ? WHERE heatId = ?");
      heldResults.forEach((held) => {
        claimRows.run(addVersion.run(held).lastInsertRowid, held.heatId);
      });

      const bump = (heatId) =>
        `INSERT INTO heat_versions (heatId, version) SELECT ${heatId}, 1 WHERE ${heatId} IS NOT NULL
           ON CONFLICT(heatId) DO UPDATE SET version = version + 1;`;
      db.exec(`
        DROP VIEW IF EXISTS v_laps;
        DROP VIEW IF EXISTS v_results;
        DROP VIEW IF EXISTS v_corrections;
        ALTER TABLE official_results DROP COLUMN source;
        ALTER TABLE official_results DROP COLUMN targetId;
        ALTER TABLE official_results DROP COLUMN snapshotId;
        ALTER TABLE official_results DROP COLUMN updatedAt;

        CREATE VIEW v_current_versions AS
          SELECT v.* FROM result_versions v
           WHERE v.id = (SELECT MAX(id) FROM result_versions WHERE heatId = v.heatId);
        CREATE VIEW v_official_results AS
          SELECT o.* FROM official_results o JOIN v_current_versions cv ON cv.id = o.versionId;

        CREATE VIEW v_laps AS
          SELECT l.id, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM laps l
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = l.heatId)
          UNION ALL
          SELECT -ol.id, o.pilotId, ol.heatId, ol.lapTime, ol.lapNumber
            FROM official_laps ol
            JOIN v_official_results o ON o.id = ol.resultId
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_results AS
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition AS sourcePosition,
                 r.didNotStart
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = r.heatId)
          UNION ALL
          SELECT -o.id, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position, NULL
            FROM v_official_results o
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_corrections AS
          SELECT c.* FROM lap_corrections c
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = c.heatId);

        CREATE TRIGGER result_versions_version_insert AFTER INSERT ON result_versions
        BEGIN ${bump("NEW.heatId")} END;
        CREATE TRIGGER result_versions_version_delete AFTER DELETE ON result_versions
        BEGIN ${bump("OLD.heatId")} END;
      `);
    },
  },
  {
    version: 45,
    // "Did not start" is part of a heat's result, so it moves onto the result's rows
    // (`official_results.didNotStart`), and marking one saves a new version like any edit.
    // That leaves the lap-correction overlay (migration 22) nothing to do, so it goes.
    //
    // A heat scored from the feed with corrections on it becomes a typed-in version of what
    // they amounted to: the feed's laps with each void, retime, award and DNS applied, saved
    // when its last correction was. The feed's scored count still credits untimed laps to a
    // pilot no correction touched, as the scoring did. Corrections on a heat with an official
    // result never counted, and are dropped.
    up(db) {
      db.exec("ALTER TABLE official_results ADD COLUMN didNotStart INTEGER NOT NULL DEFAULT 0;");

      const corrections = db
        .prepare(
          `SELECT c.* FROM lap_corrections c
            WHERE c.status = 'applied' AND c.supersededBy IS NULL
              AND NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = c.heatId)
            ORDER BY c.heatId, c.id`
        )
        .all();
      const heatIds = [...new Set(corrections.map((c) => c.heatId))];
      const addVersion = db.prepare(
        "INSERT INTO result_versions (heatId, source, savedAt) VALUES (@heatId, 'manual', @savedAt)"
      );
      const addRow = db.prepare(
        `INSERT INTO official_results (heatId, versionId, pilotId, position, scoredLaps, totalTime, bestLap, didNotStart)
         VALUES (@heatId, @versionId, @pilotId, @position, @scoredLaps, @totalTime, @bestLap, @didNotStart)`
      );
      const addLap = db.prepare(
        "INSERT INTO official_laps (resultId, heatId, lapNumber, lapTime) VALUES (@resultId, @heatId, @lapNumber, @lapTime)"
      );

      heatIds.forEach((heatId) => {
        const entries = new Map();
        const entryOf = (pilotId) => {
          if (!entries.has(pilotId)) {
            entries.set(pilotId, { pilotId, position: null, scoredLaps: null, didNotStart: 0, laps: [], corrected: false });
          }
          return entries.get(pilotId);
        };
        db.prepare("SELECT pilotId, scoredLaps, feedPosition, didNotStart FROM results WHERE heatId = ?")
          .all(heatId)
          .forEach((row) => Object.assign(entryOf(row.pilotId), {
            position: row.feedPosition,
            scoredLaps: row.scoredLaps,
            didNotStart: row.didNotStart ? 1 : 0,
          }));
        db.prepare("SELECT pilotId, lapNumber, lapTime FROM laps WHERE heatId = ? ORDER BY lapNumber")
          .all(heatId)
          .forEach((lap) => entryOf(lap.pilotId).laps.push({ lapNumber: lap.lapNumber, lapTime: lap.lapTime }));

        const own = corrections.filter((c) => c.heatId === heatId);
        own.forEach((c) => {
          const entry = entryOf(c.pilotId);
          if (c.action === "dns") {
            entry.didNotStart = 1;
            return;
          }
          entry.corrected = true;
          const lap = entry.laps.find((l) => l.lapNumber === c.lapNumber);
          if (c.action === "void" && lap) entry.laps = entry.laps.filter((l) => l !== lap);
          if (c.action === "retime" && lap) lap.lapTime = c.lapTimeMs / 1000;
          if (c.action === "award") {
            const next = entry.laps.reduce((max, l) => Math.max(max, l.lapNumber), 0) + 1;
            entry.laps.push({ lapNumber: c.lapNumber ?? next, lapTime: Number.isFinite(c.lapTimeMs) ? c.lapTimeMs / 1000 : null });
          }
        });

        const versionId = addVersion.run({ heatId, savedAt: own.at(-1).createdAt }).lastInsertRowid;
        entries.forEach((entry) => {
          if (!entry.corrected) {
            for (let n = entry.laps.length; n < (entry.scoredLaps || 0); n += 1) {
              entry.laps.push({ lapNumber: n + 1, lapTime: null });
            }
          }
          const timed = entry.laps.filter((l) => Number.isFinite(l.lapTime)).map((l) => l.lapTime);
          const resultId = addRow.run({
            heatId,
            versionId,
            pilotId: entry.pilotId,
            position: entry.position,
            scoredLaps: entry.laps.length,
            totalTime: timed.length ? timed.reduce((sum, t) => sum + t, 0) : null,
            bestLap: timed.length ? Math.min(...timed) : null,
            didNotStart: entry.didNotStart,
          }).lastInsertRowid;
          entry.laps.forEach((lap) => addLap.run({ resultId, heatId, ...lap }));
        });
      });

      db.exec(`
        DROP VIEW IF EXISTS v_corrections;
        DROP TABLE lap_corrections;
        DROP VIEW IF EXISTS v_results;
        CREATE VIEW v_results AS
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition AS sourcePosition,
                 r.didNotStart
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = r.heatId)
          UNION ALL
          SELECT -o.id, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position, o.didNotStart
            FROM v_official_results o
           WHERE o.pilotId IS NOT NULL;
      `);
    },
  },
  {
    version: 46,
    // Judging is set per format group (`judging`: advisory or judged; see
    // docs/design/judging-penalties.md), so the event-wide switch goes and "is this event
    // judged" is read off its format. An event that had judging on keeps it: the groups of its
    // current format become advisory, which changes no figure. Without a format there is
    // nowhere to keep it, and judging is off.
    up(db) {
      db.prepare("SELECT id FROM events WHERE judgingEnabled = 1")
        .all()
        .forEach(({ id }) => {
          const current = db
            .prepare("SELECT id, graph FROM format_versions WHERE eventId = ? ORDER BY version DESC LIMIT 1")
            .get(id);
          if (!current) return;
          const graph = JSON.parse(current.graph);
          Object.values(graph.nodes || {}).forEach((n) => {
            if ((n.type === "rankingGroup" || n.type === "nodeGroup") && !n.judging) n.judging = "advisory";
          });
          db.prepare("UPDATE format_versions SET graph = ? WHERE id = ?").run(JSON.stringify(graph), current.id);
        });
      db.exec("ALTER TABLE events DROP COLUMN judgingEnabled;");
    },
  },
  {
    version: 47,
    // Penalties (docs/design/judging-penalties.md). `penalty_types` is an event's list for the
    // head judge to pick from: a name, a kind and an amount (laps or seconds; none for `lap`,
    // a named lap that doesn't count, or `dq`). A penalty is one pilot's in one race, and keeps
    // its own copy of the name, kind and amount, so editing the list never rewrites a decision.
    // `enteredAt` is the race director's tick in advisory mode; `withdrawnAt` undoes it and
    // keeps it on the record. A penalty bumps its heat's version like a lap does (migration 37),
    // since a judged race is scored with it.
    //
    // A flag now records the race it was raised in, which is the race a penalty for it is in.
    up(db) {
      const bump = (heatId) =>
        `INSERT INTO heat_versions (heatId, version) SELECT ${heatId}, 1 WHERE ${heatId} IS NOT NULL
           ON CONFLICT(heatId) DO UPDATE SET version = version + 1;`;
      db.exec(`
        CREATE TABLE penalty_types (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId   INTEGER NOT NULL,
          name      TEXT NOT NULL,
          kind      TEXT NOT NULL CHECK (kind IN ('laps', 'seconds', 'lap', 'dq')),
          amount    INTEGER,
          sortOrder INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );
        CREATE INDEX idx_penalty_types_event ON penalty_types(eventId, sortOrder);

        CREATE TABLE penalties (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          heatId      INTEGER NOT NULL,
          pilotId     INTEGER NOT NULL,
          flagId      INTEGER,
          typeId      INTEGER,
          name        TEXT NOT NULL,
          kind        TEXT NOT NULL CHECK (kind IN ('laps', 'seconds', 'lap', 'dq')),
          amount      INTEGER,
          lapNumber   INTEGER,
          lapTimeMs   INTEGER,
          decidedBy   TEXT,
          decidedAt   TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          enteredAt   TEXT,
          withdrawnAt TEXT,
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE,
          FOREIGN KEY(pilotId) REFERENCES pilots(id),
          FOREIGN KEY(flagId) REFERENCES judging_events(id) ON DELETE SET NULL,
          FOREIGN KEY(typeId) REFERENCES penalty_types(id) ON DELETE SET NULL
        );
        CREATE INDEX idx_penalties_heat ON penalties(heatId);

        CREATE TRIGGER penalties_version_insert AFTER INSERT ON penalties BEGIN ${bump("NEW.heatId")} END;
        CREATE TRIGGER penalties_version_update AFTER UPDATE ON penalties BEGIN ${bump("NEW.heatId")} END;
        CREATE TRIGGER penalties_version_delete AFTER DELETE ON penalties BEGIN ${bump("OLD.heatId")} END;

        ALTER TABLE judging_events ADD COLUMN heatId INTEGER REFERENCES heats(id) ON DELETE SET NULL;
        CREATE INDEX idx_judging_events_heat ON judging_events(heatId);
      `);
    },
  },
  {
    version: 48,
    // Penalties replaced the head judge's lap edits (migration 47), so their columns go. A flag
    // one of them decided reads `upheld`, whether it voided the lap (`invalidated`) or not.
    up(db) {
      db.exec(`
        UPDATE judging_events SET status = 'upheld' WHERE status = 'invalidated';
        ALTER TABLE judging_events DROP COLUMN action;
        ALTER TABLE judging_events DROP COLUMN reasonOverride;
        ALTER TABLE judging_events DROP COLUMN adjustmentsJson;
      `);
    },
  },
  {
    version: 49,
    // Logins (docs/design/logins.md, services/auth.js). One password per level, scrypt-hashed.
    // A session is a random token, kept only as its SHA-256 so a copy of the database signs
    // nobody in; `lastSeenMs` ends it after a long idle. `auth_setup` holds the one-time code
    // that sets the first admin password, hashed like a password.
    up(db) {
      db.exec(`
        CREATE TABLE auth_passwords (
          level TEXT PRIMARY KEY CHECK (level IN ('judge', 'headJudge', 'admin')),
          hash  TEXT NOT NULL,
          setAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
        CREATE TABLE auth_sessions (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          tokenHash  TEXT NOT NULL UNIQUE,
          level      TEXT NOT NULL CHECK (level IN ('judge', 'headJudge', 'admin')),
          name       TEXT NOT NULL,
          createdAt  TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          lastSeenMs INTEGER NOT NULL
        );
        CREATE TABLE auth_setup (
          id        INTEGER PRIMARY KEY CHECK (id = 1),
          codeHash  TEXT NOT NULL,
          createdAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
      `);
    },
  },
  {
    version: 50,
    // The sign-in a flag was raised from (auth_sessions.id), so a judge may withdraw only their
    // own (docs/design/logins.md). Not a foreign key: a session's row goes when it ends, and the
    // flag still says whose it was; AUTOINCREMENT never reuses an id. A flag from before logins
    // has none, so nobody can withdraw it, though the head judge can still reject it.
    up(db) {
      db.exec("ALTER TABLE judging_events ADD COLUMN createdBySessionId INTEGER;");
    },
  },
  {
    version: 51,
    // The event's track map: the points traced round its racing line, in race order from the
    // start/finish gate, as [x, y] fractions of the drawing area; the sector gates placed on it,
    // as points of the same area; and that area's width over its height. One per event. The
    // layout image traced over is a file beside the database (track-layouts/<eventId>.<layoutExt>),
    // only ever shown on the tracing page.
    up(db) {
      db.exec(`
        CREATE TABLE event_tracks (
          eventId    INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
          pointsJson TEXT NOT NULL DEFAULT '[]',
          gatesJson  TEXT NOT NULL DEFAULT '[]',
          aspect     REAL NOT NULL,
          layoutExt  TEXT,
          updatedAt  TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
      `);
    },
  },
  {
    version: 52,
    // A ranking group's `runs` is `repeats`: a round is one pass of the
    // group's heats, and the setting is how many times that repeats. Every saved format version
    // and template is rewritten, so nothing reads the old name.
    up(db) {
      editSavedNodes(db, (n) => {
        if (n.type !== "rankingGroup" || !("runs" in n)) return;
        n.repeats = n.runs;
        delete n.runs;
      });
    },
  },
  {
    version: 53,
    // The track map's sector timers were "gates": a gate is an obstacle on
    // the track, and the timing hardware need not sit at one.
    up(db) {
      db.exec("ALTER TABLE event_tracks RENAME COLUMN gatesJson TO sectorTimersJson;");
    },
  },
  {
    version: 54,
    // A bracket node group can be single elimination (docs/design/format-graph.md), so every
    // saved one says which it is: each was built as double elimination, without a small final.
    up(db) {
      editSavedNodes(db, (n) => {
        if (n.type === "nodeGroup") Object.assign(n, { doubleElimination: true, smallFinal: false });
      });
    },
  },
  {
    version: 55,
    // The race commentary's log (docs/design/race-commentary-log.md): a sentence per line, kept
    // with its event. A historic record: lines are never edited, a correction is a new line. The
    // moment's values are kept beside the text, so the log can be written again with a better
    // library or in another language. `atMs` is the server's clock.
    up(db) {
      db.exec(`
        CREATE TABLE commentary_lines (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId    INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          heatId     INTEGER REFERENCES heats(id) ON DELETE SET NULL,
          atMs       INTEGER NOT NULL,
          kind       TEXT NOT NULL,
          text       TEXT NOT NULL,
          valuesJson TEXT NOT NULL
        );
        CREATE INDEX idx_commentary_lines_event_heat ON commentary_lines(eventId, heatId);
      `);
    },
  },
  {
    version: 56,
    // Each commentary line as it is said, for the speech feed (docs/design/speech-feed.md):
    // the line's template filled again with the language's spoken formats. A line written before
    // has its text as its spoken words.
    up(db) {
      db.exec(`
        ALTER TABLE commentary_lines ADD COLUMN spoken TEXT NOT NULL DEFAULT '';
        UPDATE commentary_lines SET spoken = text;
      `);
    },
  },
  {
    version: 57,
    // "Say it as": how the commentary voice says a pilot's name, spelled as it sounds ("Super
    // Nova" for "SuPeRNoVa"). Null says the name as written.
    up(db) {
      db.exec("ALTER TABLE pilots ADD COLUMN spokenName TEXT;");
    },
  },
  {
    version: 58,
    // Aliases waiting on review for a nickname a pilot already has. Nothing could resolve them,
    // as the feed matches that pilot directly; saving a pilot now clears them as it goes.
    up(db) {
      const remove = db.prepare("DELETE FROM pilot_aliases WHERE needsReview = 1 AND normalizedNickname = ?");
      db.prepare("SELECT nickname FROM pilots")
        .all()
        .map((pilot) => normalizeToken(pilot.nickname))
        .filter(Boolean)
        .forEach((nickname) => remove.run(nickname));
    },
  },
  {
    version: 59,
    // "Say it as" for the event's own words, which the commentary's welcome reads out. Null says
    // the word as written.
    up(db) {
      db.exec(`
        ALTER TABLE events ADD COLUMN spokenName TEXT;
        ALTER TABLE events ADD COLUMN spokenOrganiser TEXT;
        ALTER TABLE events ADD COLUMN spokenLocation TEXT;
      `);
    },
  },
  {
    version: 60,
    // The Format page's words carried into its data (the 1 Nov name review): a heat
    // generator is a draw, its pattern its seeding, a Merged ranking a Pooled one, and a bracket's
    // laps its race distance. A lock made by hand was "confirmed"; the CHECK needs a table rebuild.
    up(db) {
      const TITLES = [[/^Heat generator/, "Draw"], [/^Merged ranking/, "Pooled ranking"]];
      editSavedNodes(db, (n) => {
        if (n.type === "heatGenerator") {
          n.type = "draw";
          n.seeding = n.pattern;
          delete n.pattern;
        } else if (n.type === "merged") {
          n.type = "pooled";
        } else if (n.type === "nodeGroup") {
          n.raceDistance = n.laps;
          delete n.laps;
        }
        TITLES.forEach(([from, to]) => {
          if (typeof n.title === "string") n.title = n.title.replace(from, to);
        });
      });
      db.exec(`
        CREATE TABLE lineup_locks_new (
          eventId       INTEGER NOT NULL,
          nodeId        TEXT NOT NULL,
          lineupIndex   INTEGER NOT NULL,
          pilotIds      TEXT NOT NULL,
          reason        TEXT NOT NULL CHECK (reason IN ('hand', 'raced')),
          keptSignature TEXT,
          lockedAt      TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          PRIMARY KEY(eventId, nodeId, lineupIndex),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );
        INSERT INTO lineup_locks_new (eventId, nodeId, lineupIndex, pilotIds, reason, keptSignature, lockedAt)
          SELECT eventId, nodeId, lineupIndex, pilotIds, CASE reason WHEN 'confirmed' THEN 'hand' ELSE reason END, keptSignature, lockedAt
          FROM lineup_locks;
        DROP TABLE lineup_locks;
        ALTER TABLE lineup_locks_new RENAME TO lineup_locks;
      `);
    },
  },
  {
    version: 61,
    // A Standings node named a draw and read the ranking going into it. The ranking is now wired
    // straight in. A draw inside a bracket reads through its Group Input, which a Standings node
    // outside it can't wire to, so that one takes what feeds the bracket.
    up(db) {
      editSavedNodes(db, (n, graph) => {
        if (n.type !== "standings" || !("seedFrom" in n)) return;
        const draw = graph.nodes[n.seedFrom];
        let ref = draw?.ins?.in?.[0];
        if (ref && (draw.parent || null) !== (n.parent || null)) ref = graph.nodes[draw.parent]?.ins?.in?.[0];
        if (ref) n.ins = { ...n.ins, qualifying: [ref] };
        delete n.seedFrom;
      });
    },
  },
  {
    version: 62,
    // A "row" reads as one pilot's result, which these never were. A Standings node's are tiers,
    // levels of places, and its inputs t0, t1. Those of Combined points and a Pooled ranking are
    // the rankings they read, and keep their inputs r0, r1.
    up(db) {
      const names = { standings: ["tiers", "Tier"], points: ["rankings", "Ranking"], pooled: ["rankings", "Ranking"] };
      editSavedNodes(db, (n) => {
        if (!names[n.type] || !n.rows) return;
        const [field, word] = names[n.type];
        n[field] = n.rows.map((item) => ({ ...item, label: String(item.label).replace(/^Row (\d+)$/, `${word} $1`) }));
        delete n.rows;
        if (n.type === "standings" && n.ins) {
          n.ins = Object.fromEntries(Object.entries(n.ins).map(([key, refs]) => [key.replace(/^r(\d+)$/, "t$1"), refs]));
        }
      });
    },
  },
  {
    version: 63,
    // A session holds ranking groups, brackets and draws (docs/design/format-graph.md). Anything
    // else stays in the format, out of the session.
    up(db) {
      const held = new Set(["rankingGroup", "nodeGroup", "draw"]);
      editSavedGraphs(db, (graph) => {
        (graph.frames || []).forEach((f) => {
          f.nodes = (f.nodes || []).filter((id) => !graph.nodes[id] || held.has(graph.nodes[id].type));
        });
      });
    },
  },
  {
    version: 64,
    // Whether the background check reads this event's results site, set on the event beside
    // its results URL. It replaces the global `resultScrapeEnabled` setting, which no page
    // could change. Off by default: it fetches from somebody else's server.
    up(db) {
      db.exec("ALTER TABLE events ADD COLUMN checkResultsSite INTEGER NOT NULL DEFAULT 0");
    },
  },
  {
    version: 65,
    // Saved results and results-site pages belong to a slot of the format, not to a race
    // (docs/design/slot-races.md). A race keeps only the feed's record; a
    // slot holds its versions (typed in, imported, or the feed chosen again) and its site page,
    // and they stay with the slot when a race moves out of it. Every version and bound page was
    // on a race filling a slot when this was written; any that isn't has no slot to go to, and
    // goes with its rows. The tables are rebuilt because SQLite can't drop a column that is a
    // foreign key; ids are kept.
    //
    // `slot_versions` counts changes to a slot's saved results, as `heat_versions` counts a
    // race's, so the format engine can keep a scored slot until either changes.
    up(db) {
      db.exec(`
        DROP VIEW IF EXISTS v_results;
        DROP VIEW IF EXISTS v_laps;
        DROP VIEW IF EXISTS v_official_results;
        DROP VIEW IF EXISTS v_current_versions;
        DROP TRIGGER IF EXISTS result_versions_version_insert;
        DROP TRIGGER IF EXISTS result_versions_version_delete;
        DROP TRIGGER IF EXISTS official_results_version_insert;
        DROP TRIGGER IF EXISTS official_results_version_update;
        DROP TRIGGER IF EXISTS official_results_version_delete;
        DROP TRIGGER IF EXISTS official_laps_version_insert;
        DROP TRIGGER IF EXISTS official_laps_version_update;
        DROP TRIGGER IF EXISTS official_laps_version_delete;

        CREATE TABLE result_versions_new (
          id           INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId      INTEGER NOT NULL,
          slotKey      TEXT NOT NULL,
          source       TEXT NOT NULL CHECK (source IN ('manual', 'scrape', 'feed')),
          targetId     INTEGER,
          snapshotId   INTEGER,
          restoredFrom INTEGER,
          savedAt      TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );
        INSERT INTO result_versions_new (id, eventId, slotKey, source, targetId, snapshotId, restoredFrom, savedAt)
          SELECT v.id, s.eventId, s.slotKey, v.source, v.targetId, v.snapshotId, v.restoredFrom, v.savedAt
            FROM result_versions v JOIN slots s ON s.heatId = v.heatId;

        CREATE TABLE official_results_new (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          versionId   INTEGER NOT NULL,
          pilotId     INTEGER,
          driverName  TEXT,
          carNumber   TEXT,
          position    INTEGER,
          scoredLaps  INTEGER,
          totalTime   REAL,
          bestLap     REAL,
          didNotStart INTEGER NOT NULL DEFAULT 0,
          FOREIGN KEY(versionId) REFERENCES result_versions(id) ON DELETE CASCADE,
          FOREIGN KEY(pilotId) REFERENCES pilots(id) ON DELETE SET NULL
        );
        INSERT INTO official_results_new (id, versionId, pilotId, driverName, carNumber, position, scoredLaps, totalTime, bestLap, didNotStart)
          SELECT id, versionId, pilotId, driverName, carNumber, position, scoredLaps, totalTime, bestLap, didNotStart
            FROM official_results WHERE versionId IN (SELECT id FROM result_versions_new);

        CREATE TABLE official_laps_new (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          resultId  INTEGER NOT NULL,
          lapNumber INTEGER NOT NULL,
          lapTime   REAL,
          FOREIGN KEY(resultId) REFERENCES official_results(id) ON DELETE CASCADE
        );
        INSERT INTO official_laps_new (id, resultId, lapNumber, lapTime)
          SELECT id, resultId, lapNumber, lapTime FROM official_laps WHERE resultId IN (SELECT id FROM official_results_new);

        CREATE TABLE scrape_targets_new (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId       INTEGER NOT NULL,
          url           TEXT NOT NULL,
          kind          TEXT NOT NULL,
          label         TEXT,
          roundName     TEXT,
          raceNumber    INTEGER,
          className     TEXT,
          heatNumber    INTEGER,
          heatCount     INTEGER,
          completedAtText TEXT,
          slotKey       TEXT,
          matchedBy     TEXT,
          etag          TEXT,
          lastModified  TEXT,
          lastHash      TEXT,
          lastFetchedAt TEXT,
          lastStatus    TEXT,
          discoveredFrom TEXT,
          lastCheckedAt TEXT,
          createdAt     TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          UNIQUE(eventId, url),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );
        INSERT INTO scrape_targets_new (id, eventId, url, kind, label, roundName, raceNumber, className, heatNumber, heatCount,
                                        completedAtText, slotKey, matchedBy, etag, lastModified, lastHash, lastFetchedAt,
                                        lastStatus, discoveredFrom, lastCheckedAt, createdAt)
          SELECT t.id, t.eventId, t.url, t.kind, t.label, t.roundName, t.raceNumber, t.className, t.heatNumber, t.heatCount,
                 t.completedAtText, s.slotKey, CASE WHEN s.slotKey IS NULL THEN NULL ELSE t.matchedBy END, t.etag,
                 t.lastModified, t.lastHash, t.lastFetchedAt, t.lastStatus, t.discoveredFrom, t.lastCheckedAt, t.createdAt
            FROM scrape_targets t LEFT JOIN slots s ON s.heatId = t.heatId;

        DROP TABLE official_laps;
        DROP TABLE official_results;
        DROP TABLE result_versions;
        DROP TABLE scrape_targets;
        ALTER TABLE result_versions_new RENAME TO result_versions;
        ALTER TABLE official_results_new RENAME TO official_results;
        ALTER TABLE official_laps_new RENAME TO official_laps;
        ALTER TABLE scrape_targets_new RENAME TO scrape_targets;

        CREATE INDEX idx_result_versions_slot ON result_versions(eventId, slotKey, id);
        CREATE INDEX idx_official_results_version ON official_results(versionId);
        CREATE INDEX idx_official_results_pilot ON official_results(pilotId);
        CREATE INDEX idx_official_laps_result ON official_laps(resultId);
        CREATE INDEX idx_scrape_targets_event ON scrape_targets(eventId, kind);
        CREATE INDEX idx_scrape_targets_slot ON scrape_targets(eventId, slotKey);

        CREATE TABLE slot_versions (
          eventId INTEGER NOT NULL,
          slotKey TEXT NOT NULL,
          version INTEGER NOT NULL,
          PRIMARY KEY(eventId, slotKey)
        );
        -- WHERE true: an upsert from a SELECT needs a WHERE to parse.
        CREATE TRIGGER result_versions_slot_insert AFTER INSERT ON result_versions BEGIN
          INSERT INTO slot_versions (eventId, slotKey, version) SELECT NEW.eventId, NEW.slotKey, 1 WHERE true
            ON CONFLICT(eventId, slotKey) DO UPDATE SET version = version + 1;
        END;
        CREATE TRIGGER result_versions_slot_delete AFTER DELETE ON result_versions BEGIN
          INSERT INTO slot_versions (eventId, slotKey, version) SELECT OLD.eventId, OLD.slotKey, 1 WHERE true
            ON CONFLICT(eventId, slotKey) DO UPDATE SET version = version + 1;
        END;
        -- A row relinked to a pilot after an alias was added changes what the slot scores.
        CREATE TRIGGER official_results_slot_update AFTER UPDATE ON official_results BEGIN
          INSERT INTO slot_versions (eventId, slotKey, version)
            SELECT eventId, slotKey, 1 FROM result_versions WHERE id = NEW.versionId
            ON CONFLICT(eventId, slotKey) DO UPDATE SET version = version + 1;
        END;

        CREATE VIEW v_current_versions AS
          SELECT v.* FROM result_versions v
           WHERE v.id = (SELECT MAX(id) FROM result_versions WHERE eventId = v.eventId AND slotKey = v.slotKey);
        -- A slot's counting saved rows, with the race filling the slot: a slot without a race
        -- counts nothing yet (step 3c changes that).
        CREATE VIEW v_official_results AS
          SELECT o.*, s.heatId, cv.eventId, cv.slotKey
            FROM official_results o
            JOIN v_current_versions cv ON cv.id = o.versionId
            JOIN slots s ON s.eventId = cv.eventId AND s.slotKey = cv.slotKey;
        CREATE VIEW v_laps AS
          SELECT l.id, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM laps l
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = l.heatId)
          UNION ALL
          SELECT -ol.id, o.pilotId, o.heatId, ol.lapTime, ol.lapNumber
            FROM official_laps ol
            JOIN v_official_results o ON o.id = ol.resultId
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_results AS
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition AS sourcePosition,
                 r.didNotStart
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = r.heatId)
          UNION ALL
          SELECT -o.id, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position, o.didNotStart
            FROM v_official_results o
           WHERE o.pilotId IS NOT NULL;
      `);
    },
  },
  {
    version: 66,
    // What counts is a slot's (docs/design/slot-races.md). `v_slot_results`
    // and `v_slot_laps` give each slot's counting rows: its newest saved version's, else its
    // race's feed record. Event figures read these, so a race in no slot counts for nothing.
    // `v_results` and `v_laps` still answer what a race shows, now built on the slot views: its
    // slot's counting rows when it fills one, else its feed record.
    up(db) {
      db.exec(`
        DROP VIEW IF EXISTS v_results;
        DROP VIEW IF EXISTS v_laps;
        CREATE VIEW v_slot_laps AS
          SELECT l.id, s.eventId, s.slotKey, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM slots s
            JOIN laps l ON l.heatId = s.heatId
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.eventId = s.eventId AND o.slotKey = s.slotKey)
          UNION ALL
          SELECT -ol.id, o.eventId, o.slotKey, o.pilotId, o.heatId, ol.lapTime, ol.lapNumber
            FROM official_laps ol
            JOIN v_official_results o ON o.id = ol.resultId
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_slot_results AS
          SELECT r.id, s.eventId, s.slotKey, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps,
                 r.feedPosition AS sourcePosition, r.didNotStart
            FROM slots s
            JOIN results r ON r.heatId = s.heatId
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.eventId = s.eventId AND o.slotKey = s.slotKey)
          UNION ALL
          SELECT -o.id, o.eventId, o.slotKey, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position,
                 o.didNotStart
            FROM v_official_results o
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_laps AS
          SELECT id, pilotId, heatId, lapTime, lapNumber FROM v_slot_laps
          UNION ALL
          SELECT l.id, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM laps l
           WHERE NOT EXISTS (SELECT 1 FROM slots s WHERE s.heatId = l.heatId);
        CREATE VIEW v_results AS
          SELECT id, pilotId, heatId, totalTime, bestLap, scoredLaps, sourcePosition, didNotStart FROM v_slot_results
          UNION ALL
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition, r.didNotStart
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM slots s WHERE s.heatId = r.heatId);
      `);
    },
  },
  {
    version: 67,
    // A slot's saved result needs no race (docs/design/slot-races.md), so
    // `v_official_results` reaches the slot's race, when it has one, by a LEFT JOIN, and the
    // race views keep to races. The races importing made only to hold a site result
    // (`heats.source = 'scrape'`) go; their slots keep their versions and pages. What they held
    // was an older import's copy of the same site result (checked on the 9 Nov database: the
    // same laps, or none). Foreign keys are off while migrations run, so nothing cascades: every
    // table naming a race, and `lap_sectors` under its laps, is cleared by hand.
    up(db) {
      const races = "SELECT id FROM heats WHERE source = 'scrape'";
      db.exec(`
        DELETE FROM lap_sectors WHERE lapId IN (SELECT id FROM laps WHERE heatId IN (${races}));
        DELETE FROM laps WHERE heatId IN (${races});
        DELETE FROM results WHERE heatId IN (${races});
        DELETE FROM speed_traps WHERE heatId IN (${races});
        DELETE FROM pit_stops WHERE heatId IN (${races});
        DELETE FROM feed_lap_changes WHERE heatId IN (${races});
        DELETE FROM penalties WHERE heatId IN (${races});
        DELETE FROM slots WHERE heatId IN (${races});
        DELETE FROM heat_versions WHERE heatId IN (${races});
        UPDATE judging_events SET heatId = NULL WHERE heatId IN (${races});
        UPDATE commentary_lines SET heatId = NULL WHERE heatId IN (${races});
        DELETE FROM heats WHERE source = 'scrape';

        DROP VIEW IF EXISTS v_results;
        DROP VIEW IF EXISTS v_laps;
        DROP VIEW IF EXISTS v_slot_results;
        DROP VIEW IF EXISTS v_slot_laps;
        DROP VIEW IF EXISTS v_official_results;
        CREATE VIEW v_official_results AS
          SELECT o.*, s.heatId, cv.eventId, cv.slotKey
            FROM official_results o
            JOIN v_current_versions cv ON cv.id = o.versionId
            LEFT JOIN slots s ON s.eventId = cv.eventId AND s.slotKey = cv.slotKey;
        CREATE VIEW v_slot_laps AS
          SELECT l.id, s.eventId, s.slotKey, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM slots s
            JOIN laps l ON l.heatId = s.heatId
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.eventId = s.eventId AND o.slotKey = s.slotKey)
          UNION ALL
          SELECT -ol.id, o.eventId, o.slotKey, o.pilotId, o.heatId, ol.lapTime, ol.lapNumber
            FROM official_laps ol
            JOIN v_official_results o ON o.id = ol.resultId
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_slot_results AS
          SELECT r.id, s.eventId, s.slotKey, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps,
                 r.feedPosition AS sourcePosition, r.didNotStart
            FROM slots s
            JOIN results r ON r.heatId = s.heatId
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.eventId = s.eventId AND o.slotKey = s.slotKey)
          UNION ALL
          SELECT -o.id, o.eventId, o.slotKey, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position,
                 o.didNotStart
            FROM v_official_results o
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_laps AS
          SELECT id, pilotId, heatId, lapTime, lapNumber FROM v_slot_laps WHERE heatId IS NOT NULL
          UNION ALL
          SELECT l.id, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM laps l
           WHERE NOT EXISTS (SELECT 1 FROM slots s WHERE s.heatId = l.heatId);
        CREATE VIEW v_results AS
          SELECT id, pilotId, heatId, totalTime, bestLap, scoredLaps, sourcePosition, didNotStart
            FROM v_slot_results WHERE heatId IS NOT NULL
          UNION ALL
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition, r.didNotStart
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM slots s WHERE s.heatId = r.heatId);
      `);
    },
  },
  {
    version: 68,
    // The timing feed's own text for a sector's time, kept beside the time and never read: the
    // overlays format our figures themselves (docs/normalized-schema.md, "Sources and the race frame").
    up(db) {
      db.exec("ALTER TABLE lap_sectors DROP COLUMN display;");
    },
  },
  {
    version: 69,
    // How race control runs a group's races (formatEngine/raceRules.js): every ranking group and
    // bracket gets a new group's, as decided on 16 Nov. Written out rather than imported, so the
    // migration still does what it did if a new group's change.
    up(db) {
      editSavedNodes(db, (n) => {
        if (n.type !== "rankingGroup" && n.type !== "nodeGroup") return;
        Object.assign(n, { timeLimitSeconds: null, windowSeconds: 30, minLapSeconds: 3, countdown: "random" });
      });
    },
  },
  {
    version: 70,
    // Race control gives each seat a channel: every saved ranking group and bracket
    // gets the standard set for its most seats, Raceband 1, 3, 6 and 8 for four or fewer, IMD6 for
    // five or six, the whole of Raceband beyond. A bracket's races take the bracket's, which have
    // four seats or fewer. Written out rather than imported, as migration 69's are.
    up(db) {
      const sets = [
        [4, [5658, 5732, 5843, 5917]],
        [6, [5658, 5695, 5760, 5800, 5880, 5917]],
        [Infinity, [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917]],
      ];
      const forSeats = (seats) => [...sets.find(([most]) => seats <= most)[1]];
      editSavedNodes(db, (n, graph) => {
        if (n.type === "nodeGroup" || (n.type === "rankingGroup" && graph.nodes[n.parent]?.type === "nodeGroup")) n.channelsMhz = forSeats(4);
        else if (n.type === "rankingGroup") n.channelsMhz = forSeats(Math.max(0, ...(n.lineups || []).map((lu) => Number(lu.seats) || 0)));
      });
    },
  },
  {
    version: 71,
    // The race log a race race control ran is in, a file in the race-logs folder beside the
    // database (docs/design/race-log.md), so a change after the race can re-score it. Null for a
    // race any other source recorded.
    up(db) {
      db.exec("ALTER TABLE heats ADD COLUMN raceLog TEXT;");
    },
  },
  {
    version: 72,
    // Whether race control checks each pilot is seen on their channel before the start, set on
    // the event. Off by default: a LapRF barely sees pads at an outdoor event's 20
    // to 30 metres, and at a whoop event's 2 metres one drone's bleed onto another timer slot is as
    // big as another's weakest rise (docs/design/race-control.md).
    up(db) {
      db.exec("ALTER TABLE events ADD COLUMN checkPads INTEGER NOT NULL DEFAULT 0");
    },
  },
  {
    version: 73,
    // An event's logo, drawn in the overlays' title block and in a pilot grid's empty cells, and
    // its sponsors, the row along the overlays' foot in `position` order (per event,
    // uploaded on the Events page's Images view, in place of files fixed in the code). Each image is a PNG
    // beside the database (event-logos/<eventId>.png, sponsor-logos/<id>.png); its natural size is
    // read from the file when it is stored, so a layout sized from it can't drift from the image.
    up(db) {
      db.exec(`
        CREATE TABLE event_logos (
          eventId   INTEGER PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
          width     INTEGER NOT NULL,
          height    INTEGER NOT NULL,
          updatedAt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
        CREATE TABLE event_sponsors (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          name      TEXT NOT NULL,
          position  INTEGER NOT NULL,
          width     INTEGER NOT NULL,
          height    INTEGER NOT NULL,
          updatedAt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
        CREATE INDEX idx_event_sponsors_event ON event_sponsors (eventId, position);
      `);
    },
  },
  {
    version: 74,
    // Reading the published results site is gone: its pages and their readings, an event's
    // address and switch for it, and a result's link to the page it was imported from. The
    // results it imported stay, as typed in. `source` keeps 'scrape' in its CHECK, as changing
    // that means rebuilding the table, but nothing writes it now.
    up(db) {
      db.exec(`
        UPDATE result_versions SET source = 'manual' WHERE source = 'scrape';
        ALTER TABLE result_versions DROP COLUMN targetId;
        ALTER TABLE result_versions DROP COLUMN snapshotId;
        DROP TABLE result_snapshots;
        DROP TABLE scrape_targets;
        ALTER TABLE events DROP COLUMN resultsUrl;
        ALTER TABLE events DROP COLUMN checkResultsSite;
      `);
    },
  },
  {
    version: 75,
    // Deleting a race now takes its `heat_versions` row (migration 37 has no foreign key to do
    // it); this clears the rows earlier deletes left behind.
    up(db) {
      db.exec("DELETE FROM heat_versions WHERE heatId NOT IN (SELECT id FROM heats)");
    },
  },
  {
    version: 76,
    // The built-in overlay theme an event uses, with its overlay CSS laid over it. No CHECK on
    // the key, so a new theme needs no table rebuild; raceStore.updateEvent refuses an unknown one.
    up(db) {
      db.exec("ALTER TABLE events ADD COLUMN overlayTheme TEXT NOT NULL DEFAULT 'default'");
    },
  },
  {
    version: 77,
    // The theme values an event picks on its Colours view, laid over its theme: a JSON object
    // of token to value, checked by raceStore.updateEvent.
    up(db) {
      db.exec("ALTER TABLE events ADD COLUMN overlayThemeValues TEXT NOT NULL DEFAULT '{}'");
    },
  },
  {
    version: 78,
    // When the event's own scene picture was last stored, null with none: the overlays then draw
    // the theme's. The JPEG itself is a file beside the database (routes/branding.js).
    up(db) {
      db.exec("ALTER TABLE events ADD COLUMN sceneImageUpdatedAt TEXT");
    },
  },
  {
    version: 79,
    // A slot keeps its races and a race keeps its result (docs/design/slot-races.md): `slots`
    // becomes `slot_races`, a row per race, and saved results move off slots onto races, a slot
    // with none getting a typed-in race to hold them (raceForEachSlotResult).
    up(db) {
      db.exec(`
        DROP VIEW IF EXISTS v_results;
        DROP VIEW IF EXISTS v_laps;
        DROP VIEW IF EXISTS v_slot_results;
        DROP VIEW IF EXISTS v_slot_laps;
        DROP VIEW IF EXISTS v_official_results;
        DROP VIEW IF EXISTS v_current_versions;
        DROP TRIGGER IF EXISTS result_versions_slot_insert;
        DROP TRIGGER IF EXISTS result_versions_slot_delete;
        DROP TRIGGER IF EXISTS official_results_slot_update;
        DROP TABLE slot_versions;

        CREATE TABLE slot_races (
          heatId       INTEGER PRIMARY KEY,
          eventId      INTEGER NOT NULL,
          slotKey      TEXT NOT NULL,
          seq          INTEGER,
          countsByHand INTEGER NOT NULL DEFAULT 0,
          filledAt     TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(heatId) REFERENCES heats(id) ON DELETE CASCADE,
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );
        INSERT INTO slot_races (heatId, eventId, slotKey, seq, filledAt)
          SELECT heatId, eventId, slotKey, seq, filledAt FROM slots;
        DROP TABLE slots;
        CREATE INDEX idx_slot_races_slot ON slot_races(eventId, slotKey);
        CREATE UNIQUE INDEX idx_slot_races_pick ON slot_races(eventId, slotKey) WHERE countsByHand = 1;
      `);

      keyResultVersionsByRace(db, raceForEachSlotResult(db));
      tidyTypedInRaces(db);

      db.exec(`
        CREATE VIEW v_current_versions AS
          SELECT v.* FROM result_versions v
           WHERE v.id = (SELECT MAX(id) FROM result_versions WHERE heatId = v.heatId);
        CREATE VIEW v_official_results AS
          SELECT o.*, cv.heatId FROM official_results o JOIN v_current_versions cv ON cv.id = o.versionId;
        -- What a race shows: its current version's rows, else (none, or a switch back to the
        -- feed, which has no rows) its own record.
        CREATE VIEW v_laps AS
          SELECT l.id, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM laps l
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = l.heatId)
          UNION ALL
          SELECT -ol.id, o.pilotId, o.heatId, ol.lapTime, ol.lapNumber
            FROM official_laps ol
            JOIN v_official_results o ON o.id = ol.resultId
           WHERE o.pilotId IS NOT NULL;
        CREATE VIEW v_results AS
          SELECT r.id, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.feedPosition AS sourcePosition,
                 r.didNotStart
            FROM results r
           WHERE NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = r.heatId)
          UNION ALL
          SELECT -o.id, o.pilotId, o.heatId, o.totalTime, o.bestLap, o.scoredLaps, o.position, o.didNotStart
            FROM v_official_results o
           WHERE o.pilotId IS NOT NULL;
        -- Each slot's counting race: the race picked by hand, else its newest.
        CREATE VIEW v_counting_races AS
          SELECT sr.eventId, sr.slotKey, sr.heatId
            FROM slot_races sr
           WHERE sr.heatId = COALESCE(
                   (SELECT p.heatId FROM slot_races p WHERE p.eventId = sr.eventId AND p.slotKey = sr.slotKey AND p.countsByHand = 1),
                   (SELECT MAX(n.heatId) FROM slot_races n WHERE n.eventId = sr.eventId AND n.slotKey = sr.slotKey));
        CREATE VIEW v_slot_laps AS
          SELECT l.id, c.eventId, c.slotKey, l.pilotId, l.heatId, l.lapTime, l.lapNumber
            FROM v_counting_races c JOIN v_laps l ON l.heatId = c.heatId;
        CREATE VIEW v_slot_results AS
          SELECT r.id, c.eventId, c.slotKey, r.pilotId, r.heatId, r.totalTime, r.bestLap, r.scoredLaps, r.sourcePosition,
                 r.didNotStart
            FROM v_counting_races c JOIN v_results r ON r.heatId = c.heatId;
      `);
    },
  },
  {
    version: 80,
    // A format check dismissed by hand, against what it was about (`subject`, a slot) in the
    // state it was dismissed at, so it comes back when that changes (formatEngine/checks.js).
    up(db) {
      db.exec(`
        CREATE TABLE check_dismissals (
          eventId     INTEGER NOT NULL,
          code        TEXT NOT NULL,
          subject     TEXT NOT NULL,
          state       TEXT NOT NULL,
          dismissedAt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          PRIMARY KEY (eventId, code, subject),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );
      `);
    },
  },
  {
    version: 81,
    // `heats.label` holds only the label the timing system sent, as raceNames.js names every race
    // from it: the " (run N)" a re-run was given goes, matched to its own run number so a label
    // sent with such words stays; race control's labels go, its line-ups' names, as its races
    // are named by their slots; and an empty label is none. An older stand-in (a class name,
    // "Heat N") can't be told from a label sent, and stays.
    up(db) {
      const strip = db.prepare("UPDATE heats SET label = @label WHERE id = @id");
      db.prepare("SELECT id, label, runNumber FROM heats WHERE runNumber > 1 AND label LIKE '% (run %)'")
        .all()
        .forEach((row) => {
          const suffix = ` (run ${row.runNumber})`;
          if (row.label.endsWith(suffix)) strip.run({ id: row.id, label: row.label.slice(0, -suffix.length) });
        });
      db.exec("UPDATE heats SET label = NULL WHERE raceLog IS NOT NULL OR label = ''");
    },
  },
  {
    version: 82,
    // Not a race: a race kept on record that nothing lists, scores or learns from, such as test
    // laps the timing system recorded during setup (docs/design/slot-races.md).
    up(db) {
      db.exec("ALTER TABLE heats ADD COLUMN notARace INTEGER NOT NULL DEFAULT 0");
    },
  },
  {
    version: 83,
    // The channels, minimum lap and countdown are set once on the event; null channels are the
    // standard ones for each race's seats. A ranking group or bracket with the values every new one
    // was given takes the event's (null); one with any other keeps it as its own, so no race
    // changes. The standard sets are written out rather than imported, as migration 70's are.
    up(db) {
      db.exec(`
        ALTER TABLE events ADD COLUMN channelsMhz TEXT;
        ALTER TABLE events ADD COLUMN minLapSeconds REAL NOT NULL DEFAULT 3;
        ALTER TABLE events ADD COLUMN countdown TEXT NOT NULL DEFAULT 'random';
      `);
      const sets = [
        [4, [5658, 5732, 5843, 5917]],
        [6, [5658, 5695, 5760, 5800, 5880, 5917]],
        [Infinity, [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917]],
      ];
      editSavedGraphs(db, (graph) => {
        const nodes = Object.values(graph.nodes || {});
        const ownerOf = (n) => (graph.nodes[n.parent] ? n.parent : n.id);
        const seatsOf = (n) => nodes.filter((m) => m.type === "rankingGroup" && ownerOf(m) === ownerOf(n)).flatMap((m) => (m.lineups || []).map((lu) => lu.seats));
        nodes
          .filter((n) => n.type === "rankingGroup" || n.type === "nodeGroup")
          .forEach((n) => {
            const standard = sets.find(([most]) => Math.max(0, ...seatsOf(n)) <= most)[1];
            if (JSON.stringify(n.channelsMhz) === JSON.stringify(standard)) n.channelsMhz = null;
            if (n.minLapSeconds === 3) n.minLapSeconds = null;
            if (n.countdown === "random") n.countdown = null;
          });
      });
    },
  },
  {
    version: 84,
    // The channels given out to a line-up's pilots, kept once it locks (docs/design/channels.md).
    // Until now seat n flew the nth channel, so the line-ups locked already keep those. The standard
    // sets are written out rather than imported, as migration 70's are.
    up(db) {
      db.exec(`
        CREATE TABLE lineup_channels (
          eventId      INTEGER NOT NULL,
          nodeId       TEXT NOT NULL,
          lineupIndex  INTEGER NOT NULL,
          pilotId      INTEGER NOT NULL,
          frequencyMhz REAL NOT NULL,
          PRIMARY KEY(eventId, nodeId, lineupIndex, pilotId),
          FOREIGN KEY(eventId) REFERENCES events(id) ON DELETE CASCADE
        );
      `);
      const sets = [
        [4, [5658, 5732, 5843, 5917]],
        [6, [5658, 5695, 5760, 5800, 5880, 5917]],
        [Infinity, [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917]],
      ];
      const channelsOf = (graph, group, eventChannels) => {
        const ownerOf = (n) => (graph.nodes[n.parent] ? n.parent : n.id);
        const alike = Object.values(graph.nodes).filter((n) => n.type === "rankingGroup" && ownerOf(n) === ownerOf(group));
        const seats = Math.max(0, ...alike.flatMap((n) => n.lineups.map((lu) => lu.seats)));
        return group.channelsMhz ?? eventChannels ?? sets.find(([most]) => seats <= most)[1];
      };
      const insert = db.prepare("INSERT OR IGNORE INTO lineup_channels (eventId, nodeId, lineupIndex, pilotId, frequencyMhz) VALUES (?, ?, ?, ?, ?)");
      db.prepare(
        `SELECT l.eventId, l.nodeId, l.lineupIndex, l.pilotIds, e.channelsMhz, f.graph
           FROM lineup_locks l
           JOIN events e ON e.id = l.eventId
           JOIN format_versions f ON f.eventId = l.eventId AND f.version = (SELECT MAX(version) FROM format_versions WHERE eventId = l.eventId)`
      )
        .all()
        .forEach(({ eventId, nodeId, lineupIndex, pilotIds, channelsMhz, graph: saved }) => {
          const graph = JSON.parse(saved);
          const group = graph.nodes[nodeId];
          if (group?.type !== "rankingGroup") return;
          const channels = channelsOf(graph, group, JSON.parse(channelsMhz));
          JSON.parse(pilotIds).forEach((pilotId, i) => channels[i] !== undefined && insert.run(eventId, nodeId, lineupIndex, pilotId, channels[i]));
        });
    },
  },
  {
    version: 85,
    // Locking a session's results (docs/design/scoring-again.md): a row for each lock and unlock,
    // with who and when, the newest saying how the session stands.
    up(db) {
      db.exec(`
        CREATE TABLE results_locks (
          id        INTEGER PRIMARY KEY AUTOINCREMENT,
          sessionId INTEGER NOT NULL,
          locked    INTEGER NOT NULL,
          changedBy TEXT,
          changedAt TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          FOREIGN KEY(sessionId) REFERENCES sessions(id) ON DELETE CASCADE
        );
        CREATE INDEX idx_results_locks_session ON results_locks(sessionId, id);
      `);
    },
  },
  {
    version: 86,
    // How each event is timed (docs/design/split-timing.md, decision 7), as JSON: the source, its
    // settings, and race control's timers with their setups (settings.js, TIMING_DEFAULTS). Null until
    // something is chosen. It was the computer's, in its settings file, and goes to the active event as
    // the server starts (settingsBox.moveTimingToEvent).
    up(db) {
      db.exec("ALTER TABLE events ADD COLUMN timing TEXT");
    },
  },
  {
    version: 87,
    // The track map's sector timers are its timing points (docs/design/split-timing.md, decision 9): places
    // on the course, which a timer may or may not stand at. Each has an id, as timers and races name it,
    // and they are kept in course order. The order here is along the straight pieces between the traced
    // points, near enough to the curve the page draws; saving the map again puts it exactly right.
    up(db) {
      db.exec("ALTER TABLE event_tracks RENAME COLUMN sectorTimersJson TO timingPointsJson;");
      const save = db.prepare("UPDATE event_tracks SET timingPointsJson = ? WHERE eventId = ?");
      db.prepare("SELECT eventId, pointsJson, timingPointsJson, aspect FROM event_tracks").all().forEach((row) => {
        const points = JSON.parse(row.pointsJson).map(([x, y]) => [x * row.aspect, y]);
        const alongOf = ([x, y]) => {
          const at = [x * row.aspect, y];
          const pieces = points.map((from, idx) => {
            const to = points[(idx + 1) % points.length];
            const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
            const length2 = dx * dx + dy * dy;
            const share = length2 ? Math.min(1, Math.max(0, ((at[0] - from[0]) * dx + (at[1] - from[1]) * dy) / length2)) : 0;
            return { along: idx + share, away: Math.hypot(at[0] - from[0] - dx * share, at[1] - from[1] - dy * share) };
          });
          return pieces.sort((a, b) => a.away - b.away)[0]?.along ?? 0;
        };
        const timingPoints = JSON.parse(row.timingPointsJson)
          .sort((a, b) => alongOf(a) - alongOf(b))
          .map((at, idx) => ({ id: String(idx + 1), at }));
        save.run(JSON.stringify(timingPoints), row.eventId);
      });
    },
  },
  {
    version: 88,
    // The track map's timing point each of a race's split timers stood at, by id, so that sector times are
    // only compared over the same stretch of track (docs/design/split-timing.md, decision 11). Null for a
    // race with no split timers, or timed by another system.
    up(db) {
      db.exec("ALTER TABLE heats ADD COLUMN timingPointsJson TEXT;");
    },
  },
  {
    version: 89,
    // A track is a course of obstacles and bends, and its line is worked out from that
    // (docs/design/track-page.md, 6 to 8). A traced point becomes a bend, so the line is the same one, and the
    // timing points keep their ids.
    up(db) {
      db.exec(`
        ALTER TABLE event_tracks RENAME COLUMN pointsJson TO courseJson;
        ALTER TABLE event_tracks RENAME COLUMN timingPointsJson TO loneTimingPointsJson;
        ALTER TABLE event_tracks ADD COLUMN obstaclesJson TEXT NOT NULL DEFAULT '[]';
      `);
      const save = db.prepare("UPDATE event_tracks SET courseJson = ? WHERE eventId = ?");
      db.prepare("SELECT eventId, courseJson FROM event_tracks").all().forEach(({ eventId, courseJson }) => {
        save.run(JSON.stringify(JSON.parse(courseJson).map((bend) => ({ bend }))), eventId);
      });
    },
  },
  {
    version: 90,
    // Tracks saved by name for any event to take a copy of (docs/design/track-page.md, 10): event_tracks'
    // columns without the event. The layout image is in saved-track-layouts/<id>.<layoutExt>.
    up(db) {
      db.exec(`
        CREATE TABLE saved_tracks (
          id                   INTEGER PRIMARY KEY AUTOINCREMENT,
          name                 TEXT NOT NULL UNIQUE COLLATE NOCASE,
          courseJson           TEXT NOT NULL,
          obstaclesJson        TEXT NOT NULL,
          loneTimingPointsJson TEXT NOT NULL,
          aspect               REAL NOT NULL,
          layoutExt            TEXT,
          createdAt            TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
      `);
    },
  },
  {
    version: 91,
    // What the 3D view needs of a track, in metres (docs/design/track-page.md, 9): `size`, how wide the drawing
    // area and how big a gate is, null until someone gives it; and how far off the ground each obstacle stands.
    up(db) {
      [["event_tracks", "eventId"], ["saved_tracks", "id"]].forEach(([table, key]) => {
        db.exec(`ALTER TABLE ${table} ADD COLUMN sizeJson TEXT;`);
        const save = db.prepare(`UPDATE ${table} SET obstaclesJson = ? WHERE ${key} = ?`);
        db.prepare(`SELECT ${key} AS key, obstaclesJson FROM ${table}`).all().forEach((row) => {
          save.run(JSON.stringify(JSON.parse(row.obstaclesJson).map((obstacle) => ({ ...obstacle, raised: 0 }))), row.key);
        });
      });
    },
  },
  {
    version: 92,
    // The WLED lights a club owns, by hardware address; what they do at each event, `lookJson`, null until someone
    // changes it; and looks saved by name (server/shared/looks.mjs), with three to start from.
    up(db) {
      db.exec(`
        CREATE TABLE lights (
          id      TEXT PRIMARY KEY,
          name    TEXT NOT NULL,
          address TEXT NOT NULL,
          leds    INTEGER NOT NULL,
          place   TEXT,
          addedAt TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
        CREATE TABLE saved_looks (
          id          INTEGER PRIMARY KEY AUTOINCREMENT,
          name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
          momentsJson TEXT NOT NULL,
          createdAt   TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        );
        ALTER TABLE events ADD COLUMN lookJson TEXT;
      `);
      const rule = (effect, colour, speed, to = "#000000") => ({ effect, colour, to, speed });
      const save = db.prepare("INSERT INTO saved_looks (name, momentsJson) VALUES (?, ?)");
      Object.entries({
        [STARTER_LOOK.name]: STARTER_LOOK.moments,
        Championship: {
          idle: rule("sweep", "#2f6bff", 25),
          ready: rule("sweep", "#ffffff", 50),
          countdown: rule("steady", "#ff2a2a", 50),
          start: rule("steady", "#00ff55", 50),
          racing: rule("sweep", "#2f6bff", 60, "#0a1a55"),
          finish: rule("chase", "#ffcf33", 60),
        },
        "Calm, no flashing": {
          idle: rule("steady", "#ffb070", 50),
          ready: rule("steady", "#ff8c00", 50),
          countdown: rule("steady", "#ff8c00", 50),
          start: rule("steady", "#00ff55", 50),
          racing: rule("steady", "#dfe8ff", 50),
          finish: rule("fade", "#ffffff", 0),
        },
      }).forEach(([name, moments]) => save.run(name, JSON.stringify(moments)));
    },
  },
  {
    version: 93,
    // Which gate of an event's course each light is on, and what a look does once a pilot leads
    // (docs/design/track-page.md, 12 and 14).
    up(db) {
      db.exec(`
        CREATE TABLE light_gates (
          eventId  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          lightId  TEXT NOT NULL REFERENCES lights(id) ON DELETE CASCADE,
          obstacle TEXT NOT NULL,
          level    INTEGER NOT NULL,
          PRIMARY KEY (eventId, lightId),
          UNIQUE (eventId, obstacle, level)
        );
        ALTER TABLE saved_looks ADD COLUMN leader TEXT NOT NULL DEFAULT 'round';
        UPDATE saved_looks SET leader = 'lap' WHERE name = 'Calm, no flashing';
        UPDATE events SET lookJson = json_set(lookJson, '$.leader', 'round') WHERE lookJson IS NOT NULL;
      `);
    },
  },
  {
    version: 94,
    // Which saved track an event's own was last saved as or copied from, for a change made to it to be saved back
    // (docs/design/track-page.md, 10). None is known for the tracks already there.
    up(db) {
      db.exec("ALTER TABLE event_tracks ADD COLUMN savedTrackId INTEGER REFERENCES saved_tracks(id) ON DELETE SET NULL;");
    },
  },
  {
    version: 95,
    // A bend is a control point, which can have a height, and does what flying over the top of a gate did; and a flag
    // says which way round it is passed (docs/design/track-page.md, 6).
    up(db) {
      [["event_tracks", "eventId"], ["saved_tracks", "id"]].forEach(([table, key]) => {
        const save = db.prepare(`UPDATE ${table} SET courseJson = ? WHERE ${key} = ?`);
        db.prepare(`SELECT ${key} AS key, courseJson, obstaclesJson, aspect, sizeJson FROM ${table}`).all().forEach((row) => {
          const course = withControlPoints(JSON.parse(row.courseJson), JSON.parse(row.obstaclesJson), { aspect: row.aspect, size: JSON.parse(row.sizeJson) });
          save.run(JSON.stringify(course), row.key);
        });
      });
    },
  },
  {
    version: 96,
    // Whether an admin may sign in from other devices than the server's computer (docs/design/logins.md, "Where
    // an admin may sign in"). No row until it is first changed, which means not.
    up(db) {
      db.exec(`
        CREATE TABLE auth_admin_from_other_devices (
          id      INTEGER PRIMARY KEY CHECK (id = 1),
          allowed INTEGER NOT NULL
        );
      `);
    },
  },
  {
    version: 97,
    // Your timers (docs/design/timing-page.md, "Your timers"): each one's name, type and last address, for every event, with
    // the ID it reports, if it does, and whether somebody typed its name. An event names its timers by id, where it
    // gave each one's type and address. The same type and address at two events is one timer, as nothing kept tells
    // two that shared an address apart. Those on a course are numbered before those an event only keeps a setup for.
    up(db) {
      db.exec(`
        CREATE TABLE timers (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
          type       TEXT NOT NULL,
          address    TEXT NOT NULL,
          reportedId TEXT,
          nameTyped  INTEGER NOT NULL DEFAULT 0
        );
      `);
      const ids = new Map();
      const count = {};
      const insert = db.prepare("INSERT INTO timers (name, type, address) VALUES (?, ?, ?)");
      const idOf = ({ type, address }) => {
        const key = `${type} ${address}`;
        if (!ids.has(key)) {
          count[type] = (count[type] ?? 0) + 1;
          ids.set(key, Number(insert.run(`${CALLED[type]} ${count[type]}`, type, address).lastInsertRowid));
        }
        return ids.get(key);
      };
      const events = db.prepare("SELECT id, timing FROM events WHERE timing IS NOT NULL ORDER BY id").all().map(({ id, timing }) => ({ id, timing: JSON.parse(timing) }));
      events.forEach(({ timing: { raceControlTimers } }) => withYourTimers({ raceControlTimers }, idOf));
      const save = db.prepare("UPDATE events SET timing = ? WHERE id = ?");
      events.forEach(({ id, timing }) => save.run(JSON.stringify(withYourTimers(timing, idOf)), id));
    },
  },
  {
    version: 98,
    // Profiles (docs/design/timing-page.md, "Profiles"): a named set of levels for all the timers, which events name, where each
    // event kept its own. The active event's levels become the first, "Default", and any other
    // whose levels differ from those has one of its own.
    up(db) {
      db.exec(`
        CREATE TABLE timer_profiles (
          id     INTEGER PRIMARY KEY AUTOINCREMENT,
          name   TEXT NOT NULL UNIQUE COLLATE NOCASE,
          levels TEXT NOT NULL
        );
      `);
      const insert = db.prepare("INSERT INTO timer_profiles (name, levels) VALUES (?, ?)");
      const update = db.prepare("UPDATE timer_profiles SET levels = ? WHERE id = ?");
      const save = ({ id, name, levels }) => {
        if (!id) return Number(insert.run(name, JSON.stringify(levels)).lastInsertRowid);
        update.run(JSON.stringify(levels), id);
        return id;
      };
      const profiles = [{ id: save({ name: "Default", levels: {} }), name: "Default", levels: {} }];
      const saveTiming = db.prepare("UPDATE events SET timing = ? WHERE id = ?");
      const events = db.prepare("SELECT id, name, timing FROM events WHERE timing IS NOT NULL ORDER BY isActive DESC, id DESC").all();
      events.forEach(({ id, name, timing }) => saveTiming.run(JSON.stringify(withProfile(JSON.parse(timing), name, profiles, save)), id));
    },
  },
  {
    version: 99,
    // Custom thresholds (docs/design/timing-page.md, "Custom thresholds"): a pilot's own threshold in a profile, as a part of
    // how high the default stands above the background.
    up(db) {
      db.exec(`
        CREATE TABLE custom_thresholds (
          profileId INTEGER NOT NULL REFERENCES timer_profiles(id) ON DELETE CASCADE,
          pilotId   INTEGER NOT NULL REFERENCES pilots(id) ON DELETE CASCADE,
          ofDefault REAL NOT NULL,
          isOn      INTEGER NOT NULL,
          PRIMARY KEY (profileId, pilotId)
        );
      `);
    },
  },
  {
    version: 100,
    // Who is entered, their disciplines and their class belong to the event and not to its format
    // (docs/ideas/entrants.md). A discipline's `key` is its output on the format's Entrants node, and every event has at
    // least one; an only one needs no name. An event with no classes is Open to everyone. The order pilots were
    // entered in is kept for the event, and again for each discipline, which a format can seed from.
    up(db) {
      db.exec(`
        CREATE TABLE event_disciplines (
          id       INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          key      TEXT NOT NULL,
          name     TEXT,
          position INTEGER NOT NULL,
          UNIQUE (eventId, key)
        );
        CREATE TABLE event_classes (
          id       INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          name     TEXT NOT NULL,
          position INTEGER NOT NULL,
          UNIQUE (eventId, name)
        );
        CREATE TABLE event_entrants (
          eventId  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          pilotId  INTEGER NOT NULL REFERENCES pilots(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          classId  INTEGER REFERENCES event_classes(id) ON DELETE SET NULL,
          PRIMARY KEY (eventId, pilotId)
        );
        CREATE TABLE entrant_disciplines (
          eventId      INTEGER NOT NULL,
          pilotId      INTEGER NOT NULL,
          disciplineId INTEGER NOT NULL REFERENCES event_disciplines(id) ON DELETE CASCADE,
          position     INTEGER NOT NULL,
          PRIMARY KEY (disciplineId, pilotId),
          FOREIGN KEY (eventId, pilotId) REFERENCES event_entrants(eventId, pilotId) ON DELETE CASCADE
        );
      `);
      const addDiscipline = db.prepare("INSERT INTO event_disciplines (eventId, key, name, position) VALUES (?, ?, ?, ?)");
      const addClass = db.prepare("INSERT INTO event_classes (eventId, name, position) VALUES (?, ?, ?)");
      const addEntrant = db.prepare("INSERT INTO event_entrants (eventId, pilotId, position, classId) SELECT ?, id, ?, ? FROM pilots WHERE id = ?");
      const addToDiscipline = db.prepare(
        "INSERT INTO entrant_disciplines (eventId, pilotId, disciplineId, position) SELECT eventId, pilotId, ?, ? FROM event_entrants WHERE eventId = ? AND pilotId = ?"
      );
      const versions = db.prepare("SELECT id, graph FROM format_versions WHERE eventId = ? ORDER BY version DESC");
      const saveVersion = db.prepare("UPDATE format_versions SET graph = ? WHERE id = ?");
      db.prepare("SELECT id FROM events").all().forEach(({ id: eventId }) => {
        const saved = versions.all(eventId).map((row) => ({ id: row.id, graph: JSON.parse(row.graph) }));
        const { disciplines, classOf, classes } = enteredIn(saved[0]?.graph ?? {});
        const classIds = new Map(classes.map((name, i) => [name, addClass.run(eventId, name, i + 1).lastInsertRowid]));
        [...new Set(disciplines.flatMap(({ pilotIds }) => pilotIds))].forEach((pilotId, i) => addEntrant.run(eventId, i + 1, classIds.get(classOf[pilotId]) ?? null, pilotId));
        disciplines.forEach(({ key, name, pilotIds }, i) => {
          const disciplineId = addDiscipline.run(eventId, key, name, i + 1).lastInsertRowid;
          pilotIds.forEach((pilotId, at) => addToDiscipline.run(disciplineId, at + 1, eventId, pilotId));
        });
        saved.forEach(({ id, graph }) => {
          withoutEntrants(graph, disciplines);
          saveVersion.run(JSON.stringify(graph), id);
        });
      });
      const saveTemplate = db.prepare("UPDATE format_templates SET graph = ? WHERE id = ?");
      db.prepare("SELECT id, graph FROM format_templates").all().forEach((row) => {
        const graph = JSON.parse(row.graph);
        const { disciplines } = enteredIn(graph);
        withoutEntrants(graph, disciplines);
        if (disciplines.length > 1) graph.disciplines = disciplines.map(({ key, name }) => ({ key, name }));
        saveTemplate.run(JSON.stringify(graph), row.id);
      });
    },
  },
  {
    version: 101,
    // A format has as many results as it needs, `results`, where it had one, `sink` (docs/ideas/entrants.md, "Results").
    up(db) {
      ["format_versions", "format_templates"].forEach((table) => {
        const save = db.prepare(`UPDATE ${table} SET graph = ? WHERE id = ?`);
        db.prepare(`SELECT id, graph FROM ${table}`).all().forEach((row) => {
          const { sink, ...graph } = JSON.parse(row.graph);
          save.run(JSON.stringify({ ...graph, results: sink == null ? [] : [sink] }), row.id);
        });
      });
    },
  },
  {
    version: 102,
    // A template that separates classes names them, to be matched to an event's (services/templateMatch.js). One saved
    // before says only which its Class filters tick.
    up(db) {
      const save = db.prepare("UPDATE format_templates SET graph = ? WHERE id = ?");
      db.prepare("SELECT id, graph FROM format_templates").all().forEach((row) => {
        const graph = JSON.parse(row.graph);
        const classes = [...new Set(Object.values(graph.nodes).flatMap((n) => (n.type === "classFilter" ? n.classes : [])))];
        if (classes.length) save.run(JSON.stringify({ ...graph, classes }), row.id);
      });
    },
  },
  {
    version: 103,
    // Changes made to line-ups by hand belong to the event and not to its format (docs/ideas/entrants.md, "What is
    // agreed"), so going back a version doesn't undo them. `hand_changes` has the line-up a pilot was put in, or that they
    // were withdrawn. `seatDealt`, as JSON, is the seat they had when a draw under way was dealt, with 'null' for one who
    // arrived since; SQL's NULL is a pilot not changed since. `undealt_lineups` are filled only by hand.
    // `hand_change_steps` undo them one at a time: `pilots` is where each one was before.
    up(db) {
      db.exec(`
        CREATE TABLE hand_changes (
          eventId   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          nodeId    TEXT NOT NULL,
          pilotId   INTEGER NOT NULL REFERENCES pilots(id) ON DELETE CASCADE,
          lineupKey TEXT,
          withdrawn INTEGER NOT NULL DEFAULT 0,
          seatDealt TEXT,
          placedAt  TEXT,
          PRIMARY KEY (eventId, nodeId, pilotId)
        );
        CREATE TABLE undealt_lineups (
          eventId   INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          nodeId    TEXT NOT NULL,
          lineupKey TEXT NOT NULL,
          PRIMARY KEY (eventId, nodeId, lineupKey)
        );
        CREATE TABLE hand_change_steps (
          id      INTEGER PRIMARY KEY AUTOINCREMENT,
          eventId INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          nodeId  TEXT NOT NULL,
          note    TEXT NOT NULL,
          pilots  TEXT NOT NULL
        );
      `);
      const addChange = db.prepare(
        "INSERT INTO hand_changes (eventId, nodeId, pilotId, lineupKey, withdrawn, seatDealt, placedAt) SELECT ?, ?, id, ?, ?, ?, ? FROM pilots WHERE id = ?"
      );
      const addUndealt = db.prepare("INSERT INTO undealt_lineups (eventId, nodeId, lineupKey) VALUES (?, ?, ?)");
      db.prepare("SELECT eventId, graph FROM format_versions f WHERE version = (SELECT MAX(version) FROM format_versions WHERE eventId = f.eventId)")
        .all()
        .forEach(({ eventId, graph }) => {
          const draws = Object.values(JSON.parse(graph).nodes || {}).filter((n) => n.type === "draw");
          draws.forEach((draw) => {
            handChangesIn(draw).forEach(({ pilotId, lineupKey, withdrawn, seatDealt, placedAt }) => addChange.run(eventId, draw.id, lineupKey, withdrawn, seatDealt, placedAt, pilotId));
            (draw.lineups || []).filter((lu) => lu.filledByHand).forEach((lu) => addUndealt.run(eventId, draw.id, lu.key));
          });
        });
      editSavedNodes(db, (n) => {
        if (n.type !== "draw") return;
        ["hand", "pins", "withdrawn", "sinceDealt"].forEach((field) => delete n[field]);
        (n.lineups || []).forEach((lu) => delete lu.filledByHand);
      });
    },
  },
  {
    version: 104,
    // A format template is opened and edited like an event's format (docs/ideas/entrants.md, "Opening other formats"), so
    // it has a version history too, starting from the template as it was saved, and a description.
    up(db) {
      db.exec(`
        CREATE TABLE format_template_versions (
          id         INTEGER PRIMARY KEY AUTOINCREMENT,
          templateId INTEGER NOT NULL REFERENCES format_templates(id) ON DELETE CASCADE,
          version    INTEGER NOT NULL,
          graph      TEXT NOT NULL,
          note       TEXT,
          createdAt  TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
          UNIQUE (templateId, version)
        );
        INSERT INTO format_template_versions (templateId, version, graph, createdAt) SELECT id, 1, graph, createdAt FROM format_templates;
        ALTER TABLE format_templates DROP COLUMN graph;
        ALTER TABLE format_templates ADD COLUMN description TEXT;
      `);
    },
  },
  {
    version: 105,
    // The class a pilot usually flies in, filled in when they are entered in an event that has it (docs/ideas/entrants.md,
    // "Classes"). It is a name, as each event names its own classes.
    up(db) {
      db.exec("ALTER TABLE pilots ADD COLUMN usualClass TEXT;");
    },
  },
  {
    version: 106,
    // Categories, labels on pilots such as Club Members (docs/ideas/entrants.md, "Categories"). AUTOINCREMENT, as an overlay's
    // address in OBS holds a category's id, which must never come to mean another one.
    up(db) {
      db.exec(`
        CREATE TABLE categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE COLLATE NOCASE
        );
        CREATE TABLE pilot_categories (
          categoryId INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
          pilotId INTEGER NOT NULL REFERENCES pilots(id) ON DELETE CASCADE,
          PRIMARY KEY (categoryId, pilotId)
        );
      `);
    },
  },
  {
    version: 107,
    // A format saved by name is a saved format, as a track is a saved track, and no longer a template: in its tables,
    // and in the notes of the versions built from one.
    up(db) {
      db.exec(`
        ALTER TABLE format_templates RENAME TO saved_formats;
        ALTER TABLE format_template_versions RENAME TO saved_format_versions;
        ALTER TABLE saved_format_versions RENAME COLUMN templateId TO savedFormatId;
        UPDATE format_versions SET note = replace(note, 'uilt from the template ', 'uilt from the saved format ')
         WHERE note LIKE 'Built from the template %' OR note LIKE '%: built from the template %';
      `);
    },
  },
  {
    version: 108,
    // What an event's format was built from and whether it has been changed since, for All formats to list the events
    // that used each (docs/design/format-graph.md). Kept with each version, so that going back to one goes back to that
    // too. No foreign key on savedFormatId: the events that used a deleted format stay together by its id, which is
    // never used again.
    up(db) {
      db.exec(`
        ALTER TABLE format_versions ADD COLUMN savedFormatId INTEGER;
        ALTER TABLE format_versions ADD COLUMN preset TEXT;
        ALTER TABLE format_versions ADD COLUMN changedIn INTEGER;
      `);
      const all = (sql) => db.prepare(sql).all();
      const save = db.prepare("UPDATE format_versions SET savedFormatId = @savedFormatId, preset = @preset, changedIn = @changedIn WHERE id = @id");
      originsOf({
        versions: all("SELECT id, eventId, version, note FROM format_versions ORDER BY id"),
        savedFormats: all("SELECT id, name FROM saved_formats"),
        events: all("SELECT id, name FROM events"),
      }).forEach((origin) => save.run(origin));
    },
  },
  {
    version: 109,
    // Every track stands on its own, and an event uses one of them (docs/design/track-page.md, 18), where each had kept a
    // copy that could be saved by name. A race has a track of its own once its event has changed to another.
    up(db) {
      db.exec(`
        ALTER TABLE saved_tracks RENAME TO tracks;
        ALTER TABLE events ADD COLUMN trackId INTEGER REFERENCES tracks(id);
        ALTER TABLE heats ADD COLUMN trackId INTEGER REFERENCES tracks(id);
      `);
      tracksOfTheirOwn(db);
      db.exec("DROP TABLE event_tracks;");
    },
  },
];

function resolveDbPath() {
  if (process.env.DB_PATH) return process.env.DB_PATH;

  const fallbackDir = path.resolve(__dirname, "../../data");
  const fallbackPath = path.join(fallbackDir, "db.sqlite");
  return fallbackPath;
}

function ensureDir(filePath) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// Runs every migration newer than the database's `user_version`, or only those up to `upTo`
// -- which the migration tests use to build a database as it stood at an earlier version. All of
// them or none: the version before can't open a database part-way to this one.
function applyMigrations(db, upTo = Infinity) {
  const currentVersion = db.pragma("user_version", { simple: true });
  const pending = MIGRATIONS.filter((m) => m.version > currentVersion && m.version <= upTo).sort(
    (a, b) => a.version - b.version
  );
  if (!pending.length) return;

  // The SQLite-recommended migration dance: FK enforcement OFF around the schema work.
  // It cannot be toggled inside a transaction, and a table rebuild (drop + recreate --
  // migration 19 does this to `heats`) trips the deferred-constraint counter even when
  // nothing ends up orphaned. Re-enabled after a full `foreign_key_check` once every
  // pending migration has run.
  const fkWasOn = db.pragma("foreign_keys", { simple: true });
  if (fkWasOn) db.pragma("foreign_keys = OFF");

  try {
    db.transaction(() => {
      pending.forEach((migration) => {
        migration.up(db);
        db.pragma(`user_version = ${migration.version}`);
      });
      const violations = fkWasOn ? db.pragma("foreign_key_check") : [];
      if (violations.length) {
        throw new Error(
          `Migrations left ${violations.length} foreign-key violation(s): ` +
            JSON.stringify(violations.slice(0, 5))
        );
      }
    })();
  } finally {
    if (fkWasOn) db.pragma("foreign_keys = ON");
  }
}

function getDb() {
  if (dbInstance) return dbInstance;

  const dbPath = resolveDbPath();
  if (!READ_ONLY_DB) {
    ensureDir(dbPath);
    const db = new Database(dbPath);
    try {
      upgradeDatabase(db, { file: dbPath, latest: Math.max(...MIGRATIONS.map((m) => m.version)), migrate: () => applyMigrations(db) });
    } catch (error) {
      db.close();
      throw error;
    }
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = NORMAL");
    dbInstance = db;
    return dbInstance;
  }

  // Read-only: open existing DB if present; otherwise use in-memory stub.
  const hasFile = fs.existsSync(dbPath);
  const db = hasFile
    ? new Database(dbPath, { readonly: true, fileMustExist: true })
    : new Database(":memory:");
  dbInstance = db;
  return dbInstance;
}

function run(sql, params = {}) {
  if (READ_ONLY_DB) {
    return { changes: 0, lastInsertRowid: null };
  }
  return getDb().prepare(sql).run(params);
}

function query(sql, params = {}) {
  return getDb().prepare(sql).all(params);
}

function get(sql, params = {}) {
  return getDb().prepare(sql).get(params);
}

function transaction(fn) {
  if (READ_ONLY_DB) {
    return (..._args) => {
      throw new Error("DB is read-only (ingest role)");
    };
  }
  const db = getDb();
  const wrapped = db.transaction(fn);
  return (...args) => wrapped(...args);
}

module.exports = {
  READ_ONLY_DB,
  getDb,
  run,
  get,
  query,
  transaction,
  resolveDbPath,
  applyMigrations,
};
