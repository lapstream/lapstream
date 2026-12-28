const { STARTER_LOOK } = require("../../shared/looks.mjs");
const { normalizeLook } = require("../lookShape");
const { createNamedTable } = require("./namedTable");

// What the lights do at each event (server/shared/looks.mjs): each has a look of its own, and those saved by name
// are for any event to take a copy of, as saved tracks are (migrations 92 and 93).
module.exports = (ctx) => {
  const { run, get, query } = ctx.db;
  const saved = createNamedTable(ctx.db, "saved_looks", "saved look");

  // The event's look: the starter's until someone changes it. Null for no such event.
  function getEventLook(eventId) {
    const row = get("SELECT lookJson FROM events WHERE id = @eventId", { eventId });
    if (!row) return null;
    return row.lookJson ? JSON.parse(row.lookJson) : STARTER_LOOK;
  }

  function setEventLook(eventId, look) {
    if (!ctx.store.getEvent(eventId)) throw Object.assign(new Error("Event not found"), { status: 404, code: "NOT_FOUND" });
    run("UPDATE events SET lookJson = @look WHERE id = @eventId", { eventId, look: JSON.stringify(normalizeLook(look)) });
    return getEventLook(eventId);
  }

  const listSavedLooks = () => query("SELECT id, name, momentsJson, leader FROM saved_looks ORDER BY name COLLATE NOCASE").map(({ momentsJson, ...row }) => ({ ...row, moments: JSON.parse(momentsJson) }));

  // Saves the event's look under `name`, which it then goes by at the event too. Returns its id.
  const saveLookAs = ctx.db.transaction((eventId, name, options) => {
    const look = getEventLook(eventId);
    if (!look) throw new Error("Say which event's look to save.");
    const id = saved.save(name, { momentsJson: JSON.stringify(look.moments), leader: look.leader }, options);
    setEventLook(eventId, { ...look, name: get("SELECT name FROM saved_looks WHERE id = @id", { id }).name });
    return id;
  });

  return { getEventLook, setEventLook, listSavedLooks, saveLookAs, renameSavedLook: saved.rename, deleteSavedLook: saved.remove };
};
