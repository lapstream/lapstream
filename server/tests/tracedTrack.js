// A track as a traced one is saved: a control point at each of `points`, with `timingPoints` on the line, `over`
// laid on it.
const tracedTrack = (points, timingPoints = [], over = {}) => ({ course: points.map((controlPoint) => ({ controlPoint })), obstacles: [], loneTimingPoints: timingPoints, aspect: 1, ...over });

// Has the event use a track drawn as `drawing`: over the one it uses, if any, or a new one.
function drawFor(raceStore, eventId, drawing) {
  const track = raceStore.getEventTrack(eventId);
  if (track) raceStore.saveTrack(track.id, drawing);
  else raceStore.createTrack(raceStore.freeTrackName("Drawn"), drawing, { useAt: [eventId] });
}

module.exports = { tracedTrack, drawFor };
