const { toSafeNumber, eventListFilter } = require("./utils");

// Build judging data access helpers around a raceStore DB context.
module.exports = (ctx) => {
  const { transaction, run, get, query } = ctx.db;

  // Fetch a single judging event with clip metadata when available.
  function getJudgingEvent(id) {
    if (!id) return null;
    return get(
      `
        SELECT
          id,
          eventId,
          sessionId,
          heatId,
          pilotId,
          lapIdx,
          timestamp,
          reason,
          severity,
          status,
          createdBy,
          createdBySessionId,
          createdAt,
          updatedAt,
          resolvedBy,
          resolvedAt,
          note,
          clipViewed,
          clipStatus,
          clipPath,
          clipError,
          clipStartMs,
          clipEndMs,
          recordingId,
          markerOffsetMs
        FROM judging_events
        WHERE id = @id
      `,
      { id }
    );
  }

  // List judging events for the active event with optional filters. A flag raised on a race
  // marked Not a race is left out, as nothing reads that race.
  function listJudgingEvents(filters = {}) {
    const resolvedEventId = ctx.store.resolveEventId(filters.eventId);
    if (!resolvedEventId) return [];
    const { where, params } = eventListFilter(resolvedEventId, filters, { ids: ["sessionId", "heatId", "pilotId"], text: ["status"] });
    where.push("NOT EXISTS (SELECT 1 FROM heats h WHERE h.id = judging_events.heatId AND h.notARace = 1)");

    return query(
      `
        SELECT
          id,
          eventId,
          sessionId,
          heatId,
          pilotId,
          lapIdx,
          timestamp,
          reason,
          severity,
          status,
          createdBy,
          createdBySessionId,
          createdAt,
          updatedAt,
          resolvedBy,
          resolvedAt,
          note,
          clipViewed,
          clipStatus,
          clipPath,
          clipError,
          clipStartMs,
          clipEndMs,
          recordingId,
          markerOffsetMs
        FROM judging_events
        WHERE ${where.join(" AND ")}
        ORDER BY createdAt ASC
      `,
      params
    );
  }

  // Create a judging event row with optional clip metadata fields.
  const createJudgingEvent = transaction((payload = {}) => {
    const resolvedEventId = ctx.store.resolveEventId(payload.eventId);
    if (!resolvedEventId) throw new Error("Event id is required");

    const params = {
      eventId: resolvedEventId,
      sessionId: toSafeNumber(payload.sessionId, null),
      heatId: toSafeNumber(payload.heatId, null),
      pilotId: toSafeNumber(payload.pilotId, null),
      lapIdx: toSafeNumber(payload.lapIdx, null),
      timestamp: toSafeNumber(payload.timestamp, null),
      reason: payload.reason ? String(payload.reason) : null,
      severity: payload.severity ? String(payload.severity) : null,
      status: payload.status ? String(payload.status) : "flagged",
      createdBy: payload.createdBy || null,
      createdBySessionId: toSafeNumber(payload.createdBySessionId, null),
      clipViewed: payload.clipViewed ? 1 : 0,
      clipStatus: payload.clipStatus ? String(payload.clipStatus) : null,
      clipPath: payload.clipPath ? String(payload.clipPath) : null,
      clipError: payload.clipError ? String(payload.clipError) : null,
      clipStartMs: toSafeNumber(payload.clipStartMs, null),
      clipEndMs: toSafeNumber(payload.clipEndMs, null),
      recordingId: toSafeNumber(payload.recordingId, null),
      markerOffsetMs: toSafeNumber(payload.markerOffsetMs, null),
    };

    const res = run(
      `
        INSERT INTO judging_events (
          eventId,
          sessionId,
          heatId,
          pilotId,
          lapIdx,
          timestamp,
          reason,
          severity,
          status,
          createdBy,
          createdBySessionId,
          clipViewed,
          clipStatus,
          clipPath,
          clipError,
          clipStartMs,
          clipEndMs,
          recordingId,
          markerOffsetMs
        )
        VALUES (
          @eventId,
          @sessionId,
          @heatId,
          @pilotId,
          @lapIdx,
          @timestamp,
          @reason,
          @severity,
          @status,
          @createdBy,
          @createdBySessionId,
          @clipViewed,
          @clipStatus,
          @clipPath,
          @clipError,
          @clipStartMs,
          @clipEndMs,
          @recordingId,
          @markerOffsetMs
        )
      `,
      params
    );

    return getJudgingEvent(res.lastInsertRowid);
  });

  // Update judging events, including clip status fields when provided.
  const updateJudgingEvent = transaction((id, payload = {}) => {
    if (!id) throw new Error("Judging event id is required");
    const existing = getJudgingEvent(id);
    if (!existing) throw new Error("Judging event not found");

    const updates = [];
    const params = { id };

    if (payload.sessionId !== undefined) {
      updates.push("sessionId = @sessionId");
      params.sessionId = toSafeNumber(payload.sessionId, null);
    }
    if (payload.pilotId !== undefined) {
      updates.push("pilotId = @pilotId");
      params.pilotId = toSafeNumber(payload.pilotId, null);
    }
    if (payload.lapIdx !== undefined) {
      updates.push("lapIdx = @lapIdx");
      params.lapIdx = toSafeNumber(payload.lapIdx, null);
    }
    if (payload.timestamp !== undefined) {
      updates.push("timestamp = @timestamp");
      params.timestamp = toSafeNumber(payload.timestamp, null);
    }
    if (payload.reason !== undefined) {
      updates.push("reason = @reason");
      params.reason = payload.reason ? String(payload.reason) : null;
    }
    if (payload.severity !== undefined) {
      updates.push("severity = @severity");
      params.severity = payload.severity ? String(payload.severity) : null;
    }
    if (payload.status !== undefined) {
      updates.push("status = @status");
      params.status = payload.status ? String(payload.status) : null;
    }
    if (payload.createdBy !== undefined) {
      updates.push("createdBy = @createdBy");
      params.createdBy = payload.createdBy ? String(payload.createdBy) : null;
    }
    if (payload.resolvedBy !== undefined) {
      updates.push("resolvedBy = @resolvedBy");
      params.resolvedBy = payload.resolvedBy ? String(payload.resolvedBy) : null;
    }
    if (payload.resolvedAt !== undefined) {
      updates.push("resolvedAt = @resolvedAt");
      params.resolvedAt = payload.resolvedAt ? String(payload.resolvedAt) : null;
    }
    if (payload.note !== undefined) {
      updates.push("note = @note");
      params.note = payload.note ? String(payload.note) : null;
    }
    if (payload.clipViewed !== undefined) {
      updates.push("clipViewed = @clipViewed");
      params.clipViewed = payload.clipViewed ? 1 : 0;
    }
    if (payload.clipStatus !== undefined) {
      updates.push("clipStatus = @clipStatus");
      params.clipStatus = payload.clipStatus ? String(payload.clipStatus) : null;
    }
    if (payload.clipPath !== undefined) {
      updates.push("clipPath = @clipPath");
      params.clipPath = payload.clipPath ? String(payload.clipPath) : null;
    }
    if (payload.clipError !== undefined) {
      updates.push("clipError = @clipError");
      params.clipError = payload.clipError ? String(payload.clipError) : null;
    }
    if (payload.clipStartMs !== undefined) {
      updates.push("clipStartMs = @clipStartMs");
      params.clipStartMs = toSafeNumber(payload.clipStartMs, null);
    }
    if (payload.clipEndMs !== undefined) {
      updates.push("clipEndMs = @clipEndMs");
      params.clipEndMs = toSafeNumber(payload.clipEndMs, null);
    }

    if (!updates.length) return existing;

    updates.push("updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')");

    run(
      `
        UPDATE judging_events
        SET ${updates.join(", ")}
        WHERE id = @id
      `,
      params
    );

    return getJudgingEvent(id);
  });

  // Fetch a single relay stint by id; derived end time is not stored.
  function getRelayStint(id) {
    if (!id) return null;
    return get(
      `
        SELECT
          id,
          eventId,
          sessionId,
          teamId,
          pilotId,
          effectiveAt,
          createdBy,
          createdAt,
          updatedAt
        FROM relay_stints
        WHERE id = @id
      `,
      { id }
    );
  }

  // List relay stints for the active event with optional filters; ordered by effectiveAt.
  function listRelayStints(filters = {}) {
    const resolvedEventId = ctx.store.resolveEventId(filters.eventId);
    if (!resolvedEventId) return [];
    const { where, params } = eventListFilter(resolvedEventId, filters, { ids: ["sessionId", "teamId", "pilotId"] });

    return query(
      `
        SELECT
          id,
          eventId,
          sessionId,
          teamId,
          pilotId,
          effectiveAt,
          createdBy,
          createdAt,
          updatedAt
        FROM relay_stints
        WHERE ${where.join(" AND ")}
        ORDER BY effectiveAt ASC
      `,
      params
    );
  }

  // Create a relay stint using the effectiveAt timestamp as the start anchor.
  const createRelayStint = transaction((payload = {}) => {
    const resolvedEventId = ctx.store.resolveEventId(payload.eventId);
    if (!resolvedEventId) throw new Error("Event id is required");

    const teamId = toSafeNumber(payload.teamId, null);
    const pilotId = toSafeNumber(payload.pilotId, null);
    const effectiveAt = toSafeNumber(payload.effectiveAt, null);

    if (!teamId) throw new Error("Team id is required");
    if (!pilotId) throw new Error("Pilot id is required");
    if (!Number.isFinite(effectiveAt)) throw new Error("effectiveAt is required");

    const params = {
      eventId: resolvedEventId,
      sessionId: toSafeNumber(payload.sessionId, null),
      teamId,
      pilotId,
      effectiveAt,
      createdBy: payload.createdBy || null,
    };

    const res = run(
      `
        INSERT INTO relay_stints (
          eventId,
          sessionId,
          teamId,
          pilotId,
          effectiveAt,
          createdBy
        )
        VALUES (
          @eventId,
          @sessionId,
          @teamId,
          @pilotId,
          @effectiveAt,
          @createdBy
        )
      `,
      params
    );

    return getRelayStint(res.lastInsertRowid);
  });

  // Update relay stint metadata; does not allow manual end timestamps.
  const updateRelayStint = transaction((id, payload = {}) => {
    if (!id) throw new Error("Relay stint id is required");
    const existing = getRelayStint(id);
    if (!existing) throw new Error("Relay stint not found");

    const updates = [];
    const params = { id };

    if (payload.sessionId !== undefined) {
      updates.push("sessionId = @sessionId");
      params.sessionId = toSafeNumber(payload.sessionId, null);
    }
    if (payload.teamId !== undefined) {
      updates.push("teamId = @teamId");
      params.teamId = toSafeNumber(payload.teamId, null);
    }
    if (payload.pilotId !== undefined) {
      updates.push("pilotId = @pilotId");
      params.pilotId = toSafeNumber(payload.pilotId, null);
    }
    if (payload.effectiveAt !== undefined) {
      updates.push("effectiveAt = @effectiveAt");
      params.effectiveAt = toSafeNumber(payload.effectiveAt, null);
    }
    if (payload.createdBy !== undefined) {
      updates.push("createdBy = @createdBy");
      params.createdBy = payload.createdBy ? String(payload.createdBy) : null;
    }

    if (!updates.length) return existing;

    updates.push("updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')");

    run(
      `
        UPDATE relay_stints
        SET ${updates.join(", ")}
        WHERE id = @id
      `,
      params
    );

    return getRelayStint(id);
  });

  return {
    getJudgingEvent,
    listJudgingEvents,
    createJudgingEvent,
    updateJudgingEvent,
    getRelayStint,
    listRelayStints,
    createRelayStint,
    updateRelayStint,
  };
};
