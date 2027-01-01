const { setImmediate: turn } = require("node:timers/promises");
const { courseLine } = require("../shared/trackLine.mjs");

// How far a small picture's line may stray from the true one, as a share of the drawing area's height: too little to
// see, and it takes a tenth of the points.
const SLACK = 0.0007;

const rounded = (n) => Math.round(n * 1e4) / 1e4;

// `points` without those nearer than SLACK to the straight line between the ones kept.
function thinned(points) {
  if (points.length < 3) return points;
  const [[ax, ay], [bx, by]] = [points[0], points.at(-1)];
  const length = Math.hypot(bx - ax, by - ay);
  let furthest = { off: 0, idx: 0 };
  points.forEach(([x, y], idx) => {
    // A lap ends where it starts, so at first there is no straight line to measure from.
    const off = length ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / length : Math.hypot(x - ax, y - ay);
    if (off > furthest.off) furthest = { off, idx };
  });
  if (furthest.off <= SLACK) return [points[0], points.at(-1)];
  return [...thinned(points.slice(0, furthest.idx + 1)).slice(0, -1), ...thinned(points.slice(furthest.idx))];
}

// What a small picture of a stored track needs: its `line` from the start/finish, as [x, y] fractions of the drawing
// area (empty until there is a loop), and its obstacles but for the starting grid. With them, how far round the
// line is, in heights of the drawing area.
function pictureOf({ courseJson, obstaclesJson, loneTimingPointsJson, aspect }) {
  const obstacles = JSON.parse(obstaclesJson);
  const { outline } = courseLine({ course: JSON.parse(courseJson), obstacles, loneTimingPoints: JSON.parse(loneTimingPointsJson) }, aspect);
  return {
    line: outline ? thinned(outline.samples).map(([x, y]) => [rounded(x / aspect), rounded(y)]) : [],
    obstacles: obstacles.filter(({ kind }) => kind !== "grid").map(({ kind, at, orientation }) => ({ kind, at, orientation })),
    round: outline?.total ?? null,
  };
}

// Every track there is, for the All tracks page (docs/design/track-page.md, 10).
function createTrackLibrary({ raceStore }) {
  // The pictures worked out so far, each with the row it is of, by track.
  let pictures = new Map();

  // Every track: its `id` and `name`, its picture (pictureOf), its `aspect`, its `size` on the ground, `{ width, height }`,
  // and the length of a lap, `lapMetres`, both null until someone gives its real size, and the `events` that use it or
  // have flown it (raceStore's eventsByTrack).
  //
  // A line takes milliseconds to work out, and a hundred at once would hold up the race timing, which runs in the same
  // process. So each is kept until its track changes, and the timing has a turn before each one.
  async function list() {
    const rows = raceStore.listTracks();
    const events = raceStore.eventsByTrack();
    const used = new Map();
    for (const row of rows) {
      const drawing = JSON.stringify([row.courseJson, row.obstaclesJson, row.loneTimingPointsJson, row.aspect]);
      const known = pictures.get(row.id);
      if (known?.drawing !== drawing) await turn();
      used.set(row.id, known?.drawing === drawing ? known : { drawing, ...pictureOf(row) });
    }
    pictures = used;
    return rows.map(({ id, name, aspect, sizeJson }) => {
      const { line, obstacles, round } = used.get(id);
      const width = JSON.parse(sizeJson)?.width ?? null;
      return {
        id,
        name,
        line,
        obstacles,
        aspect,
        size: width && { width, height: Math.round(width / aspect) },
        lapMetres: width && round && Math.round((round * width) / aspect),
        events: events.get(id) ?? [],
      };
    });
  }

  return { list };
}

module.exports = { createTrackLibrary };
