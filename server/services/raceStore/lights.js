const { openingCount } = require("../../shared/openings.mjs");

// The lights a club owns (migration 92): one list, whatever the event, as the pilots are. Each is known by its
// controller's hardware address, `id`, since the router can change the network one. Which gate one is on is each
// event's own (migration 93).

// Where a light can be, or null for not in use (docs/design/track-page.md, 13).
const PLACES = ["course", "stands", "floor"];

const refusal = (message, status, code) => Object.assign(new Error(message), { status, code });

module.exports = (ctx) => {
  const { run, query } = ctx.db;

  // Every light, with `at`, the gate it is on at the event, `{ obstacle, level }`: null for none, and with no event.
  // The gate may have been taken off the course since.
  const listLights = (eventId = null) =>
    query(
      `SELECT id, name, address, leds, place, obstacle, level
         FROM lights LEFT JOIN light_gates ON lightId = id AND eventId = @eventId
        ORDER BY addedAt, id`,
      { eventId }
    ).map(({ obstacle, level, ...light }) => ({ ...light, at: obstacle ? { obstacle, level } : null }));

  // Adds a light, or takes the details of one already there, which stays where it is.
  function saveLight({ id, name, address, leds }) {
    run(
      `INSERT INTO lights (id, name, address, leds, place) VALUES (@id, @name, @address, @leds, 'course')
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, address = excluded.address, leds = excluded.leds`,
      { id, name, address, leds }
    );
  }

  function changing({ changes }) {
    if (!changes) throw refusal("That light isn't in the list.", 404, "NOT_FOUND");
  }

  const offItsGate = (id, eventId) => run("DELETE FROM light_gates WHERE lightId = @id AND eventId = @eventId", { id, eventId });

  // Puts a light on the gate `at` of the event's course, in place of any light already there.
  function putOnGate(id, { obstacle, level } = {}, eventId) {
    const gate = ctx.store.getEventTrack(eventId)?.obstacles.find((each) => each.id === obstacle);
    if (!gate || !Number.isInteger(level) || level < 1 || level > openingCount(gate)) throw new Error("That gate isn't on the event's track. If you have just put it there, save the track first.");
    run("DELETE FROM light_gates WHERE eventId = @eventId AND obstacle = @obstacle AND level = @level", { eventId, obstacle, level });
    run("INSERT INTO light_gates (eventId, lightId, obstacle, level) VALUES (@eventId, @id, @obstacle, @level)", { eventId, id, obstacle, level });
  }

  // Says where a light is: its `place`, and on the course which gate it is on at the event, `at`, or none.
  const placeLight = ctx.db.transaction((id, place, { at = null, eventId = null } = {}) => {
    if (place !== null && !PLACES.includes(place)) throw new Error(`Where a light is, is one of ${PLACES.join(", ")}, or null for not in use`);
    if (at && place !== "course") throw new Error("Only a light on the course is on a gate");
    changing(run("UPDATE lights SET place = @place WHERE id = @id", { id, place }));
    offItsGate(id, eventId);
    if (at) putOnGate(id, at, eventId);
  });

  // Gives the place of the light `id` at the event to the light `by`, and takes `id` out of use.
  const replaceLight = ctx.db.transaction((id, by, eventId) => {
    const lights = listLights(eventId);
    const [was, now] = [id, by].map((each) => lights.find((light) => light.id === each));
    if (!was || !now) throw refusal("That light isn't in the list.", 404, "NOT_FOUND");
    if (was === now) throw new Error("A light can't take its own place");
    placeLight(id, null, { eventId });
    placeLight(by, was.place, { at: was.at, eventId });
  });

  const removeLight = (id) => changing(run("DELETE FROM lights WHERE id = @id", { id }));

  const copyLightGates = (eventId, toId) =>
    run("INSERT INTO light_gates (eventId, lightId, obstacle, level) SELECT @toId, lightId, obstacle, level FROM light_gates WHERE eventId = @eventId", { eventId, toId });

  return { listLights, saveLight, placeLight, replaceLight, removeLight, copyLightGates };
};
