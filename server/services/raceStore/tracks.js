const { normalizeCourse, normalizeSize, normalizeTrackAspect } = require("../trackShape");
const { passesOf } = require("../../shared/leaderTrail.mjs");
const { courseLine } = require("../../shared/trackLine.mjs");
const { drawnIn, columnsOf } = require("./trackRows");

// An event's track: its course (server/shared/trackLine.mjs) and the shape of the area it is drawn on
// (migrations 51 and 89). One per event; it goes with the event. The layout image is a file, which the routes
// keep.
module.exports = (ctx) => {
  const { run, get, query } = ctx.db;

  const rowOf = (eventId) => get("SELECT courseJson, obstaclesJson, loneTimingPointsJson, aspect, sizeJson, layoutExt FROM event_tracks WHERE eventId = @eventId", { eventId });

  // The line of the track last worked out, and the row it was for: race control and the feed ask for the
  // same one on every frame, and it only changes when someone edits it.
  let latest = { row: null, line: null };
  function lineOf(row, drawn) {
    const key = JSON.stringify(row);
    if (latest.row !== key) latest = { row: key, line: courseLine(drawn, row.aspect) };
    return latest.line;
  }

  // The event's track, `{ course, obstacles, loneTimingPoints, aspect, size, layoutExt }`, with the line worked
  // out from it: its `points`, and every one of its `timingPoints` as `{ id, along }` in the order the lap meets
  // them, none until there are the three points a loop needs. Null before anything is drawn or a layout chosen.
  function getEventTrack(eventId) {
    if (!eventId) return null;
    const row = rowOf(eventId);
    if (!row) return null;
    const drawn = drawnIn(row);
    const { points, timingPoints } = lineOf(row, drawn);
    return { ...drawn, points, timingPoints, aspect: row.aspect, layoutExt: row.layoutExt };
  }

  // Every pass of the event's lap, as shared/leaderTrail.mjs has them.
  function eventPasses(eventId) {
    const row = rowOf(eventId);
    if (!row) return [];
    const drawn = drawnIn(row);
    return passesOf(drawn, lineOf(row, drawn));
  }

  // Writes `columns` of the event's track, keeping the rest of it.
  function write(eventId, columns) {
    const names = Object.keys(columns);
    run(
      `
        INSERT INTO event_tracks (eventId, ${names.join(", ")})
        VALUES (@eventId, ${names.map((name) => `@${name}`).join(", ")})
        ON CONFLICT(eventId) DO UPDATE SET
          ${names.map((name) => `${name} = excluded.${name}`).join(", ")},
          updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      `,
      { eventId, ...columns }
    );
  }

  // Saves the course, the drawing area's aspect and its real size, keeping any layout image. A track drawn on a map that
  // had been cleared is a new one, so it is no longer kept as a saved track, unless Undo has put that one back.
  function saveEventTrack(eventId, { aspect, size, ...drawn } = {}) {
    if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
    const wasEmpty = rowOf(eventId)?.courseJson === "[]";
    write(eventId, columnsOf({ ...normalizeCourse(drawn), aspect: normalizeTrackAspect(aspect), size: normalizeSize(size) }));
    if (wasEmpty && drawn.course.length && !ctx.store.savedTrackOf(eventId)?.same) ctx.store.keepSavedAs(eventId, null);
    return getEventTrack(eventId);
  }

  // Records a newly written layout image: its type, and its aspect, which the drawing area takes
  // from now on. A course already drawn keeps its fractions, so a layout of another shape
  // stretches it.
  function setEventTrackLayout(eventId, layoutExt, aspect) {
    write(eventId, { aspect: normalizeTrackAspect(aspect), layoutExt });
    return getEventTrack(eventId);
  }

  // The ids of the event's timing points, in course order, or null until its track has the three points a
  // loop needs: with no line there is nowhere for one to be.
  function timingPointIds(eventId) {
    const track = getEventTrack(eventId);
    return track?.points.length >= 3 ? track.timingPoints.map(({ id }) => id) : null;
  }

  // The ids of the timing points where any of the event's races has a split timed, so moving one is a
  // question of whether its timer has moved too.
  function timedPointIds(eventId) {
    const splits = query(
      `SELECT DISTINCT h.timingPointsJson, s.sectorIndex
         FROM lap_sectors s JOIN laps l ON l.id = s.lapId JOIN heats h ON h.id = l.heatId
        WHERE h.eventId = @eventId AND h.timingPointsJson IS NOT NULL AND s.timeMs IS NOT NULL`,
      { eventId }
    );
    // A sector runs between two points, and has a time only when both were passed.
    const ids = splits.flatMap(({ timingPointsJson, sectorIndex }) => JSON.parse(timingPointsJson).slice(Math.max(0, sectorIndex - 2), sectorIndex));
    return [...new Set(ids.filter(Boolean))];
  }

  return { getEventTrack, eventPasses, saveEventTrack, setEventTrackLayout, timingPointIds, timedPointIds };
};
