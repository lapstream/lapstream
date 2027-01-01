const { withTimersMoved } = require("../../shared/timingPoints.mjs");
const { refusal } = require("./namedTable");
const { byLastRace } = require("./utils");

// Where each timing point of a track is, by id: its obstacle's place, or its own. None for no track.
function timingPlaces(track) {
  if (!track) return new Map();
  const { course, obstacles, loneTimingPoints } = track;
  const at = new Map(obstacles.map((obstacle) => [obstacle.id, obstacle.at]));
  const passes = course.filter(({ timingPoint }) => timingPoint).map(({ timingPoint, obstacle }) => [timingPoint, at.get(obstacle)]);
  return new Map([...passes, ...loneTimingPoints.map((point) => [point.id, point.at])].map(([id, place]) => [id, String(place)]));
}

// Which track each event uses, one of tracks.js's (`events.trackId`, migration 109). Its races are known to have been flown
// on that one, but for those from before it changed tracks, which have a `trackId` of their own.
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;

  const trackIdOf = (eventId) => (eventId && get("SELECT trackId FROM events WHERE id = @eventId", { eventId })?.trackId) || null;

  // The track the event uses (tracks.js's getTrack), or null.
  const getEventTrack = (eventId) => ctx.store.getTrack(trackIdOf(eventId));

  const eventPasses = (eventId) => ctx.store.trackPasses(trackIdOf(eventId));

  // The events that use each track or have flown it, by its id, the latest raced first: `{ id, name, location, isActive,
  // usesIt, lastRaceAt }`. `lastRaceAt` is when a race there last finished on this track, and `usesIt` is false for an
  // event that has changed to another since. For the track `id` alone, if given.
  function eventsByTrack(id = null) {
    const byTrack = new Map();
    query(
      `SELECT u.trackId, e.id, e.name, e.location, e.isActive, e.trackId IS u.trackId AS usesIt,
              (SELECT MAX(h.finishedAt) FROM heats h WHERE h.eventId = e.id AND h.notARace = 0 AND COALESCE(h.trackId, e.trackId) = u.trackId) AS lastRaceAt
         FROM (SELECT trackId, id AS eventId FROM events WHERE trackId IS NOT NULL
               UNION SELECT trackId, eventId FROM heats WHERE trackId IS NOT NULL AND notARace = 0 AND finishedAt IS NOT NULL) u
         JOIN events e ON e.id = u.eventId
        WHERE @id IS NULL OR u.trackId = @id`,
      { id }
    ).forEach(({ trackId, isActive, usesIt, ...event }) => {
      if (!byTrack.has(trackId)) byTrack.set(trackId, []);
      byTrack.get(trackId).push({ ...event, isActive: Boolean(isActive), usesIt: Boolean(usesIt) });
    });
    byTrack.forEach((events) => events.sort(byLastRace));
    return byTrack;
  }

  const trackEvents = (id) => eventsByTrack(id).get(id) ?? [];

  // Has the event use the track `id`. The races it has run stay with the one they were flown on.
  function setEventTrack(eventId, id) {
    const event = get("SELECT trackId FROM events WHERE id = @eventId", { eventId });
    if (!event) throw refusal("Event not found", 404, "NOT_FOUND");
    if (event.trackId === id) return;
    if (event.trackId) run("UPDATE heats SET trackId = @was WHERE eventId = @eventId AND trackId IS NULL", { eventId, was: event.trackId });
    run("UPDATE events SET trackId = @id WHERE id = @eventId", { eventId, id });
  }

  // The splits timed in races `where` says (`e` is the event and `h` the race), each as the track it was flown on and the
  // timing point at one of its ends.
  function splitsTimed(where, params) {
    const rows = query(
      `SELECT DISTINCT COALESCE(h.trackId, e.trackId) AS trackId, h.timingPointsJson, s.sectorIndex
         FROM lap_sectors s JOIN laps l ON l.id = s.lapId JOIN heats h ON h.id = l.heatId JOIN events e ON e.id = h.eventId
        WHERE h.timingPointsJson IS NOT NULL AND s.timeMs IS NOT NULL AND (${where})`,
      params
    );
    // A sector runs between two points, and has a time only when both were passed.
    return rows.flatMap(({ trackId, timingPointsJson, sectorIndex }) =>
      JSON.parse(timingPointsJson)
        .slice(Math.max(0, sectorIndex - 2), sectorIndex)
        .filter(Boolean)
        .map((point) => ({ trackId, point }))
    );
  }

  // Has the event use the track `id` from now on. Sector times are only compared over the same stretch of track, so a
  // timing point that races at the event were timed at, and that this track has somewhere else, becomes a new one here. One
  // this track doesn't have keeps its records, for when the event goes back to an earlier track.
  const useTrack = transaction((eventId, id) => {
    const track = ctx.store.getTrack(id);
    if (!track) throw refusal("That track doesn't exist.", 404, "NOT_FOUND");
    const here = timingPlaces(track);
    const splits = splitsTimed("h.eventId = @eventId", { eventId });
    const flown = new Map(splits.map(({ trackId }) => [trackId, timingPlaces(ctx.store.getTrack(trackId))]));
    const elsewhere = splits.filter(({ trackId, point }) => {
      const was = flown.get(trackId).get(point);
      return was && here.has(point) && was !== here.get(point);
    });
    if (elsewhere.length) ctx.store.saveTrack(id, { ...track, ...withTimersMoved(track, [...new Set(elsewhere.map(({ point }) => point))]).plan });
    setEventTrack(eventId, id);
  });

  // The ids of the event's timing points, in course order, or null until its track has the three points a
  // loop needs: with no line there is nowhere for one to be.
  function timingPointIds(eventId) {
    const track = getEventTrack(eventId);
    return track?.points.length >= 3 ? track.timingPoints.map(({ id }) => id) : null;
  }

  // The ids of the timing points that races have been timed at where the track is used or was flown, so moving one is a
  // question of whether its timer has moved too. They count an event's races on its earlier tracks, as its records go
  // on from those.
  const timedPointIds = (id) => [...new Set(splitsTimed("e.trackId = @id OR h.trackId = @id", { id }).map(({ point }) => point))];

  return { getEventTrack, eventPasses, eventsByTrack, trackEvents, setEventTrack, useTrack, timingPointIds, timedPointIds };
};
