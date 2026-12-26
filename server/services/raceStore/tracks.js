const { normalizeTimingPoints, normalizeTrackAspect, normalizeTrackPoints } = require("../trackShape");

// An event's track map: the points traced round its racing line, the timing points on it
// and the shape of the area they were traced on (migration 51). One per event; it goes with the
// event.
module.exports = (ctx) => {
  const { run, get } = ctx.db;

  // The event's track ({ points, timingPoints, aspect, layoutExt }), or null before anything is traced
  // or a layout chosen.
  function getEventTrack(eventId) {
    if (!eventId) return null;
    const row = get("SELECT pointsJson, timingPointsJson, aspect, layoutExt FROM event_tracks WHERE eventId = @eventId", { eventId });
    if (!row) return null;
    return { points: JSON.parse(row.pointsJson), timingPoints: JSON.parse(row.timingPointsJson), aspect: row.aspect, layoutExt: row.layoutExt };
  }

  // Saves the traced points, the timing points and the drawing area's aspect, keeping any layout
  // image.
  function saveEventTrack(eventId, { points, timingPoints, aspect } = {}) {
    if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
    run(
      `
        INSERT INTO event_tracks (eventId, pointsJson, timingPointsJson, aspect)
        VALUES (@eventId, @pointsJson, @timingPointsJson, @aspect)
        ON CONFLICT(eventId) DO UPDATE SET
          pointsJson = excluded.pointsJson,
          timingPointsJson = excluded.timingPointsJson,
          aspect = excluded.aspect,
          updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      `,
      {
        eventId,
        pointsJson: JSON.stringify(normalizeTrackPoints(points)),
        timingPointsJson: JSON.stringify(normalizeTimingPoints(timingPoints)),
        aspect: normalizeTrackAspect(aspect),
      }
    );
    return getEventTrack(eventId);
  }

  // Records a newly written layout image: its type, and its aspect, which the drawing area takes
  // from now on. Points already traced keep their fractions, so a layout of another shape
  // stretches them.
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

  return { getEventTrack, saveEventTrack, setEventTrackLayout, timingPointIds };
};
