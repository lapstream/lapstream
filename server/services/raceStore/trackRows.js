// How a course (server/shared/trackLine.mjs) is kept in a row, the same for an event's track and a saved one.

// What a row holds of a course.
const drawnIn = (row) => ({ course: JSON.parse(row.courseJson), obstacles: JSON.parse(row.obstaclesJson), loneTimingPoints: JSON.parse(row.loneTimingPointsJson) });

// A course and its drawing area as a row's columns.
const columnsOf = ({ course, obstacles, loneTimingPoints, aspect }) => ({
  courseJson: JSON.stringify(course),
  obstaclesJson: JSON.stringify(obstacles),
  loneTimingPointsJson: JSON.stringify(loneTimingPoints),
  aspect,
});

module.exports = { drawnIn, columnsOf };
