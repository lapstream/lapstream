const { normalizeTrackAspect, normalizeTrackPoints } = require("../trackShape");

// An event's track map: the points traced round its racing line, the sector timers placed on it
// and the shape of the area they were traced on (migration 51). One per event; it goes with the
// event.
module.exports = (ctx) => {
  const { run, get } = ctx.db;

  // The event's track ({ points, sectorTimers, aspect, layoutExt }), or null before anything is traced
  // or a layout chosen.
  function getEventTrack(eventId) {
    if (!eventId) return null;
    const row = get("SELECT pointsJson, sectorTimersJson, aspect, layoutExt FROM event_tracks WHERE eventId = @eventId", { eventId });
    if (!row) return null;
    return { points: JSON.parse(row.pointsJson), sectorTimers: JSON.parse(row.sectorTimersJson), aspect: row.aspect, layoutExt: row.layoutExt };
  }

  // Saves the traced points, the sector timers and the drawing area's aspect, keeping any layout
  // image.
  function saveEventTrack(eventId, { points, sectorTimers, aspect } = {}) {
    if (!ctx.store.getEvent(eventId)) throw new Error("Event not found");
    run(
      `
        INSERT INTO event_tracks (eventId, pointsJson, sectorTimersJson, aspect)
        VALUES (@eventId, @pointsJson, @sectorTimersJson, @aspect)
        ON CONFLICT(eventId) DO UPDATE SET
          pointsJson = excluded.pointsJson,
          sectorTimersJson = excluded.sectorTimersJson,
          aspect = excluded.aspect,
          updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')
      `,
      {
        eventId,
        pointsJson: JSON.stringify(normalizeTrackPoints(points)),
        sectorTimersJson: JSON.stringify(normalizeTrackPoints(sectorTimers, "sector timers")),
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

  // How many sector timers are placed on the event's track, counting only a track with the three
  // points a loop needs: with no line there is nowhere for a timer to put a marker.
  function placedSectorTimerCount(eventId) {
    const track = getEventTrack(eventId);
    return track?.points.length >= 3 ? track.sectorTimers.length : 0;
  }

  return { getEventTrack, saveEventTrack, setEventTrackLayout, placedSectorTimerCount };
};
