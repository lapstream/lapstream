const { normalizeCourse, normalizeTrackAspect } = require("../trackShape");
const { courseLine } = require("../../shared/trackLine.mjs");

// An event's track: its course (server/shared/trackLine.mjs) and the shape of the area it is drawn on
// (migrations 51 and 89). One per event; it goes with the event.
module.exports = (ctx) => {
  const { run, get, query } = ctx.db;

  // The line of the track last worked out, and the row it was for: race control and the feed ask for the
  // same one on every frame, and it only changes when someone edits it.
  let latest = { row: null, line: null };
  function lineOf(row, drawn) {
    const key = JSON.stringify(row);
    if (latest.row !== key) latest = { row: key, line: courseLine(drawn, row.aspect) };
    return latest.line;
  }

  // The event's track, `{ course, obstacles, loneTimingPoints, aspect, layoutExt }`, with the line worked
  // out from it: its `points`, and every one of its `timingPoints` as `{ id, along }` in the order the lap meets
  // them, none until there are the three points a loop needs. Null before anything is drawn or a layout chosen.
  function getEventTrack(eventId) {
    if (!eventId) return null;
    const row = get("SELECT courseJson, obstaclesJson, loneTimingPointsJson, aspect, layoutExt FROM event_tracks WHERE eventId = @eventId", { eventId });
    if (!row) return null;
    const drawn = { course: JSON.parse(row.courseJson), obstacles: JSON.parse(row.obstaclesJson), loneTimingPoints: JSON.parse(row.loneTimingPointsJson) };
    const { points, timingPoints } = lineOf(row, drawn);
    return { ...drawn, points, timingPoints, aspect: row.aspect, layoutExt: row.layoutExt };
  }

  // Saves the course and the drawing area's aspect, keeping any layout image.
  function saveEventTrack(eventId, { aspect, ...drawn } = {}) {
    if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
    const { course, obstacles, loneTimingPoints } = normalizeCourse(drawn);
    run(
      `
        INSERT INTO event_tracks (eventId, courseJson, obstaclesJson, loneTimingPointsJson, aspect)
        VALUES (@eventId, @courseJson, @obstaclesJson, @loneTimingPointsJson, @aspect)
        ON CONFLICT(eventId) DO UPDATE SET
          courseJson = excluded.courseJson,
          obstaclesJson = excluded.obstaclesJson,
          loneTimingPointsJson = excluded.loneTimingPointsJson,
          aspect = excluded.aspect,
          updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      `,
      {
        eventId,
        courseJson: JSON.stringify(course),
        obstaclesJson: JSON.stringify(obstacles),
        loneTimingPointsJson: JSON.stringify(loneTimingPoints),
        aspect: normalizeTrackAspect(aspect),
      }
    );
    return getEventTrack(eventId);
  }

  // Records a newly written layout image: its type, and its aspect, which the drawing area takes
  // from now on. A course already drawn keeps its fractions, so a layout of another shape
  // stretches it.
  function setEventTrackLayout(eventId, layoutExt, aspect) {
    run(
      `
        INSERT INTO event_tracks (eventId, aspect, layoutExt)
        VALUES (@eventId, @aspect, @layoutExt)
        ON CONFLICT(eventId) DO UPDATE SET
          aspect = excluded.aspect,
          layoutExt = excluded.layoutExt,
          updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      `,
      { eventId, aspect: normalizeTrackAspect(aspect), layoutExt }
    );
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

  return { getEventTrack, saveEventTrack, setEventTrackLayout, timingPointIds, timedPointIds };
};
