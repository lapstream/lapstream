const { toSafeNumber } = require("./utils");

module.exports = (ctx) => {
  const { transaction, run, get, query } = ctx.db;
  const raceTypes = new Set(["individual", "team"]);

  function normalizeRaceType(value) {
    return raceTypes.has(value) ? value : "individual";
  }

  function getSession(id) {
    if (!id) return null;
    return get(
      `
        SELECT s.id, s.eventId, s.name, s.orderNumber, s.createdAt,
          s.raceType, s.isActive,
          e.name as eventName, e.isActive as eventIsActive
        FROM sessions s
        JOIN events e ON e.id = s.eventId
        WHERE s.id = @id
      `,
      { id }
    );
  }

  function getSessionByOrder(eventId, orderNumber) {
    if (!eventId || orderNumber === undefined || orderNumber === null) return null;
    return get(
      `
        SELECT id, eventId, name, orderNumber, createdAt, raceType, isActive
        FROM sessions
        WHERE eventId = @eventId AND orderNumber = @orderNumber
      `,
      { eventId, orderNumber }
    );
  }

  // The active session an event's races attach to. Exactly one session per event is
  // active at a time (partial unique index idx_sessions_active), mirroring events. If
  // an event somehow has sessions but none marked active, the earliest is promoted; if
  // it has none at all, a default is created -- so this always resolves to an id for a
  // real event.
  function getActiveSession(eventId = null) {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) return null;
    const active = get(
      "SELECT id FROM sessions WHERE eventId = @eventId AND isActive = 1 LIMIT 1",
      { eventId: resolvedEventId }
    );
    if (active?.id) return getSession(active.id);
    const earliest = get(
      "SELECT id FROM sessions WHERE eventId = @eventId ORDER BY orderNumber ASC, id ASC LIMIT 1",
      { eventId: resolvedEventId }
    );
    if (earliest?.id) {
      run("UPDATE sessions SET isActive = 1 WHERE id = @id", { id: earliest.id });
      return getSession(earliest.id);
    }
    return createSession(resolvedEventId, { orderNumber: 1, name: "Session 1", isActive: true });
  }

  function resolveActiveSessionId(eventId = null) {
    return getActiveSession(eventId)?.id || null;
  }

  const setActiveSession = transaction((id) => {
    if (!id) throw new Error("Session id is required");
    const session = getSession(id);
    if (!session) throw new Error("Session not found");
    run("UPDATE sessions SET isActive = 0 WHERE eventId = @eventId", { eventId: session.eventId });
    run("UPDATE sessions SET isActive = 1 WHERE id = @id", { id });
    return getSession(id);
  });

  function resolveSessionId(preferredSessionId = null, eventId = null) {
    if (preferredSessionId) return Number(preferredSessionId);
    return resolveActiveSessionId(eventId);
  }

  function listSessions(eventId = null) {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) return [];
    return query(
      `
        SELECT
          s.id,
          s.eventId,
          s.name,
          s.orderNumber,
          s.raceType,
          s.isActive,
          s.stopAfterRound,
          s.stopMode,
          s.pinnedSlot,
          s.createdAt,
          COUNT(h.id) as heatCount
        FROM sessions s
        LEFT JOIN heats h ON h.sessionId = s.id
        WHERE s.eventId = @eventId
        GROUP BY s.id
        ORDER BY s.orderNumber ASC
      `,
      { eventId: resolvedEventId }
    );
  }

  function ensureSession(eventId, orderNumber = 1, name = null) {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) return null;

    const existing = getSessionByOrder(resolvedEventId, orderNumber || 1);
    if (existing) return existing;

    const sessionName = name || `Session ${orderNumber || 1}`;
    return createSession(resolvedEventId, { orderNumber: orderNumber || 1, name: sessionName });
  }

  const createSession = transaction((eventId, payload = {}) => {
    const resolvedEventId = ctx.store.resolveEventId(eventId);
    if (!resolvedEventId) throw new Error("Event id is required to create a session");

    const orderNumber = toSafeNumber(payload.orderNumber, null);
    const nextOrder =
      orderNumber ||
      (get(
        "SELECT COALESCE(MAX(orderNumber), 0) + 1 as next FROM sessions WHERE eventId = @eventId",
        { eventId: resolvedEventId }
      )?.next || 1);
    const name = (payload.name || "").trim() || `Session ${nextOrder}`;
    const raceType = normalizeRaceType(payload.raceType);
    // The first session of an event is active by default; an explicit isActive:true wins
    // regardless. Only one session per event may be active, so clear the others first.
    const hasActive = get(
      "SELECT id FROM sessions WHERE eventId = @eventId AND isActive = 1 LIMIT 1",
      { eventId: resolvedEventId }
    );
    const makeActive = payload.isActive === true || !hasActive;
    if (makeActive) {
      run("UPDATE sessions SET isActive = 0 WHERE eventId = @eventId", { eventId: resolvedEventId });
    }

    const res = run(
      `
        INSERT INTO sessions (eventId, name, orderNumber, raceType, isActive)
        VALUES (@eventId, @name, @orderNumber, @raceType, @isActive)
      `,
      {
        eventId: resolvedEventId,
        name,
        orderNumber: nextOrder,
        raceType,
        isActive: makeActive ? 1 : 0,
      }
    );

    return getSession(res.lastInsertRowid);
  });

  const updateSession = transaction((id, payload = {}) => {
    if (!id) throw new Error("Session id is required");
    const existing = getSession(id);
    if (!existing) throw new Error("Session not found");

    const updates = [];
    const params = { id };

    if (payload.name !== undefined) {
      updates.push("name = @name");
      params.name = (payload.name || "").trim();
    }
    if (payload.orderNumber !== undefined && payload.orderNumber !== null) {
      updates.push("orderNumber = @orderNumber");
      params.orderNumber = toSafeNumber(payload.orderNumber, existing.orderNumber);
    }
    if (payload.raceType !== undefined) {
      updates.push("raceType = @raceType");
      params.raceType = normalizeRaceType(payload.raceType);
    }
    // Activating a session deactivates the event's others (handled after the update);
    // deactivating directly is not offered -- switch by activating a different one.
    const makeActive = payload.isActive === true;
    if (makeActive) {
      updates.push("isActive = 1");
    }

    if (!updates.length) return existing;

    run(
      `
        UPDATE sessions
        SET ${updates.join(", ")}
        WHERE id = @id
      `,
      params
    );

    if (makeActive) {
      run("UPDATE sessions SET isActive = 0 WHERE eventId = @eventId AND id != @id", {
        eventId: existing.eventId,
        id,
      });
    }

    return getSession(id);
  });

  // Puts `sessionIds` (all of one event) in that running order by handing them their own order
  // numbers back, smallest first, so sessions outside the list keep theirs. Through negative
  // numbers first, since (eventId, orderNumber) is unique and a swap would otherwise collide.
  const reorderSessions = transaction((eventId, sessionIds) => {
    const numbers = sessionIds.map((id) => getSession(id)?.orderNumber);
    if (numbers.some((n) => n == null)) throw new Error("Session not found");
    const sorted = [...numbers].sort((a, b) => a - b);
    sessionIds.forEach((id, i) => run("UPDATE sessions SET orderNumber = @temp WHERE id = @id AND eventId = @eventId", { id, eventId, temp: -(i + 1) }));
    sessionIds.forEach((id, i) => run("UPDATE sessions SET orderNumber = @orderNumber WHERE id = @id", { id, orderNumber: sorted[i] }));
  });

  // Deleting a session takes its heats (and their laps / results / traps / stops) with
  // it -- the same cascade `deleteEvent` and `deleteHeat` already do. The active session
  // is protected: activate another first. Callers that care about data loss should warn
  // the user; `getSession(id).heatCount`-style info is on `listSessions`.
  const deleteSession = transaction((id) => {
    if (!id) throw new Error("Session id is required");
    const existing = getSession(id);
    if (!existing) throw new Error("Session not found");

    if (existing.isActive) {
      throw new Error("Cannot delete the active session. Activate another session first.");
    }
    // The event's format would be left naming a session that no longer exists.
    const format = ctx.store.getFormat(existing.eventId);
    if (format && (format.graph.frames || []).some((frame) => Number(frame.sessionId) === existing.id)) {
      throw new Error("This session runs part of the event's format. Take it out of the format first.");
    }

    // Through deleteHeat, the one list of what belongs to a heat.
    query("SELECT id FROM heats WHERE sessionId = @sessionId", { sessionId: id }).forEach((h) => ctx.store.deleteHeat(h.id));

    run("DELETE FROM sessions WHERE id = @id", { id });
    return true;
  });

  return {
    getSession,
    getSessionByOrder,
    getActiveSession,
    resolveActiveSessionId,
    setActiveSession,
    resolveSessionId,
    listSessions,
    ensureSession,
    createSession,
    updateSession,
    reorderSessions,
    deleteSession,
  };
};
