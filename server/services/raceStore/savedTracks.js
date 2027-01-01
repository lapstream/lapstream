const { withTimersMoved } = require("../../shared/timingPoints.mjs");
const { createNamedTable, refusal } = require("./namedTable");
const { drawnIn, columnsOf } = require("./trackRows");

// Where each timing point of a course was put, by id: its obstacle's place, or its own.
function timingPlaces({ course, obstacles, loneTimingPoints }) {
  const at = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle.at]));
  const passes = course.filter(({ timingPoint }) => timingPoint).map(({ timingPoint, obstacle }) => [timingPoint, at.get(obstacle)]);
  return new Map([...passes, ...loneTimingPoints.map((point) => [point.id, point.at])]);
}

// Whether an event's track `e` is drawn the same as a saved one `s`, in SQL.
const ALIKE = `e.courseJson = s.courseJson AND e.obstaclesJson = s.obstaclesJson AND e.loneTimingPointsJson = s.loneTimingPointsJson
  AND e.aspect = s.aspect AND e.sizeJson IS s.sizeJson AND e.layoutExt IS s.layoutExt`;

// The tracks saved by name, for any event to take a copy of (migration 90, docs/design/track-page.md, 10). Their
// layout images are files, which the routes copy.
module.exports = (ctx) => {
  const { run, get, query } = ctx.db;
  const saved = createNamedTable(ctx.db, "saved_tracks", "saved track");

  // Every saved track and every event's own with something drawn, as their rows have them, for the track library
  // (trackLibrary.js). An event's has its `name`, its `location` and when its last race finished, as `lastRaceAt`: by
  // the finish, as the start can come from another timing system's clock.
  function storedTracks() {
    return {
      saved: query("SELECT * FROM saved_tracks ORDER BY id"),
      events: query(
        `SELECT t.*, e.name, e.location,
                (SELECT MAX(h.finishedAt) FROM heats h WHERE h.eventId = t.eventId AND h.notARace = 0) AS lastRaceAt
           FROM event_tracks t JOIN events e ON e.id = t.eventId
          WHERE t.courseJson != '[]'
          ORDER BY t.eventId`
      ),
    };
  }

  const keepSavedAs = (eventId, id) => run("UPDATE event_tracks SET savedTrackId = @id WHERE eventId = @eventId", { eventId, id });

  // The saved track the event's own was last saved as or copied from, `{ id, name, same }`: `same` is whether the two
  // are still alike, but for what is in their layout images, which only the routes can read. Null for none, or one
  // since deleted.
  function savedTrackOf(eventId) {
    const row = get(
      `SELECT s.id, s.name, ${ALIKE} AS same
         FROM event_tracks e JOIN saved_tracks s ON s.id = e.savedTrackId
        WHERE e.eventId = @eventId`,
      { eventId }
    );
    return row ? { ...row, same: Boolean(row.same) } : null;
  }

  // Saves the event's track under `name`; with `replace`, over one already called that. Returns its id. Other events
  // with the same track, never saved, are then kept as it too, as All tracks shows them as one.
  const saveTrackAs = ctx.db.transaction((eventId, name, options) => {
    const track = ctx.store.getEventTrack(eventId);
    if (!track?.course.length) throw new Error("There's no track drawn for this event yet.");
    const id = saved.save(name, { ...columnsOf(track), layoutExt: track.layoutExt }, options);
    keepSavedAs(eventId, id);
    run(
      `UPDATE event_tracks AS e SET savedTrackId = @id
        WHERE savedTrackId IS NULL AND EXISTS (SELECT 1 FROM saved_tracks s WHERE s.id = @id AND ${ALIKE})`,
      { id }
    );
    return id;
  });

  // Puts a copy of a track in place of the event's own: the saved one `savedTrackId`, or that of the event `from`. A
  // timing point races here have been timed at that the copy has somewhere else counts as a new place, as sector times
  // are only compared over the same stretch of track. One the event's track no longer has keeps its id, so that going
  // back to an earlier track brings its records back.
  const copyTrack = ctx.db.transaction((eventId, { savedTrackId, from }) => {
    const row = savedTrackId
      ? get("SELECT *, id AS savedTrackId FROM saved_tracks WHERE id = @savedTrackId", { savedTrackId })
      : get("SELECT * FROM event_tracks WHERE eventId = @from AND courseJson != '[]'", { from });
    if (!row) throw refusal(savedTrackId ? "That saved track doesn't exist." : "That event has no track drawn.", 404, "NOT_FOUND");
    const copy = drawnIn(row);
    const [here, there] = [ctx.store.getEventTrack(eventId), copy].map((track) => (track ? timingPlaces(track) : new Map()));
    const elsewhere = ctx.store.timedPointIds(eventId).filter((point) => here.has(point) && there.has(point) && String(here.get(point)) !== String(there.get(point)));
    ctx.store.saveEventTrack(eventId, { ...withTimersMoved(copy, elsewhere).plan, aspect: row.aspect });
    ctx.store.setEventTrackLayout(eventId, row.layoutExt, row.aspect);
    keepSavedAs(eventId, row.savedTrackId);
  });

  return { storedTracks, savedTrackOf, keepSavedAs, saveTrackAs, renameSavedTrack: saved.rename, deleteSavedTrack: saved.remove, copyTrack };
};
