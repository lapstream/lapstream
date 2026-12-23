// Sessions whose results are locked (docs/design/scoring-again.md, "Locking a session's results").
// Every lock and unlock is a row of `results_locks`, kept; a session's newest says how it stands.
module.exports = (ctx) => {
  const { transaction, run, get, query } = ctx.db;

  // Locks a session's results, or unlocks them (`locked` false), as `by` (a name, or null).
  function setResultsLock(sessionId, { locked, by = null }) {
    run("INSERT INTO results_locks (sessionId, locked, changedBy) VALUES (@sessionId, @locked, @by)", { sessionId, locked: locked ? 1 : 0, by });
  }

  // An event's sessions with locked results, by session id: { by, at }, who locked them and when.
  function lockedSessions(eventId) {
    const rows = query(
      `SELECT l.sessionId, l.changedBy, l.changedAt FROM results_locks l JOIN sessions s ON s.id = l.sessionId
        WHERE s.eventId = @eventId AND l.locked = 1 AND l.id = (SELECT MAX(id) FROM results_locks WHERE sessionId = l.sessionId)`,
      { eventId }
    );
    return new Map(rows.map((row) => [row.sessionId, { by: row.changedBy, at: row.changedAt }]));
  }

  // The frames of an event's format (`graph`, as it stands unless given) whose sessions' results
  // are locked. Asked on every feed tick, so the format is read only once a session is locked.
  function lockedFrames(eventId, graph = null) {
    const locked = lockedSessions(eventId);
    if (!locked.size) return [];
    const frames = (graph ?? ctx.store.getFormat(eventId)?.graph)?.frames || [];
    return frames.filter((frame) => frame.sessionId != null && locked.has(Number(frame.sessionId)));
  }

  // The session whose locked results race `heatId` is part of, or null: that of its slot, wherever
  // the race was flown. A race in no slot counts nowhere, so is never locked.
  function lockedSessionOfRace(heatId) {
    const slot = get("SELECT eventId, slotKey FROM slot_races WHERE heatId = @heatId", { heatId });
    const frame = slot && lockedFrames(slot.eventId).find(({ nodes }) => (nodes || []).includes(slot.slotKey.split(":")[0]));
    return frame ? ctx.store.getSession(Number(frame.sessionId)) : null;
  }

  // Throws where race `heatId`'s results are locked, before anything changes them.
  function refuseLockedRace(heatId) {
    const session = lockedSessionOfRace(heatId);
    if (session) throw Object.assign(new Error(`${session.name}'s results are locked. Unlock them to change this race.`), { status: 409, code: "RESULTS_LOCKED" });
  }

  // Runs `work`, answering what it does, with its writes kept together: none are if it throws.
  const keptTogether = (work) => transaction(work)();

  return { keptTogether, setResultsLock, lockedSessions, lockedFrames, lockedSessionOfRace, refuseLockedRace };
};
