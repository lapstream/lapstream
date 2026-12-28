// How a course (server/shared/trackLine.mjs) is kept in a row, the same for an event's track and a saved one.

// What a row holds of a course, and its real size.
const drawnIn = (row) => ({
  course: JSON.parse(row.courseJson),
  obstacles: JSON.parse(row.obstaclesJson),
  loneTimingPoints: JSON.parse(row.loneTimingPointsJson),
  size: JSON.parse(row.sizeJson),
});

// A course and its drawing area as a row's columns.
const columnsOf = ({ course, obstacles, loneTimingPoints, aspect, size }) => ({
  courseJson: JSON.stringify(course),
  obstaclesJson: JSON.stringify(obstacles),
  loneTimingPointsJson: JSON.stringify(loneTimingPoints),
  aspect,
  sizeJson: size && JSON.stringify(size),
});

module.exports = { drawnIn, columnsOf };
