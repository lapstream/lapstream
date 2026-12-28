const { withTimersMoved } = require("../../shared/timingPoints.mjs");
const { courseLine } = require("../../shared/trackLine.mjs");
const { createNamedTable } = require("./namedTable");
const { drawnIn, columnsOf } = require("./trackRows");

// Where each timing point of a course was put, by id: its obstacle's place, or its own.
function timingPlaces({ course, obstacles, loneTimingPoints }) {
  const at = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle.at]));
  const passes = course.filter(({ timingPoint }) => timingPoint).map(({ timingPoint, obstacle }) => [timingPoint, at.get(obstacle)]);
  return new Map([...passes, ...loneTimingPoints.map((point) => [point.id, point.at])]);
}

// The tracks saved by name, for any event to take a copy of (migration 90, docs/design/track-page.md, 10). Their
// layout images are files, which the routes copy.
module.exports = (ctx) => {
  const { get, query } = ctx.db;
  const saved = createNamedTable(ctx.db, "saved_tracks", "saved track");

  // The saved tracks by name, each with the line it makes and how many obstacles are on it.
  function listSavedTracks() {
    return query("SELECT * FROM saved_tracks ORDER BY name COLLATE NOCASE").map((row) => {
      const drawn = drawnIn(row);
      return { id: row.id, name: row.name, obstacles: drawn.obstacles.length, points: courseLine(drawn, row.aspect).points, aspect: row.aspect };
    });
  }

  // Saves the event's track under `name`; with `replace`, over one already called that. Returns its id.
  function saveTrackAs(eventId, name, options) {
    const track = ctx.store.getEventTrack(eventId);
    if (!track?.course.length) throw new Error("There's no track drawn for this event yet.");
    return saved.save(name, { ...columnsOf(track), layoutExt: track.layoutExt }, options);
  }

  // Puts a copy of a saved track in place of the event's own. A timing point races here have been timed at that
  // the copy has somewhere else counts as a new place, as sector times are only compared over the same stretch of
  // track. One the event's track no longer has keeps its id, so that going back to an earlier track brings its
  // records back.
  const copySavedTrack = ctx.db.transaction((eventId, id) => {
    const row = get("SELECT * FROM saved_tracks WHERE id = @id", { id });
    if (!row) throw Object.assign(new Error("That saved track doesn't exist."), { status: 404, code: "NOT_FOUND" });
    const copy = drawnIn(row);
    const [here, there] = [ctx.store.getEventTrack(eventId), copy].map((track) => (track ? timingPlaces(track) : new Map()));
    const elsewhere = ctx.store.timedPointIds(eventId).filter((point) => here.has(point) && there.has(point) && String(here.get(point)) !== String(there.get(point)));
    ctx.store.saveEventTrack(eventId, { ...withTimersMoved(copy, elsewhere).plan, aspect: row.aspect });
    ctx.store.setEventTrackLayout(eventId, row.layoutExt, row.aspect);
  });

  return { listSavedTracks, saveTrackAs, renameSavedTrack: saved.rename, deleteSavedTrack: saved.remove, copySavedTrack };
};
