// The lights a club owns (migration 92): one list, whatever the event, as the pilots are. Each is known by its
// controller's hardware address, `id`, since the router can change the network one.

// Where a light can be, or null for not in use (docs/design/track-page.md, 13).
const PLACES = ["course", "stands", "floor"];

module.exports = (ctx) => {
  const { run, query } = ctx.db;

  const listLights = () => query("SELECT id, name, address, leds, place FROM lights ORDER BY addedAt, id");

  // Adds a light, or takes the details of one already there, which stays where it is.
  function saveLight({ id, name, address, leds }) {
    run(
      `INSERT INTO lights (id, name, address, leds, place) VALUES (@id, @name, @address, @leds, 'course')
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, address = excluded.address, leds = excluded.leds`,
      { id, name, address, leds }
    );
  }

  function changing({ changes }) {
    if (!changes) throw Object.assign(new Error("That light isn't in the list."), { status: 404, code: "NOT_FOUND" });
  }

  function placeLight(id, place) {
    if (place !== null && !PLACES.includes(place)) throw new Error(`Where a light is, is one of ${PLACES.join(", ")}, or null for not in use`);
    changing(run("UPDATE lights SET place = @place WHERE id = @id", { id, place }));
  }

  const removeLight = (id) => changing(run("DELETE FROM lights WHERE id = @id", { id }));

  return { listLights, saveLight, placeLight, removeLight };
};
