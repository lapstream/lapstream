// What has been changed by hand in each event's line-ups (formatEngine/handChanges.js), and the steps to undo it one
// change at a time (services/handEdits.js).
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  // An event's hand changes, as the format engine reads them.
  function getHandChanges(eventId) {
    const handChanges = {};
    const ofDraw = (nodeId) => (handChanges[nodeId] = handChanges[nodeId] || { pins: {}, withdrawn: [], sinceDealt: {}, undealt: [] });
    query("SELECT nodeId, pilotId, lineupKey, withdrawn, seatDealt, placedAt FROM hand_changes WHERE eventId = @eventId ORDER BY pilotId", { eventId }).forEach((row) => {
      const changes = ofDraw(row.nodeId);
      const p = String(row.pilotId);
      if (row.lineupKey !== null) changes.pins[p] = row.lineupKey;
      if (row.withdrawn) changes.withdrawn.push(p);
      if (row.seatDealt !== null) changes.sinceDealt[p] = { seat: JSON.parse(row.seatDealt), placedAt: row.placedAt };
    });
    query("SELECT nodeId, lineupKey FROM undealt_lineups WHERE eventId = @eventId", { eventId }).forEach((row) => ofDraw(row.nodeId).undealt.push(row.lineupKey));
    return handChanges;
  }

  // Makes an event's hand changes `handChanges`, in getHandChanges' shape.
  const saveHandChanges = transaction((eventId, handChanges) => {
    ["hand_changes", "undealt_lineups"].forEach((table) => run(`DELETE FROM ${table} WHERE eventId = @eventId`, { eventId }));
    Object.entries(handChanges).forEach(([nodeId, { pins, withdrawn, sinceDealt, undealt }]) => {
      new Set([...Object.keys(pins), ...withdrawn, ...Object.keys(sinceDealt)]).forEach((p) =>
        run(
          `INSERT INTO hand_changes (eventId, nodeId, pilotId, lineupKey, withdrawn, seatDealt, placedAt)
           VALUES (@eventId, @nodeId, @pilotId, @lineupKey, @withdrawn, @seatDealt, @placedAt)`,
          {
            eventId,
            nodeId,
            pilotId: Number(p),
            lineupKey: pins[p] ?? null,
            withdrawn: withdrawn.includes(p) ? 1 : 0,
            seatDealt: sinceDealt[p] ? JSON.stringify(sinceDealt[p].seat) : null,
            placedAt: sinceDealt[p]?.placedAt ?? null,
          }
        )
      );
      undealt.forEach((lineupKey) => run("INSERT INTO undealt_lineups (eventId, nodeId, lineupKey) VALUES (@eventId, @nodeId, @lineupKey)", { eventId, nodeId, lineupKey }));
    });
  });

  // Keeps the step that undoes a change by hand: the draw, what the change did (`note`), and where its `pilots` were before.
  function addHandStep(eventId, { nodeId, note, pilots }) {
    run("INSERT INTO hand_change_steps (eventId, nodeId, note, pilots) VALUES (@eventId, @nodeId, @note, @pilots)", { eventId, nodeId, note, pilots: JSON.stringify(pilots) });
  }

  // The step that undoes an event's last change by hand, or null when there is none left.
  function lastHandStep(eventId) {
    const row = get("SELECT id, nodeId, note, pilots FROM hand_change_steps WHERE eventId = @eventId ORDER BY id DESC LIMIT 1", { eventId });
    return row ? { ...row, pilots: JSON.parse(row.pilots) } : null;
  }

  // Forgets a step, once undone.
  function dropHandStep(id) {
    run("DELETE FROM hand_change_steps WHERE id = @id", { id });
  }

  // Forgets the steps of the draws a format doesn't have.
  function pruneHandSteps(eventId, graph) {
    query("SELECT DISTINCT nodeId FROM hand_change_steps WHERE eventId = @eventId", { eventId })
      .filter(({ nodeId }) => !Object.prototype.hasOwnProperty.call(graph.nodes, nodeId))
      .forEach(({ nodeId }) => run("DELETE FROM hand_change_steps WHERE eventId = @eventId AND nodeId = @nodeId", { eventId, nodeId }));
  }

  return { getHandChanges, saveHandChanges, addHandStep, lastHandStep, dropHandStep, pruneHandSteps };
};
