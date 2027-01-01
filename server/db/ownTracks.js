"use strict";

const { createHash } = require("crypto");
const fs = require("fs");
const path = require("path");
const { freeName } = require("../services/raceStore/namedTable");

// Migration 109: the copy of a track that each event kept becomes the track it uses.

const COLUMNS = ["courseJson", "obstaclesJson", "loneTimingPointsJson", "aspect", "sizeJson", "layoutExt"];

// The layout image stored for an id in the folder `dir`, or null.
function imageIn(dir, id, ext) {
  const file = ext && path.join(dir, `${id}.${ext}`);
  return file && fs.existsSync(file) ? file : null;
}

// The same for two tracks that are exactly alike, their layout images too.
const drawingOf = (row, image) => JSON.stringify([...COLUMNS.map((column) => row[column]), image && createHash("sha256").update(fs.readFileSync(image)).digest("hex")]);

const isBlank = (row) => !row.layoutExt && ["courseJson", "obstaclesJson", "loneTimingPointsJson"].every((column) => row[column] === "[]");

// Points each event at a track like the one it had (`event_tracks`): the saved one it came from, or another that is exactly
// alike, or else a new one named after the event. The tracks' layout images are copied into one folder, by track id. The
// folders they were in, by event and by saved track, are left as they are, so that the copy of the database made before an
// upgrade still has its images.
function tracksOfTheirOwn(db) {
  const folder = (name) => path.join(path.dirname(path.resolve(db.name)), name);
  const keepImage = (image, id, ext) => {
    if (!image) return;
    fs.mkdirSync(folder("layout-images"), { recursive: true });
    fs.copyFileSync(image, path.join(folder("layout-images"), `${id}.${ext}`));
  };

  const byDrawing = new Map();
  const drawings = new Map();
  const keep = (id, drawing) => {
    drawings.set(id, drawing);
    if (!byDrawing.has(drawing)) byDrawing.set(drawing, id);
  };
  db.prepare("SELECT * FROM tracks ORDER BY id").all().forEach((row) => {
    const image = imageIn(folder("saved-track-layouts"), row.id, row.layoutExt);
    keep(row.id, drawingOf(row, image));
    keepImage(image, row.id, row.layoutExt);
  });

  const taken = db.prepare("SELECT 1 FROM tracks WHERE name = ?");
  const add = db.prepare(`INSERT INTO tracks (name, createdAt, ${COLUMNS.join(", ")}) VALUES (@name, @updatedAt, ${COLUMNS.map((column) => `@${column}`).join(", ")})`);
  const use = db.prepare("UPDATE events SET trackId = ? WHERE id = ?");
  db.prepare("SELECT t.*, e.name FROM event_tracks t JOIN events e ON e.id = t.eventId ORDER BY t.eventId").all().forEach((row) => {
    if (isBlank(row)) return;
    const image = imageIn(folder("track-layouts"), row.eventId, row.layoutExt);
    const drawing = drawingOf(row, image);
    let id = drawings.get(row.savedTrackId) === drawing ? row.savedTrackId : byDrawing.get(drawing);
    if (!id) {
      id = Number(add.run({ ...row, name: freeName(row.name, (name) => Boolean(taken.get(name))) }).lastInsertRowid);
      keep(id, drawing);
      keepImage(image, id, row.layoutExt);
    }
    use.run(id, row.eventId);
  });
}

module.exports = { tracksOfTheirOwn };
