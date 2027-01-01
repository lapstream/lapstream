const { normalizeCourse, normalizeSize, normalizeTrackAspect } = require("../trackShape");
const { passesOf } = require("../../shared/leaderTrail.mjs");
const { courseLine } = require("../../shared/trackLine.mjs");
const { createNamedTable, freeName, refusal } = require("./namedTable");
const { drawnIn, columnsOf } = require("./trackRows");

// What a page sends of a track, checked, as its columns.
const checkedColumns = ({ aspect, size, ...drawn }) => columnsOf({ ...normalizeCourse(drawn), aspect: normalizeTrackAspect(aspect), size: normalizeSize(size) });

// The tracks (docs/design/track-page.md, 18): each has a name, a course (server/shared/trackLine.mjs) and the shape of
// the area it is drawn on. Which one an event uses is in eventTracks.js. The layout image is a file, which the routes keep.
module.exports = (ctx) => {
  const { run, get, query, transaction } = ctx.db;
  const named = createNamedTable(ctx.db, "tracks", "track");

  const rowOf = (id) => get("SELECT * FROM tracks WHERE id = @id", { id });

  // The line of the track last worked out, and the row it was for: race control and the feed ask for the
  // same one on every frame, and it only changes when someone edits it.
  let latest = { row: null, line: null };
  function lineOf(row, drawn) {
    const key = JSON.stringify(row);
    if (latest.row !== key) latest = { row: key, line: courseLine(drawn, row.aspect) };
    return latest.line;
  }

  // A track, `{ id, name, course, obstacles, loneTimingPoints, aspect, size, layoutExt }`, with the line worked out from
  // it: its `points`, and every one of its `timingPoints` as `{ id, along }` in the order the lap meets them, none until
  // there are the three points a loop needs. Null for no track.
  function getTrack(id) {
    const row = id && rowOf(id);
    if (!row) return null;
    const drawn = drawnIn(row);
    const { points, timingPoints } = lineOf(row, drawn);
    return { id, name: row.name, ...drawn, points, timingPoints, aspect: row.aspect, layoutExt: row.layoutExt };
  }

  // Every pass of the track's lap, as shared/leaderTrail.mjs has them.
  function trackPasses(id) {
    const row = id && rowOf(id);
    if (!row) return [];
    const drawn = drawnIn(row);
    return passesOf(drawn, lineOf(row, drawn));
  }

  // Every track's row, for the track library (trackLibrary.js).
  const listTracks = () => query("SELECT * FROM tracks ORDER BY id");

  // `name`, or with a number after it when a track has that already.
  const freeTrackName = (name) => freeName(name, (wanted) => Boolean(get("SELECT 1 AS found FROM tracks WHERE name = @wanted", { wanted })));

  // The id of a track drawn exactly as `drawing`, or null.
  function trackDrawnAs(drawing) {
    const columns = checkedColumns(drawing);
    const same = Object.keys(columns).map((column) => `${column} IS @${column}`);
    return get(`SELECT id FROM tracks WHERE ${same.join(" AND ")}`, columns)?.id ?? null;
  }

  // A new track, for the events `useAt` to use from now on. Returns its id. They were asked about any timing point that
  // moved, as they used the one it was drawn from, so each keeps the id it was given.
  const createTrack = transaction((name, drawing, { layoutExt = null, useAt = [] } = {}) => {
    const id = named.save(name, { ...checkedColumns(drawing), layoutExt });
    useAt.forEach((eventId) => ctx.store.setEventTrack(eventId, id));
    return id;
  });

  // Saves over a track, for every event that uses or has flown it. Without `layoutExt` it keeps its layout image.
  function saveTrack(id, drawing, { layoutExt } = {}) {
    const columns = { ...checkedColumns(drawing), ...(layoutExt && { layoutExt }) };
    const { changes } = run(`UPDATE tracks SET ${Object.keys(columns).map((column) => `${column} = @${column}`).join(", ")} WHERE id = @id`, { id, ...columns });
    if (!changes) throw refusal("That track doesn't exist.", 404, "NOT_FOUND");
  }

  const deleteTrack = transaction((id) => {
    if (ctx.store.trackEvents(id).length) throw refusal("An event uses this track or has flown it, so it can't be deleted.", 409, "IN_USE");
    // Only a race that never finished or was marked Not a race can still have it.
    run("UPDATE heats SET trackId = NULL WHERE trackId = @id", { id });
    named.remove(id);
  });

  return { getTrack, trackPasses, listTracks, freeTrackName, trackDrawnAs, createTrack, saveTrack, renameTrack: named.rename, deleteTrack };
};
