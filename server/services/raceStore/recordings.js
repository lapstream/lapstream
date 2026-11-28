const { toSafeNumber, eventListFilter } = require("./utils");

// Build race-recording data access helpers around a raceStore DB context. One row per
// continuous per-race ffmpeg capture -- see server/services/raceRecording.js for the
// service that drives these through their lifecycle (recording -> complete/failed).
module.exports = (ctx) => {
  const { transaction, run, get, query } = ctx.db;

  function getRecording(id) {
    if (!id) return null;
    return get(
      `
        SELECT
          id, eventId, sessionId, roundLabel, heatLabel,
          startedAtMs, endedAtMs, fileName, filePath,
          status, hadAbort, errorMessage, createdAt, updatedAt
        FROM race_recordings
        WHERE id = @id
      `,
      { id }
    );
  }

  // List recordings for the active event, newest first, with optional session filter.
  function listRecordings(filters = {}) {
    const resolvedEventId = ctx.store.resolveEventId(filters.eventId);
    if (!resolvedEventId) return [];
    const { where, params } = eventListFilter(resolvedEventId, filters, { ids: ["sessionId"], text: ["status"] });

    return query(
      `
        SELECT
          id, eventId, sessionId, roundLabel, heatLabel,
          startedAtMs, endedAtMs, fileName, filePath,
          status, hadAbort, errorMessage, createdAt, updatedAt
        FROM race_recordings
        WHERE ${where.join(" AND ")}
        ORDER BY startedAtMs DESC
      `,
      params
    );
  }

  // The in-progress recording for an event, if any -- at most one at a time by design
  // (single camera/ffmpeg input; the lifecycle controller cuts the previous one short
  // before starting a new one). Used both to attach new markers to it and to guard
  // against starting a second recording concurrently.
  function getActiveRecording(eventId) {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) return null;
    return get(
      `
        SELECT
          id, eventId, sessionId, roundLabel, heatLabel,
          startedAtMs, endedAtMs, fileName, filePath,
          status, hadAbort, errorMessage, createdAt, updatedAt
        FROM race_recordings
        WHERE eventId = @eventId AND status = 'recording'
        ORDER BY startedAtMs DESC
        LIMIT 1
      `,
      { eventId: resolvedEventId }
    );
  }

  const createRecording = transaction((payload = {}) => {
    const resolvedEventId = ctx.store.resolveEventId(payload.eventId);
    if (!resolvedEventId) throw new Error("Event id is required");
    const startedAtMs = toSafeNumber(payload.startedAtMs, null);
    if (!Number.isFinite(startedAtMs)) throw new Error("startedAtMs is required");

    const params = {
      eventId: resolvedEventId,
      sessionId: toSafeNumber(payload.sessionId, null),
      roundLabel: payload.roundLabel ? String(payload.roundLabel) : null,
      heatLabel: payload.heatLabel ? String(payload.heatLabel) : null,
      startedAtMs,
      fileName: payload.fileName ? String(payload.fileName) : null,
      filePath: payload.filePath ? String(payload.filePath) : null,
      status: payload.status ? String(payload.status) : "recording",
    };

    const res = run(
      `
        INSERT INTO race_recordings (
          eventId, sessionId, roundLabel, heatLabel, startedAtMs, fileName, filePath, status
        )
        VALUES (
          @eventId, @sessionId, @roundLabel, @heatLabel, @startedAtMs, @fileName, @filePath, @status
        )
      `,
      params
    );

    return getRecording(res.lastInsertRowid);
  });

  const updateRecording = transaction((id, payload = {}) => {
    if (!id) throw new Error("Recording id is required");
    const existing = getRecording(id);
    if (!existing) throw new Error("Recording not found");

    const updates = [];
    const params = { id };

    if (payload.endedAtMs !== undefined) {
      updates.push("endedAtMs = @endedAtMs");
      params.endedAtMs = toSafeNumber(payload.endedAtMs, null);
    }
    if (payload.fileName !== undefined) {
      updates.push("fileName = @fileName");
      params.fileName = payload.fileName ? String(payload.fileName) : null;
    }
    if (payload.filePath !== undefined) {
      updates.push("filePath = @filePath");
      params.filePath = payload.filePath ? String(payload.filePath) : null;
    }
    if (payload.status !== undefined) {
      updates.push("status = @status");
      params.status = payload.status ? String(payload.status) : null;
    }
    if (payload.hadAbort !== undefined) {
      updates.push("hadAbort = @hadAbort");
      params.hadAbort = payload.hadAbort ? 1 : 0;
    }
    if (payload.errorMessage !== undefined) {
      updates.push("errorMessage = @errorMessage");
      params.errorMessage = payload.errorMessage ? String(payload.errorMessage) : null;
    }

    if (!updates.length) return existing;

    updates.push("updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')");

    run(
      `
        UPDATE race_recordings
        SET ${updates.join(", ")}
        WHERE id = @id
      `,
      params
    );

    return getRecording(id);
  });

  return {
    getRecording,
    listRecordings,
    getActiveRecording,
    createRecording,
    updateRecording,
  };
};
