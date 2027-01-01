const { courseLine } = require("../shared/trackLine.mjs");

// How far a small picture's line may stray from the true one, as a share of the drawing area's height: too little to
// see, and it takes a tenth of the points.
const SLACK = 0.0007;

const turn = () => new Promise((resolve) => setImmediate(resolve));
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

// The same for two tracks drawn alike, whoever has them. Two layout images of one type count as the same, as telling
// them apart would mean reading every file.
const drawingOf = (row) => JSON.stringify([row.courseJson, row.obstaclesJson, row.loneTimingPointsJson, row.aspect, row.sizeJson, row.layoutExt]);

// Events by when they last raced, the latest first, and those that haven't raced after them, the newest first.
const byLastRace = (a, b) => (b.lastRaceAt ?? "").localeCompare(a.lastRaceAt ?? "") || b.id - a.id;

// Every track there is, for the All tracks page (docs/design/track-page.md, 10).
function createTrackLibrary({ raceStore }) {
  // The pictures worked out so far, by drawing.
  let pictures = new Map();

  // Puts each event under the track it has: the saved one it was copied from or saved as, or else one drawn exactly
  // alike, or a new entry for its own.
  function grouped({ saved, events }) {
    const tracks = saved.map((row) => ({ row, savedTrackId: row.id, name: row.name, drawing: drawingOf(row), events: [] }));
    const byId = new Map(tracks.map((track) => [track.savedTrackId, track]));
    const byDrawing = new Map(tracks.map((track) => [track.drawing, track]));
    events.forEach((row) => {
      const drawing = drawingOf(row);
      let track = byId.get(row.savedTrackId) ?? byDrawing.get(drawing);
      if (!track) {
        track = { row, savedTrackId: null, name: null, drawing, events: [] };
        tracks.push(track);
        byDrawing.set(drawing, track);
      }
      track.events.push({ id: row.eventId, name: row.name, location: row.location, lastRaceAt: row.lastRaceAt, changed: drawing !== track.drawing });
    });
    return tracks;
  }

  // Every saved track, and each event's own that was never saved by name: `{ savedTrackId, name }`, both null for an
  // event's own; its picture (pictureOf); its `aspect`, its `size` on the ground, `{ width, height }`, and the length of a
  // lap, `lapMetres`, both null until someone gives its real size; and the `events` with it, `{ id, name, location,
  // lastRaceAt, changed }`, `changed` since it was copied or saved.
  //
  // A line takes milliseconds to work out, and a hundred at once would hold up the race timing, which runs in the same
  // process. So each is kept until its track changes, and the timing has a turn before each one.
  async function list() {
    const tracks = grouped(raceStore.storedTracks());
    const used = new Map();
    for (const { row, drawing } of tracks) {
      if (!pictures.has(drawing)) {
        await turn();
        pictures.set(drawing, pictureOf(row));
      }
      used.set(drawing, pictures.get(drawing));
    }
    pictures = used;
    return tracks.map(({ row: { aspect, sizeJson }, savedTrackId, name, drawing, events }) => {
      const { line, obstacles, round } = used.get(drawing);
      const width = JSON.parse(sizeJson)?.width ?? null;
      return {
        savedTrackId,
        name,
        line,
        obstacles,
        aspect,
        size: width && { width, height: Math.round(width / aspect) },
        lapMetres: width && round && Math.round((round * width) / aspect),
        events: events.sort(byLastRace),
      };
    });
  }

  return { list };
}

module.exports = { createTrackLibrary };
