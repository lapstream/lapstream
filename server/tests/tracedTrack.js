// An event's track as a traced one is saved: a control point at each of `points`, with `timingPoints` on the line, `over`
// laid on it.
const tracedTrack = (points, timingPoints = [], over = {}) => ({ course: points.map((controlPoint) => ({ controlPoint })), obstacles: [], loneTimingPoints: timingPoints, aspect: 1, ...over });

module.exports = { tracedTrack };
