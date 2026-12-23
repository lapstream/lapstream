const { toSafeNumber } = require("./utils");

// Penalties: what the head judge decides when a flag is upheld (docs/design/judging-penalties.md).
// Each event has its own list to pick from (`penalty_types`), and a penalty is one pilot's in one
// race. Judging never edits a lap: in advisory mode a penalty is a note for the race director to
// enter in the timing system and tick off; in judged mode it is applied on top of the timing
// figures. A penalty keeps its own copy of the name, kind and amount, so editing the list never
// rewrites a decision already made.
const KINDS = new Set(["laps", "seconds", "lap", "dq"]);
// Kinds with an amount: laps off the count, or seconds on the time.
const COUNTED = new Set(["laps", "seconds"]);

module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  // An event's penalty list, in the order the head judge sees it.
  function listPenaltyTypes(eventId) {
    return query("SELECT id, eventId, name, kind, amount, sortOrder FROM penalty_types WHERE eventId = @eventId ORDER BY sortOrder, id", {
      eventId: Number(eventId),
    });
  }

  function getPenaltyType(id) {
    return get("SELECT id, eventId, name, kind, amount, sortOrder FROM penalty_types WHERE id = @id", { id: Number(id) }) || null;
  }

  // A list entry as stored, or a refusal saying what is wrong with it. `laps` and `seconds`
  // carry a positive whole amount; `lap` and `dq` none. Names are unique within the event.
  function penaltyTypeFields(eventId, payload, ownId = null) {
    const name = String(payload.name || "").trim();
    if (!name) throw new Error("A penalty needs a name");
    const kind = String(payload.kind || "");
    if (!KINDS.has(kind)) throw new Error(`Unknown kind of penalty "${kind}"`);
    const amount = COUNTED.has(kind) ? toSafeNumber(payload.amount, null) : null;
    if (COUNTED.has(kind) && !(Number.isInteger(amount) && amount > 0)) {
      throw new Error(kind === "laps" ? "Say how many laps it takes off" : "Say how many seconds it adds");
    }
    const clash = get(
      "SELECT id FROM penalty_types WHERE eventId = @eventId AND name = @name COLLATE NOCASE AND id IS NOT @ownId",
      { eventId, name, ownId }
    );
    if (clash) throw new Error(`The list already has a penalty called "${name}"`);
    return { name, kind, amount };
  }

  // Adds an entry to the end of an event's list.
  const createPenaltyType = transaction((eventId, payload = {}) => {
    const id = Number(eventId);
    if (!ctx.store.getEvent(id)) throw new Error("Event not found");
    const fields = penaltyTypeFields(id, payload);
    const next = (get("SELECT MAX(sortOrder) AS last FROM penalty_types WHERE eventId = @id", { id })?.last ?? -1) + 1;
    const created = run(
      "INSERT INTO penalty_types (eventId, name, kind, amount, sortOrder) VALUES (@eventId, @name, @kind, @amount, @sortOrder)",
      { eventId: id, ...fields, sortOrder: next }
    );
    return getPenaltyType(created.lastInsertRowid);
  });

  // Changes an entry. Penalties already decided keep what they were given.
  const updatePenaltyType = transaction((id, payload = {}) => {
    const existing = getPenaltyType(id);
    if (!existing) throw new Error("No such penalty on the list");
    const fields = penaltyTypeFields(existing.eventId, { ...existing, ...payload }, existing.id);
    run("UPDATE penalty_types SET name = @name, kind = @kind, amount = @amount WHERE id = @id", { id: existing.id, ...fields });
    return getPenaltyType(existing.id);
  });

  // Takes an entry off the list. Penalties already decided keep their own copy.
  const deletePenaltyType = transaction((id) => {
    if (!getPenaltyType(id)) throw new Error("No such penalty on the list");
    run("DELETE FROM penalty_types WHERE id = @id", { id: Number(id) });
    return { id: Number(id) };
  });

  function getPenalty(id) {
    return get("SELECT * FROM penalties WHERE id = @id", { id: Number(id) }) || null;
  }

  // The flagged pilot's lap a `lap` penalty strikes out, or a refusal when the number names no
  // lap they flew.
  function struckLap(flag, lapNumber) {
    const number = toSafeNumber(lapNumber, null);
    const lap = Number.isInteger(number)
      ? get("SELECT lapNumber, lapTime FROM v_laps WHERE heatId = @heatId AND pilotId = @pilotId AND lapNumber = @number", {
          heatId: flag.heatId,
          pilotId: flag.pilotId,
          number,
        })
      : null;
    if (!lap) throw new Error("Say which of the pilot's laps doesn't count");
    return lap;
  }

  // Upholds a flag with a penalty from its event's list, for the pilot in the race it was
  // raised in. A `lap` penalty names the lap, and keeps that lap's time so it still finds the
  // lap if the feed renumbers. The flag is closed as penalised.
  const confirmFlag = transaction((flagId, { typeId, lapNumber = null, decidedBy = null } = {}) => {
    const flag = ctx.store.getJudgingEvent(Number(flagId));
    if (!flag) throw new Error("No such flag");
    if (!flag.heatId || !flag.pilotId) throw new Error("This flag isn't tied to a pilot in a race");
    ctx.store.refuseLockedRace(flag.heatId);
    const type = getPenaltyType(typeId);
    const heat = ctx.store.getHeat(flag.heatId);
    if (!type || !heat || type.eventId !== heat.eventId) throw new Error("Pick a penalty from this event's list");
    const lap = type.kind === "lap" ? struckLap(flag, lapNumber) : null;
    const created = run(
      `
        INSERT INTO penalties (heatId, pilotId, flagId, typeId, name, kind, amount, lapNumber, lapTimeMs, decidedBy)
        VALUES (@heatId, @pilotId, @flagId, @typeId, @name, @kind, @amount, @lapNumber, @lapTimeMs, @decidedBy)
      `,
      {
        heatId: flag.heatId,
        pilotId: flag.pilotId,
        flagId: flag.id,
        typeId: type.id,
        name: type.name,
        kind: type.kind,
        amount: type.amount,
        lapNumber: lap ? lap.lapNumber : null,
        lapTimeMs: lap && Number.isFinite(lap.lapTime) ? Math.round(lap.lapTime * 1000) : null,
        decidedBy: decidedBy ? String(decidedBy) : null,
      }
    );
    ctx.store.updateJudgingEvent(flag.id, { status: "penalised", resolvedBy: decidedBy, resolvedAt: new Date().toISOString() });
    return getPenalty(created.lastInsertRowid);
  });

  // Undoes a penalty: it stays on the record as withdrawn, and its flag opens again for the
  // head judge to decide afresh.
  const withdrawPenalty = transaction((id) => {
    const penalty = getPenalty(id);
    if (!penalty) throw new Error("No such penalty");
    if (penalty.withdrawnAt) throw new Error("That penalty is already withdrawn");
    ctx.store.refuseLockedRace(penalty.heatId);
    run("UPDATE penalties SET withdrawnAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = @id", { id: penalty.id });
    if (penalty.flagId) ctx.store.updateJudgingEvent(penalty.flagId, { status: "flagged", resolvedBy: null, resolvedAt: null });
    return getPenalty(penalty.id);
  });

  // The race director's tick in advisory mode: the penalty has been entered in the timing system.
  const setPenaltyEntered = transaction((id, entered = true) => {
    const penalty = getPenalty(id);
    if (!penalty) throw new Error("No such penalty");
    if (penalty.withdrawnAt) throw new Error("That penalty was withdrawn");
    run(
      `UPDATE penalties SET enteredAt = ${entered ? "strftime('%Y-%m-%dT%H:%M:%fZ','now')" : "NULL"} WHERE id = @id`,
      { id: penalty.id }
    );
    return getPenalty(penalty.id);
  });

  // A race's penalties, in the order they were decided, withdrawn ones included, each with
  // its pilot's name.
  function listPenalties(heatId) {
    return query(
      `
        SELECT pe.id, pe.heatId, pe.pilotId, p.name AS pilotName, pe.flagId, pe.name, pe.kind,
               pe.amount, pe.lapNumber, pe.lapTimeMs, pe.decidedBy, pe.decidedAt, pe.enteredAt, pe.withdrawnAt
          FROM penalties pe
          LEFT JOIN pilots p ON p.id = pe.pilotId
         WHERE pe.heatId = @heatId
         ORDER BY pe.id
      `,
      { heatId: Number(heatId) }
    );
  }

  // The pilots with a flag still waiting on the head judge in a race: what the overlays show
  // as under review.
  function underReviewPilotIds(heatId) {
    if (!heatId) return [];
    return query(
      "SELECT DISTINCT pilotId FROM judging_events WHERE heatId = @heatId AND pilotId IS NOT NULL AND status = 'flagged' ORDER BY pilotId",
      { heatId: Number(heatId) }
    ).map((row) => String(row.pilotId));
  }

  // Whether judging is done with an advisory race: no flag waiting on the head judge, and
  // every standing penalty ticked as entered in the timing system, whose result is the one
  // published.
  function advisoryJudgingDone(heatId) {
    const params = { heatId: Number(heatId) };
    const waiting = get("SELECT 1 AS n FROM judging_events WHERE heatId = @heatId AND status = 'flagged' LIMIT 1", params);
    const unentered = get(
      "SELECT 1 AS n FROM penalties WHERE heatId = @heatId AND withdrawnAt IS NULL AND enteredAt IS NULL LIMIT 1",
      params
    );
    return !waiting && !unentered;
  }

  return {
    listPenaltyTypes,
    getPenaltyType,
    createPenaltyType,
    updatePenaltyType,
    deletePenaltyType,
    getPenalty,
    confirmFlag,
    withdrawPenalty,
    setPenaltyEntered,
    listPenalties,
    underReviewPilotIds,
    advisoryJudgingDone,
  };
};
