// An event's logo, its sponsors and its scene picture, for the overlays (migrations 73 and 78).
// The images themselves are files the routes keep (routes/branding.js); these rows hold what the
// overlays lay out from: each logo's natural size, read from the file, the sponsors' names and
// order, and when the scene picture was stored.
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  const SPONSOR = "id, eventId, name, position, width, height, updatedAt";

  const sponsorName = (name) => {
    const trimmed = typeof name === "string" ? name.trim() : "";
    if (!trimmed) throw new Error("A sponsor needs a name");
    return trimmed;
  };

  // The event's logo ({ width, height, updatedAt }), or null with none.
  function getEventLogo(eventId) {
    if (!eventId) return null;
    return get("SELECT width, height, updatedAt FROM event_logos WHERE eventId = @eventId", { eventId }) || null;
  }

  // Records the event's logo, newly written, at its natural size.
  function setEventLogo(eventId, { width, height }) {
    if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
    run(
      `
        INSERT INTO event_logos (eventId, width, height) VALUES (@eventId, @width, @height)
        ON CONFLICT(eventId) DO UPDATE SET width = excluded.width, height = excluded.height,
          updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      `,
      { eventId, width, height }
    );
    return getEventLogo(eventId);
  }

  function removeEventLogo(eventId) {
    run("DELETE FROM event_logos WHERE eventId = @eventId", { eventId });
  }

  // The event's own scene picture ({ updatedAt }), or null when the overlays draw the theme's. No
  // size: it is drawn to cover the canvas, whatever its shape.
  function getEventSceneImage(eventId) {
    if (!eventId) return null;
    const row = get("SELECT sceneImageUpdatedAt AS updatedAt FROM events WHERE id = @eventId", { eventId });
    return row?.updatedAt ? { updatedAt: row.updatedAt } : null;
  }

  // Records the event's scene picture as newly written.
  function setEventSceneImage(eventId) {
    if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
    run("UPDATE events SET sceneImageUpdatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = @eventId", { eventId });
    return getEventSceneImage(eventId);
  }

  function removeEventSceneImage(eventId) {
    run("UPDATE events SET sceneImageUpdatedAt = NULL WHERE id = @eventId", { eventId });
  }

  // The event's sponsors, in the order the overlays draw them.
  function listSponsors(eventId) {
    if (!eventId) return [];
    return query(`SELECT ${SPONSOR} FROM event_sponsors WHERE eventId = @eventId ORDER BY position, id`, { eventId });
  }

  function getSponsor(id) {
    if (!id) return null;
    return get(`SELECT ${SPONSOR} FROM event_sponsors WHERE id = @id`, { id }) || null;
  }

  // A new sponsor, last in the event's order, with its logo's natural size.
  function createSponsor(eventId, { name, width, height }) {
    if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
    const { next } = get("SELECT COALESCE(MAX(position), 0) + 1 AS next FROM event_sponsors WHERE eventId = @eventId", { eventId });
    const { lastInsertRowid } = run(
      "INSERT INTO event_sponsors (eventId, name, position, width, height) VALUES (@eventId, @name, @position, @width, @height)",
      { eventId, name: sponsorName(name), position: next, width, height }
    );
    return getSponsor(Number(lastInsertRowid));
  }

  // Renames a sponsor (`name`), or records its newly written logo (`width` and `height`).
  function updateSponsor(id, { name, width, height } = {}) {
    if (!getSponsor(id)) throw new Error("Sponsor not found");
    if (name !== undefined) run("UPDATE event_sponsors SET name = @name WHERE id = @id", { id, name: sponsorName(name) });
    if (width !== undefined) {
      run("UPDATE event_sponsors SET width = @width, height = @height, updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = @id", { id, width, height });
    }
    return getSponsor(id);
  }

  function deleteSponsor(id) {
    run("DELETE FROM event_sponsors WHERE id = @id", { id });
  }

  // Puts the event's sponsors in the order of `ids`, which must name each of them once.
  const reorderSponsors = transaction((eventId, ids) => {
    const current = listSponsors(eventId).map((s) => s.id);
    const wanted = (Array.isArray(ids) ? ids : []).map(Number);
    if (wanted.length !== current.length || new Set(wanted).size !== wanted.length || !wanted.every((id) => current.includes(id))) {
      throw new Error("The order must list each of the event's sponsors once");
    }
    wanted.forEach((id, idx) => run("UPDATE event_sponsors SET position = @position WHERE id = @id", { id, position: idx + 1 }));
    return listSponsors(eventId);
  });

  // Copies event `from`'s logo, sponsors (in the same order) and scene picture to event `to`
  // (duplicating an event). Their files are the route's to copy.
  function copyBranding(from, to) {
    const logo = getEventLogo(from);
    if (logo) setEventLogo(to, logo);
    if (getEventSceneImage(from)) setEventSceneImage(to);
    listSponsors(from).forEach((sponsor) => createSponsor(to, sponsor));
  }

  return {
    getEventLogo,
    setEventLogo,
    removeEventLogo,
    getEventSceneImage,
    setEventSceneImage,
    removeEventSceneImage,
    listSponsors,
    getSponsor,
    createSponsor,
    updateSponsor,
    deleteSponsor,
    reorderSponsors,
    copyBranding,
  };
};
