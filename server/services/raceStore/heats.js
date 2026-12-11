const { toSafeNumber } = require("./utils");

// Pilot/lap counts for the Program tree, read through the `v_*` views (migration 32), so a
// heat with an official result counts ITS pilots and laps and a heat without one counts the
// live capture.
//
// `isLap` keeps a pilot who has only a result row (no laps) inside `pilotCount` without
// inflating `lapCount`.
const HEAT_STATS_JOIN = `
        LEFT JOIN (
          SELECT heatId, COUNT(DISTINCT pilotId) as pilotCount, SUM(isLap) as lapCount
          FROM (
            SELECT l.heatId, l.pilotId, 1 as isLap
            FROM v_laps l
            UNION ALL
            SELECT r.heatId, r.pilotId, 0 as isLap
            FROM v_results r
            WHERE NOT EXISTS (SELECT 1 FROM v_laps l2 WHERE l2.heatId = r.heatId AND l2.pilotId = r.pilotId)
          ) counted
          GROUP BY heatId
        ) stats ON stats.heatId = h.id`;

// The columns every heat read returns. `officialSource` is where the heat's current official
// result came from (`manual`, typed in), null while it is scored from the timing feed; the
// Program tree badges it.
const HEAT_COLUMNS = `
          h.id,
          h.eventId,
          h.sessionId,
          h.heatNumber,
          h.sortOrder,
          h.heatInRound,
          h.runNumber,
          h.source,
          h.label,
          h.raceName,
          h.roundName,
          h.roundNumber,
          h.roundNumber as roundOrder,
          h.startedAt,
          h.finishedAt,
          (h.raceLog IS NOT NULL) as ranOnRaceControl,
          COALESCE(stats.pilotCount, 0) as pilotCount,
          COALESCE(stats.lapCount, 0) as lapCount,
          COALESCE(mismatch.lapCountMismatches, 0) as lapCountMismatches,
          (SELECT cv.source FROM v_current_versions cv WHERE cv.heatId = h.id AND cv.source != 'feed') as officialSource,
          s.name as sessionName,
          s.orderNumber as sessionOrder,
          e.name as eventName`;

// Pilots in a heat scored from the timing feed whose scored lap count disagrees with the laps
// it listed: the timing system voided or credited a lap without saying which, so their times
// can't be trusted until the race is imported or edited. The Program tree marks the heat.
// Shared by getHeat and listHeats. A heat scored from an official result is never counted:
// its count is the published answer.
const HEAT_MISMATCH_JOIN = `
        LEFT JOIN (
          SELECT r.heatId, COUNT(*) as lapCountMismatches
          FROM results r
          WHERE r.scoredLaps IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = r.heatId)
            AND r.scoredLaps <> (
              SELECT COUNT(*) FROM laps l WHERE l.heatId = r.heatId AND l.pilotId = r.pilotId
            )
          GROUP BY r.heatId
        ) mismatch ON mismatch.heatId = h.id`;

// Where an entrant's speed traps and pit stops are stored (recordSpans): each spans laps, and
// has a number and one measurement.
const SPANS = {
  speedTraps: { table: "speed_traps", numberColumn: "trapNumber", valueColumn: "speedKph", valueOf: (trap) => trap.kph },
  pitStops: {
    table: "pit_stops",
    numberColumn: "stopNumber",
    valueColumn: "timeMs",
    valueOf: (stop) => (Number.isFinite(stop.seconds) ? stop.seconds * 1000 : null),
  },
};

// A duplicate key is the unique index doing its job; say so in words.
function friendlyHeatError(error) {
  if (/UNIQUE constraint failed: (heats\.sessionId, heats\.roundNumber|index 'idx_heats_identity')/i.test(error?.message || "")) {
    return new Error("That round and race number already exist in this session");
  }
  return error;
}

module.exports = (ctx) => {
  const { getDb, transaction, run, get, query } = ctx.db;

  // --- Heat identity (migration 31) ----------------------------------------------------
  //
  // A heat IS its key: session + round number + heat-within-round + run number. Every
  // path that creates or finds a heat -- the live feed, race control, the Program page --
  // goes through the key, and the unique index on it makes a duplicate impossible.
  //
  // The live feed's races arrive as race frames (docs/normalized-schema.md, "Sources and the race frame"): `race` below
  // is a frame's `race`, and an entrant is one of its `entrants`.
  //
  // What this replaced, and why it had to go: the feed used to find "its" heat by label
  // text ("Heat 2/5", identical in every round) plus "not finished yet", with an in-memory
  // cache of the active heat on top. Heats created by hand are never
  // finished, so a live race would take one over and move it into the live round; and the
  // checkered frame cleared the cache before the same frame's live update ran, so every
  // race also left an empty duplicate behind. There is no cache now: every frame looks its
  // heat up by key, which is also what makes a restart mid-race harmless.

  // The key as the source numbers the race.
  function feedKey(race) {
    return { roundNumber: race?.ref?.round ?? null, heatInRound: race?.ref?.heat ?? null };
  }

  const isCompleteKey = (key) => key?.roundNumber != null && key?.heatInRound != null;

  // The race's name as the source gives it, else its class, else its number.
  function baseLabelFromRace(race) {
    if (race?.label) return race.label;
    if (race?.className) return race.className;
    return race?.ref?.heat ? `Heat ${race.ref.heat}` : "Heat";
  }

  // The race's start as an ISO instant, null while staging, when a feed clears it.
  function feedStartOf(race) {
    return Number.isFinite(race?.startedAtMs) ? new Date(race.startedAtMs).toISOString() : null;
  }

  const HEAT_ROW = `
    SELECT id, eventId, sessionId, heatNumber, heatInRound, runNumber, source, label,
           raceName, roundName, roundNumber, startedAt, finishedAt, raceLog
      FROM heats`;

  // The heat this exact race was already written to, in ANY session of the event. Checked
  // before the key, because the key is looked up in the session active now: switch session
  // with a finished race still on screen and the key finds nothing there, and the race was
  // copied into the new session (13 Sep 2026). A finished run is preferred only for the
  // 12 Sep duplicates, which share a start time.
  const warnedKeyMismatch = new Set();
  function heatByFeedStart(context) {
    if (!context.feedStart) return null;
    const heat =
      get(
        `${HEAT_ROW}
          WHERE eventId = @eventId AND feedStartUtc = @feedStart
          ORDER BY finishedAt IS NULL, id DESC LIMIT 1`,
        { eventId: context.eventId, feedStart: context.feedStart }
      ) || null;
    if (
      heat &&
      !warnedKeyMismatch.has(heat.id) &&
      isCompleteKey(context.key) &&
      (heat.roundNumber !== context.key.roundNumber || heat.heatInRound !== context.key.heatInRound)
    ) {
      warnedKeyMismatch.add(heat.id);
      console.warn(
        `[heats] feed race started ${context.feedStart} now reads round ${context.key.roundNumber} ` +
          `heat ${context.key.heatInRound}; keeping it on heat ${heat.id} ` +
          `(round ${heat.roundNumber} heat ${heat.heatInRound})`
      );
    }
    return heat;
  }

  // The latest run of a heat.
  //
  // Keyed whenever the key is complete. The one fallback -- a feed race that states no
  // round or no heat position -- matches the latest heat with the same label in the same
  // round that the FEED created, and never one a person made.
  function latestRun(sessionId, key, label) {
    if (isCompleteKey(key)) {
      return (
        get(
          `${HEAT_ROW}
            WHERE sessionId = @sessionId AND roundNumber = @roundNumber AND heatInRound = @heatInRound
            ORDER BY runNumber DESC LIMIT 1`,
          { sessionId, ...key }
        ) || null
      );
    }
    return (
      get(
        `${HEAT_ROW}
          WHERE sessionId = @sessionId AND roundNumber IS @roundNumber AND heatInRound IS NULL
            AND label = @label AND source = 'feed'
          ORDER BY id DESC LIMIT 1`,
        { sessionId, roundNumber: key?.roundNumber ?? null, label: label || "" }
      ) || null
    );
  }

  function hasOfficialResult(heatId) {
    return Boolean(get("SELECT 1 FROM v_official_results WHERE heatId = @heatId LIMIT 1", { heatId }));
  }

  // A race set up by hand with no result yet (`source = 'manual'`), which Program's Add race made
  // and a database may still hold, is the race flown when the feed lands on it, so it becomes a
  // timed race. A typed-in race has its result, and a green or a frame for it makes the next run.
  function claimForFeed(heat) {
    if (heat.source !== "manual") return heat;
    run("UPDATE heats SET source = 'feed' WHERE id = @id", { id: heat.id });
    return heatRow(heat.id);
  }

  function heatRow(id) {
    return id ? get(`${HEAT_ROW} WHERE id = @id`, { id }) || null : null;
  }

  function nextHeatNumber(sessionId) {
    return (
      get("SELECT COALESCE(MAX(heatNumber), 0) + 1 as next FROM heats WHERE sessionId = @sessionId", {
        sessionId,
      })?.next || 1
    );
  }

  // A plain INSERT. Nothing here ever upserts: every create path used to end in
  // `ON CONFLICT(sessionId, heatNumber) DO UPDATE`, which turned a clash into a silent
  // overwrite of some other heat. A clash is now an error.
  //
  // `heatNumber` is an internal slot id only (unique per session, meaningless otherwise);
  // `sortOrder` is kept in step with the heat's position for anything still reading it.
  function insertHeat(fields) {
    const heatNumber = fields.heatNumber ?? nextHeatNumber(fields.sessionId);
    try {
      const inserted = run(
        `
          INSERT INTO heats
            (eventId, sessionId, heatNumber, sortOrder, heatInRound, runNumber, source, label,
             raceName, roundName, roundNumber, startedAt, finishedAt, feedStartUtc)
          VALUES
            (@eventId, @sessionId, @heatNumber, @sortOrder, @heatInRound, @runNumber, @source, @label,
             @raceName, @roundName, @roundNumber, @startedAt, @finishedAt, @feedStartUtc)
        `,
        {
          eventId: fields.eventId,
          sessionId: fields.sessionId,
          heatNumber,
          sortOrder: fields.heatInRound ?? fields.sortOrder ?? heatNumber,
          heatInRound: fields.heatInRound ?? null,
          runNumber: fields.runNumber ?? 1,
          source: fields.source || "manual",
          label: fields.label || "",
          raceName: fields.raceName || "",
          roundName: fields.roundName ?? null,
          roundNumber: fields.roundNumber ?? null,
          startedAt: fields.startedAt || null,
          finishedAt: fields.finishedAt || null,
          feedStartUtc: fields.feedStartUtc || null,
        }
      );
      return Number(inserted.lastInsertRowid);
    } catch (error) {
      throw friendlyHeatError(error);
    }
  }

  // Resolve the event + session a feed heat belongs to. The session is the event's
  // ACTIVE session -- the feed no longer picks one. The source's round number is carried on
  // the heat, and names it.
  function buildHeatContext(race) {
    const event = ctx.store.ensureActiveEvent();
    const eventId = event?.id || null;
    if (!eventId) return null;

    const sessionId = ctx.store.resolveActiveSessionId(eventId);
    if (!sessionId) return null;

    const key = feedKey(race);
    const roundName = key.roundNumber ? `Round ${key.roundNumber}` : null;

    return {
      eventId,
      sessionId,
      key,
      roundNumber: key.roundNumber,
      roundName,
      label: baseLabelFromRace(race),
      feedStart: feedStartOf(race),
    };
  }

  function createFeedRun(race, context, runNumber) {
    const { eventId, sessionId, key, roundName, label, feedStart } = context;
    const id = insertHeat({
      eventId,
      sessionId,
      roundNumber: key.roundNumber,
      heatInRound: key.heatInRound,
      runNumber,
      source: "feed",
      // The feed's own label for the first run; a re-run says so rather than minting a
      // session-wide "(4)" suffix that meant nothing to anyone.
      label: runNumber > 1 && isCompleteKey(key) ? `${label} (run ${runNumber})` : label,
      raceName: race?.className || "",
      roundName,
      startedAt: feedStart,
      feedStartUtc: feedStart,
    });
    return heatRow(id);
  }

  // The heat a feed race is written to: the one it was already written to, else run 1 of its
  // heat if that has never run, else what `fromLatest(latest, context)` makes of the latest run.
  // Null with no active event and session to put it in.
  function feedRun(race, fromLatest) {
    const context = buildHeatContext(race);
    if (!context) return null;
    // Every green stamps a new start time, so a match is this same race seen again -- the
    // adapter restarted, or the feed came back -- never a new run.
    const seen = heatByFeedStart(context);
    if (seen) return seen;
    const latest = latestRun(context.sessionId, context.key, context.label);
    return latest ? fromLatest(latest, context) : createFeedRun(race, context, 1);
  }

  // A heat with an official result has been run and published, whether or not we saw its
  // checkered flag, so the feed showing it again is the heat run again.
  function hasBeenRun(heat) {
    return Boolean(heat.finishedAt) || hasOfficialResult(heat.id);
  }

  function nextRun(race, context, latest) {
    return createFeedRun(race, context, (latest.runNumber || 1) + 1);
  }

  // The green flag.
  //
  // `inProgress` is whether this frame already shows laps flown -- the adapter passes it.
  // It separates the two ways a green can arrive for a heat whose latest run is unfinished:
  //   - the frame has laps: we (re)started part way through the race -- the server was
  //     restarted, or the adapter was switched on mid-race. Carry on with that run.
  //   - the frame has none: a fresh start. If the unfinished run has no laps either it was
  //     a false start (or a heat set up in advance): re-arm it. If it HAS laps the race was
  //     red-flagged and restarted, and the partial run is kept as its own row.
  // A latest run that has been run means the heat is being run again: a new run, never a
  // re-arm.
  function startHeatRun(race, { inProgress = false } = {}) {
    return feedRun(race, (latest, context) => {
      if (hasBeenRun(latest)) return nextRun(race, context, latest);
      if (inProgress) return claimForFeed(latest);
      const lapsFlown =
        get("SELECT COUNT(*) AS n FROM laps WHERE heatId = @heatId", { heatId: latest.id })?.n || 0;
      return lapsFlown > 0 ? nextRun(race, context, latest) : rearm(race, context, latest);
    });
  }

  // A green for a run that never got going. `startedAt` is refreshed: an aborted green is early
  // by however long staging took, and the corrected time only arrives with the second green. A
  // race set up by hand becomes a timed race (claimForFeed).
  function rearm(race, context, latest) {
    run(
      `
        UPDATE heats SET
          startedAt = COALESCE(@startedAt, startedAt),
          feedStartUtc = COALESCE(@feedStart, feedStartUtc),
          raceName = COALESCE(NULLIF(@raceName, ''), raceName),
          roundName = COALESCE(roundName, @roundName),
          eventId = @eventId,
          source = 'feed'
        WHERE id = @id
      `,
      {
        id: latest.id,
        startedAt: context.feedStart,
        feedStart: context.feedStart,
        raceName: race?.className || "",
        roundName: context.roundName,
        eventId: context.eventId,
      }
    );
    return heatRow(latest.id);
  }

  // The tone of a race race control runs (docs/design/race-control.md): its heat row, made at
  // the first tone in the slot's session, numbered by the race's round and place in it as a
  // timing feed's are, and the next run of that race when it has run before. A re-run before
  // the race is finalised is the same row (`heatId`), started again. Race control knows which
  // race it is, so nothing is inferred as startHeatRun must. Its source is the timing, as a
  // feed's is. `raceLog` is the race log's file name, for re-scoring it later.
  function startControlledRun({ heatId = null, sessionId, roundNumber, heatInRound, label, className, startedAtMs, raceLog }) {
    const startedAt = new Date(startedAtMs).toISOString();
    if (heatId) {
      run("UPDATE heats SET startedAt = @startedAt, feedStartUtc = @startedAt WHERE id = @id", { id: heatId, startedAt });
      return heatRow(heatId);
    }
    const session = ctx.store.getSession(sessionId);
    if (!session) throw new Error("The race's session has gone");
    const latest = latestRun(sessionId, { roundNumber, heatInRound }, label);
    const runNumber = (latest?.runNumber || 0) + 1;
    const id = insertHeat({
      eventId: session.eventId,
      sessionId,
      roundNumber,
      heatInRound,
      runNumber,
      source: "feed",
      label: runNumber > 1 ? `${label} (run ${runNumber})` : label,
      raceName: className || "",
      roundName: `Round ${roundNumber}`,
      startedAt,
      feedStartUtc: startedAt,
    });
    run("UPDATE heats SET raceLog = @raceLog WHERE id = @id", { id, raceLog });
    return heatRow(id);
  }

  // A typed-in race for a slot (Enter results by hand), numbered as race control numbers the
  // slot's race, the next run of those numbers when one has run. Its row is made as its results
  // are saved, so it is finished now and says nothing about when it flew; it has no label, as a
  // label is the timing system's own (docs/design/slot-races.md).
  function createTypedInRace({ sessionId, roundNumber, heatInRound }) {
    const session = ctx.store.getSession(sessionId);
    if (!session) throw new Error("The race's session has gone");
    const latest = latestRun(sessionId, { roundNumber, heatInRound });
    const id = insertHeat({
      eventId: session.eventId,
      sessionId,
      roundNumber,
      heatInRound,
      runNumber: (latest?.runNumber || 0) + 1,
      source: "manual",
      roundName: `Round ${roundNumber}`,
      finishedAt: new Date().toISOString(),
    });
    return heatRow(id);
  }

  // The race log a race race control ran is in, or null for a race any other source recorded.
  function raceLogOf(heatId) {
    return heatRow(heatId)?.raceLog ?? null;
  }

  // Every live frame, and the checkered: the heat this race was already written to, else
  // the latest run of this heat, created only if there is none at all. A finished run is
  // still the right answer for the frames that follow its checkered flag -- they are the
  // same race, not a new one.
  //
  // Creating here, not only at the green flag, is deliberate: a race whose green we never
  // saw (the internet was down, the laptop asleep) is still recorded at its checkered.
  function resolveHeatForLive(race) {
    return feedRun(race, (latest, context) => {
      if (latest.source !== "manual") return latest;
      // The feed never writes to a typed-in race: one with these numbers makes the next run, as
      // a finished one does in startHeatRun.
      return hasBeenRun(latest) ? nextRun(race, context, latest) : claimForFeed(latest);
    });
  }

  // Is this finished heat the same heat run AGAIN in its round, as opposed to the first
  // time it ran? Only that must leave the running order where it is.
  function isRerunOfSameRound(heat) {
    const row = heatRow(heat?.id);
    if (!row) return false;
    if (row.roundNumber == null || row.heatInRound == null) return (row.runNumber || 1) > 1;
    return Boolean(
      get(
        `
          SELECT id FROM heats
           WHERE sessionId = @sessionId AND roundNumber = @roundNumber AND heatInRound = @heatInRound
             AND id != @id
             AND (finishedAt IS NOT NULL OR EXISTS (SELECT 1 FROM v_official_results o WHERE o.heatId = heats.id))
           LIMIT 1
        `,
        { sessionId: row.sessionId, roundNumber: row.roundNumber, heatInRound: row.heatInRound, id: row.id }
      )
    );
  }

  // getHeat returns a single heat with session name and aggregated pilot/lap counts.
  // `roundOrder` is kept as an alias of `roundNumber` for older callers.
  function getHeat(id) {
    if (!id) return null;
    return get(
      `
        SELECT ${HEAT_COLUMNS}
        FROM heats h
        JOIN sessions s ON s.id = h.sessionId
        LEFT JOIN events e ON e.id = h.eventId
${HEAT_STATS_JOIN}
${HEAT_MISMATCH_JOIN}
        WHERE h.id = @id
      `,
      { id }
    );
  }

  // listHeats returns heats for an event, optionally filtered by session, in program
  // order: round, heat within the round, run. Each carries the slot of the event's format it
  // fills, or null.
  function listHeats(eventId = null, sessionId = null) {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) return [];

    const params = { eventId: resolvedEventId };
    let whereClause = "WHERE h.eventId = @eventId";
    if (sessionId) {
      whereClause += " AND h.sessionId = @sessionId";
      params.sessionId = Number(sessionId);
    }

    const slots = ctx.store.slotsByHeat(resolvedEventId);
    const toEnter = penaltiesToEnter(resolvedEventId);
    return query(
      `
        SELECT ${HEAT_COLUMNS}
        FROM heats h
        JOIN sessions s ON s.id = h.sessionId
        LEFT JOIN events e ON e.id = h.eventId
${HEAT_STATS_JOIN}
${HEAT_MISMATCH_JOIN}
        ${whereClause}
        ORDER BY s.orderNumber ASC, h.roundNumber ASC,
                 COALESCE(h.heatInRound, h.sortOrder, h.heatNumber) ASC, h.runNumber ASC, h.id ASC
      `,
      params
    ).map((heat) => ({ ...heat, slot: slots.get(heat.id) || null, penaltiesToEnter: toEnter(heat) }));
  }

  // How many of a race's penalties the race director still has to enter in the timing system and
  // tick off: those neither entered nor withdrawn, in a race judged in advisory mode. A judged
  // race's penalties are applied here, so it has none to enter.
  function penaltiesToEnter(eventId) {
    const open = new Map(
      query(
        `SELECT pe.heatId, COUNT(*) AS n FROM penalties pe JOIN heats h ON h.id = pe.heatId
          WHERE h.eventId = @eventId AND pe.enteredAt IS NULL AND pe.withdrawnAt IS NULL GROUP BY pe.heatId`,
        { eventId }
      ).map((row) => [row.heatId, row.n])
    );
    return (heat) => (open.has(heat.id) && ctx.store.resolveHeatFormat(heat).judging === "advisory" ? open.get(heat.id) : 0);
  }

  // The heat with this key in this session, latest run first. Null when there is none.
  function findHeatByKey(sessionId, roundNumber, heatInRound) {
    if (!sessionId || roundNumber == null || heatInRound == null) return null;
    return latestRun(Number(sessionId), { roundNumber: Number(roundNumber), heatInRound: Number(heatInRound) });
  }

  // Create a heat by hand (Program page).
  //
  // With a round and heat number, the key must be free: asking for Round 3 Heat 2 when it
  // already exists is refused, not silently merged. Without them the heat is unkeyed (a
  // bracket race, say) and is never matched to anything automatically.
  const createHeat = transaction((payload = {}) => {
    let sessionId = payload.sessionId ? Number(payload.sessionId) : null;
    let session = sessionId ? ctx.store.getSession(sessionId) : null;
    let eventId = session?.eventId || ctx.store.resolveEventId(payload.eventId);
    if (!eventId) throw new Error("Event id is required to create a race");

    if (!session) {
      // No session given -- fall back to the event's active session.
      sessionId = ctx.store.resolveActiveSessionId(eventId);
      session = sessionId ? ctx.store.getSession(sessionId) : null;
    }
    if (!session) throw new Error("Session is required to create a race");
    sessionId = session.id;
    eventId = session.eventId;

    const roundNumber =
      toSafeNumber(payload.roundNumber, null) ?? toSafeNumber(payload.roundOrder, null);
    const heatInRound = toSafeNumber(payload.heatInRound, null);
    const roundName = payload.roundName || (roundNumber ? `Round ${roundNumber}` : null) || null;

    if (findHeatByKey(sessionId, roundNumber, heatInRound)) {
      throw new Error(`Round ${roundNumber} race ${heatInRound} already exists in this session`);
    }

    const explicitHeatNumber = toSafeNumber(payload.heatNumber, null);
    if (
      explicitHeatNumber !== null &&
      get("SELECT id FROM heats WHERE sessionId = @sessionId AND heatNumber = @heatNumber", {
        sessionId,
        heatNumber: explicitHeatNumber,
      })
    ) {
      throw new Error(`Race number ${explicitHeatNumber} is already taken in this session`);
    }

    const id = insertHeat({
      eventId,
      sessionId,
      heatNumber: explicitHeatNumber ?? undefined,
      sortOrder: toSafeNumber(payload.sortOrder, null) ?? undefined,
      roundNumber,
      heatInRound,
      source: payload.source || "manual",
      label: payload.label || (heatInRound ? `Heat ${heatInRound}` : ""),
      raceName: payload.raceName || "",
      roundName,
      startedAt: payload.startedAt || null,
      finishedAt: payload.finishedAt || null,
    });

    return getHeat(id);
  });

  // Attaches pilots to a heat that holds no data for them yet -- a blank `results` row
  // each, same shape `recordResult` writes for a normal finish, just with nothing filled in.
  const addPilotsToHeat = transaction((heatId, pilotIds = []) => {
    const heat = getHeat(Number(heatId));
    if (!heat) throw new Error("Race not found");

    const ids = [...new Set((pilotIds || []).map((id) => toSafeNumber(id, null)).filter(Boolean))];
    if (!ids.length) throw new Error("At least one pilot id is required");

    ids.forEach((pilotId) => {
      const pilot = get("SELECT id FROM pilots WHERE id = @id", { id: pilotId });
      if (!pilot) throw new Error(`Pilot ${pilotId} not found`);
      run(
        `
          INSERT INTO results (pilotId, heatId, totalTime, bestLap, scoredLaps)
          VALUES (@pilotId, @heatId, NULL, NULL, NULL)
          ON CONFLICT(pilotId, heatId) DO NOTHING
        `,
        { pilotId, heatId: heat.id }
      );
    });

    return ctx.store.getHeatResults(heat.id);
  });

  const updateHeat = transaction((id, payload = {}) => {
    if (!id) throw new Error("Race id is required");
    const existing = getHeat(id);
    if (!existing) throw new Error("Race not found");

    const updates = [];
    const params = { id };
    if (payload.sessionId !== undefined && Number(payload.sessionId) !== Number(existing.sessionId)) {
      const session = payload.sessionId ? ctx.store.getSession(Number(payload.sessionId)) : null;
      if (!session) throw new Error("Session not found for this race");
      updates.push("sessionId = @sessionId");
      updates.push("eventId = @eventId");
      // The internal slot is per session; a moved heat takes a free one in its new session.
      updates.push("heatNumber = @heatNumber");
      params.sessionId = session.id;
      params.eventId = session.eventId;
      params.heatNumber = nextHeatNumber(session.id);
    }

    [
      ["roundNumber", existing.roundNumber],
      ["heatInRound", existing.heatInRound],
      ["runNumber", existing.runNumber],
    ].forEach(([key, fallback]) => {
      if (payload[key] === undefined) return;
      updates.push(`${key} = @${key}`);
      params[key] =
        payload[key] === null || payload[key] === ""
          ? key === "runNumber"
            ? 1
            : null
          : toSafeNumber(payload[key], fallback);
    });
    if (params.heatInRound !== undefined) {
      updates.push("sortOrder = @sortOrder");
      params.sortOrder = params.heatInRound ?? existing.heatNumber;
    }

    ["label", "raceName", "roundName", "startedAt", "finishedAt"].forEach((key) => {
      if (payload[key] !== undefined) {
        updates.push(`${key} = @${key}`);
        params[key] = payload[key];
      }
    });

    if (!updates.length) return existing;

    try {
      run(`UPDATE heats SET ${updates.join(", ")} WHERE id = @id`, params);
    } catch (error) {
      throw friendlyHeatError(error);
    }

    return getHeat(id);
  });

  const deleteHeat = transaction((id) => {
    if (!id) throw new Error("Race id is required");
    const existing = getHeat(id);
    if (!existing) throw new Error("Race not found");

    // Its saved results and its place in a slot go through their tables' cascades.
    run("DELETE FROM feed_lap_changes WHERE heatId = @heatId", { heatId: id });
    run("DELETE FROM speed_traps WHERE heatId = @heatId", { heatId: id });
    run("DELETE FROM pit_stops WHERE heatId = @heatId", { heatId: id });
    run("DELETE FROM laps WHERE heatId = @heatId", { heatId: id });
    run("DELETE FROM results WHERE heatId = @heatId", { heatId: id });
    run("DELETE FROM heats WHERE id = @id", { id });
    // Last: the cascade into `penalties` fires a trigger that writes the version row back.
    run("DELETE FROM heat_versions WHERE heatId = @id", { id });
    return true;
  });

  // Remove REDUNDANT duplicate runs of a heat -- the copies the old live-feed path left
  // behind (see migration 31). Its checkered frame created a second, unfinished row and
  // wrote that frame's laps into it, and a second checkered frame could finish yet another,
  // so one race often exists two or three times over with the same laps.
  //
  // A run is removed only when NOTHING would be lost: every lap it holds (pilot, lap number,
  // time) and every pilot it has a result for also exist in a run of the same heat that is
  // being kept, and it has no saved result (any version).
  // Anything else is left for a person to judge and reported.
  //
  // Which run is kept: a finished one, then the one holding the most, then the oldest. Survivors
  // are renumbered 1..n in their existing order.
  const tidyDuplicateHeats = transaction((eventId = null, { dryRun = false } = {}) => {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) throw new Error("Event not found");

    const keyed = query(
      `
        SELECT h.id, h.sessionId, h.roundNumber, h.heatInRound, h.runNumber, h.label, h.roundName,
               h.finishedAt,
               EXISTS (SELECT 1 FROM result_versions v WHERE v.heatId = h.id) AS hasVersions,
               (SELECT COUNT(*) FROM laps WHERE heatId = h.id) AS lapRows
        FROM heats h
        WHERE h.eventId = @eventId AND h.roundNumber IS NOT NULL AND h.heatInRound IS NOT NULL
        ORDER BY h.sessionId, h.roundNumber, h.heatInRound, h.runNumber, h.id
      `,
      { eventId: resolvedEventId }
    );

    const lapSet = (heatId) =>
      new Set(
        query("SELECT pilotId, lapNumber, lapTime FROM laps WHERE heatId = @heatId", { heatId }).map(
          (lap) => `${lap.pilotId}:${lap.lapNumber}:${Math.round((lap.lapTime ?? -1) * 1000)}`
        )
      );
    const pilotSet = (heatId) =>
      new Set(
        query(
          "SELECT pilotId FROM results WHERE heatId = @heatId UNION SELECT pilotId FROM laps WHERE heatId = @heatId",
          { heatId }
        ).map((row) => row.pilotId)
      );
    const containedIn = (small, big) => [...small].every((item) => big.has(item));

    const groups = new Map();
    keyed.forEach((row) => {
      const key = `${row.sessionId}:${row.roundNumber}:${row.heatInRound}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(row);
    });

    const removed = [];
    const kept = [];
    groups.forEach((rows) => {
      if (rows.length < 2) return;
      const ranked = [...rows].sort(
        (a, b) =>
          Number(Boolean(b.finishedAt)) - Number(Boolean(a.finishedAt)) ||
          b.lapRows - a.lapRows ||
          a.id - b.id
      );
      const survivors = [];
      ranked.forEach((row) => {
        const protectedRow = row.hasVersions;
        if (!protectedRow && survivors.length) {
          const laps = lapSet(row.id);
          const pilots = pilotSet(row.id);
          const holder = survivors.find(
            (keptRow) => containedIn(laps, keptRow.laps) && containedIn(pilots, keptRow.pilots)
          );
          if (holder) {
            removed.push({
              id: row.id,
              label: row.label,
              roundNumber: row.roundNumber,
              heatInRound: row.heatInRound,
              duplicateOf: holder.id,
            });
            if (!dryRun) deleteHeat(row.id);
            return;
          }
        }
        survivors.push({ ...row, laps: lapSet(row.id), pilots: pilotSet(row.id) });
      });

      // Back into run order for renumbering and the report.
      survivors.sort((a, b) => a.runNumber - b.runNumber || a.id - b.id);
      if (survivors.length > 1) {
        kept.push({
          roundNumber: rows[0].roundNumber,
          heatInRound: rows[0].heatInRound,
          sessionId: rows[0].sessionId,
          heatIds: survivors.map((row) => row.id),
        });
      }
      if (!dryRun) {
        // Two passes so a renumber never collides with a run not yet moved.
        survivors.forEach((row) =>
          run("UPDATE heats SET runNumber = @runNumber WHERE id = @id", { id: row.id, runNumber: -row.id })
        );
        survivors.forEach((row, idx) =>
          run("UPDATE heats SET runNumber = @runNumber WHERE id = @id", { id: row.id, runNumber: idx + 1 })
        );
      }
    });

    return { eventId: resolvedEventId, removed, multiRunHeats: kept };
  });

  // Replaces a saved lap's sectors with the feed's.
  function writeSectors(lapId, sectors) {
    run("DELETE FROM lap_sectors WHERE lapId = @lapId", { lapId });
    (sectors || []).forEach((s, sIdx) => {
      const seconds = toSafeNumber(s.seconds, null);
      run(
        `INSERT INTO lap_sectors (lapId, sectorIndex, timeMs)
         VALUES (@lapId, @sectorIndex, @timeMs)`,
        { lapId, sectorIndex: sIdx + 1, timeMs: seconds === null ? null : seconds * 1000 }
      );
    });
  }

  // Makes a pilot's saved laps in a heat match the feed's lap list: a new lap is added, a lap
  // whose time changed is rewritten, and a lap the feed no longer lists is removed. While a
  // race is on the feed the timing system is the authority on its laps -- it voids a
  // mis-trigger by dropping it and renumbering the laps after it -- so this runs on every
  // racing and checkered frame. Each rewrite and removal is logged in `feed_lap_changes`.
  //
  // Only for a frame of this heat racing or finished: a staging frame lists no laps, and
  // following it would remove them all. Times compare to the millisecond. Laps carry no
  // wall-clock time: no source gives one. An entrant with no lap
  // list at all (null, not empty) leaves the saved laps alone, and a lap in progress (no time
  // yet) is saved once it has one.
  function recordLaps(pilotId, heatId, entrant) {
    if (!Array.isArray(entrant?.laps) || !heatId || !pilotId) return;
    const saved = new Map(
      query("SELECT id, lapNumber, lapTime FROM laps WHERE pilotId = @pilotId AND heatId = @heatId", {
        pilotId,
        heatId,
      }).map((row) => [row.lapNumber, row])
    );
    const toMs = (seconds) => (Number.isFinite(seconds) ? Math.round(seconds * 1000) : null);
    const logChange = (lapNumber, fromSeconds, toSeconds) =>
      run(
        `INSERT INTO feed_lap_changes (heatId, pilotId, lapNumber, fromMs, toMs)
         VALUES (@heatId, @pilotId, @lapNumber, @fromMs, @toMs)`,
        { heatId, pilotId, lapNumber, fromMs: toMs(fromSeconds), toMs: toMs(toSeconds) }
      );
    const listed = new Set();

    entrant.laps.forEach((lap) => {
      if (!Number.isFinite(lap.seconds)) return;
      const lapNumber = lap.number;
      const lapTime = lap.seconds;
      const sectors = lap.sectors;
      listed.add(lapNumber);
      const row = saved.get(lapNumber);
      if (!row) {
        const { lastInsertRowid } = run(
          "INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, @lapTime, @lapNumber)",
          { pilotId, heatId, lapTime, lapNumber }
        );
        writeSectors(lastInsertRowid, sectors);
        return;
      }
      if (toMs(row.lapTime) === toMs(lapTime)) return;
      run("UPDATE laps SET lapTime = @lapTime WHERE id = @id", { id: row.id, lapTime });
      writeSectors(row.id, sectors);
      logChange(lapNumber, row.lapTime, lapTime);
    });

    saved.forEach((row, lapNumber) => {
      if (listed.has(lapNumber)) return;
      writeSectors(row.id, []);
      run("DELETE FROM laps WHERE id = @id", { id: row.id });
      logChange(lapNumber, row.lapTime, null);
    });
  }

  // An entrant's result as the source scored it, replacing any held.
  function recordResult(pilotId, heatId, entrant) {
    if (!heatId || !entrant || !pilotId) return;

    const lapTimes = (entrant.laps || []).map((lap) => lap.seconds);
    const bestLap =
      lapTimes.length > 0
        ? lapTimes.filter((n) => typeof n === "number").sort((a, b) => a - b)[0]
        : null;

    run(
      `
        INSERT INTO results (pilotId, heatId, totalTime, bestLap, scoredLaps, feedPosition, didNotStart)
        VALUES (@pilotId, @heatId, @totalTime, @bestLap, @scoredLaps, @feedPosition, @didNotStart)
        ON CONFLICT(pilotId, heatId) DO UPDATE SET
          totalTime = excluded.totalTime,
          bestLap = excluded.bestLap,
          scoredLaps = excluded.scoredLaps,
          feedPosition = excluded.feedPosition,
          didNotStart = excluded.didNotStart
      `,
      {
        pilotId,
        heatId,
        totalTime: entrant.totalSeconds,
        bestLap,
        // The official count, kept even when it disagrees with the laps we hold -- the
        // disagreement IS the signal that the race director corrected this pilot. See
        // migration 21; standings resolve the two in `getStandings`.
        scoredLaps: entrant.scoredLaps,
        // Only breaks ties our own figures can't; see migration 40.
        feedPosition: entrant.position,
        didNotStart: entrant.didNotStart ? 1 : 0,
      }
    );
  }

  // Stores the pilot's speed traps or pit stops for the heat (`kind`, an entrant's list),
  // replacing any already held. Replaced, not appended: a finish is recorded again when the feed
  // amends it or the source restarts on a checkered frame, and each time the feed's list is the
  // whole race. A list the source didn't give (null) leaves what is held.
  function recordSpans(kind, pilotId, heatId, entrant) {
    const spans = entrant?.[kind];
    if (!heatId || !pilotId || !Array.isArray(spans)) return;
    const { table, numberColumn, valueColumn, valueOf } = SPANS[kind];

    run(`DELETE FROM ${table} WHERE pilotId = @pilotId AND heatId = @heatId`, { pilotId, heatId });
    const insert = getDb().prepare(
      `INSERT INTO ${table} (pilotId, heatId, lapStart, lapFinish, ${numberColumn}, ${valueColumn})
       VALUES (@pilotId, @heatId, @lapStart, @lapFinish, @number, @value)`
    );
    spans.forEach((span) => {
      insert.run({ pilotId, heatId, lapStart: span.lapStart, lapFinish: span.lapFinish, number: span.number, value: valueOf(span) });
    });
  }

  // A resolved race's laps while it is under way (docs/normalized-schema.md, "The resolved
  // race"), for each entrant matched to one of our pilots. The laps follow the source while it
  // is racing or finished -- from the green flag until the next race is staged, which is when
  // the race leaves the feed; the race director's edits after the checkered arrive in that
  // window. Staging and arming list no laps and never touch saved ones.
  const recordRaceProgress = transaction((race) => {
    const { heatId, state } = race?.race || {};
    if (!heatId || (state !== "racing" && state !== "finished")) return;
    race.entrants.forEach((entrant) => {
      if (entrant.pilotId != null) recordLaps(entrant.pilotId, heatId, entrant);
    });
  });

  // A resolved race's finish: recorded in its heat -- the finish stamp, each matched pilot's
  // laps, result, speed traps and pit stops -- and counted in the slot it fills. Returns the
  // heat, or null for a race with none.
  const recordRaceFinish = transaction((race) => {
    const heat = heatRow(race?.race?.heatId);
    if (!heat) return null;

    // Reaching here IS the checkered flag, and that is the only finish signal there is: a race
    // frame states no finish time, so the finish is stamped on our clock.
    //
    // Load-bearing, not bookkeeping: `startHeatRun` treats an unfinished, lapless run of the
    // same heat as an aborted start and re-arms it. Without a finish stamp a genuine re-run
    // would be taken for a false start instead of getting its own run.
    run("UPDATE heats SET finishedAt = COALESCE(finishedAt, @finishedAt) WHERE id = @id", {
      id: heat.id,
      finishedAt: new Date().toISOString(),
    });

    race.entrants.forEach((entrant) => {
      if (entrant.pilotId == null) return;
      recordLaps(entrant.pilotId, heat.id, entrant);
      recordResult(entrant.pilotId, heat.id, entrant);
      recordSpans("speedTraps", entrant.pilotId, heat.id, entrant);
      recordSpans("pitStops", entrant.pilotId, heat.id, entrant);
    });

    // This is the checkered, so the race fills its slot and the running order moves on. Never
    // let the format break ingest: the laps are the load-bearing write here, and a race that
    // didn't count shows up in the format's checks for the operator to place by hand.
    if (race.race.slotKey) {
      try {
        ctx.store.fillRaceSlot(heat, race.race.slotKey);
      } catch (error) {
        console.warn("[format] could not count the race:", error.message);
      }
    }

    return heat;
  });

  return {
    startHeatRun,
    startControlledRun,
    createTypedInRace,
    raceLogOf,
    resolveHeatForLive,
    isRerunOfSameRound,
    getHeat,
    listHeats,
    findHeatByKey,
    tidyDuplicateHeats,
    createHeat,
    addPilotsToHeat,
    updateHeat,
    deleteHeat,
    recordRaceFinish,
    recordRaceProgress,
    recordLaps,
  };
};
