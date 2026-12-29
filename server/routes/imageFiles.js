"use strict";

const fs = require("fs");
const path = require("path");
const { NUMERIC_ID, ok, fail } = require("./shared");

// The image types stored per id and served from /media, by extension. An upload of any
// other type is refused: it would be stored and never shown.
const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp"];
const TYPE_NAMES = { png: "PNG", jpg: "JPEG", jpeg: "JPEG", webp: "WebP" };

// The stored image for an id, or null. An upload removes the id's other types, so there
// is at most one.
function findImage(dir, id) {
  const candidates = IMAGE_EXTENSIONS.map((ext) => path.join(dir, `${id}.${ext}`));
  return candidates.find((file) => fs.existsSync(file)) || null;
}

// Deletes the images stored for an id, except one of type `keep`.
function removeImages(dir, id, keep = null) {
  IMAGE_EXTENSIONS.filter((ext) => ext !== keep).forEach((ext) => {
    const file = path.join(dir, `${id}.${ext}`);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  });
}

// Makes id `to`'s image, in `toDir`, a copy of the one stored for id `from`: none, when that has none.
function copyImage(dir, from, to, toDir = dir) {
  removeImages(toDir, to);
  const file = findImage(dir, from);
  if (file) fs.copyFileSync(file, path.join(toDir, `${to}${path.extname(file)}`));
}

// Whether the images stored for id `one`, and for id `other` in `otherDir`, are the same, or there is neither.
function sameImage(dir, one, otherDir, other) {
  const files = [findImage(dir, one), findImage(otherDir, other)];
  if (files.includes(null)) return files[0] === files[1];
  const [size, otherSize] = files.map((file) => fs.statSync(file).size);
  return size === otherSize && fs.readFileSync(files[0]).equals(fs.readFileSync(files[1]));
}

// Streams the image stored for an id, uncached so a replaced image shows at once. The id comes from the
// request, so anything but a number is refused: it goes into a path.
function sendImage(dir, id, res) {
  const file = NUMERIC_ID.test(id) ? findImage(dir, id) : null;
  if (!file) {
    fail(res, "Not found", 404, "NOT_FOUND");
    return;
  }
  const ext = path.extname(file).toLowerCase().replace(".", "");
  res.writeHead(200, {
    "Content-Type": `image/${ext === "jpg" ? "jpeg" : ext}`,
    "Cache-Control": "no-cache, no-store, must-revalidate",
  });
  fs.createReadStream(file).pipe(res);
}

// A base64 data-URL image, as a page sends it, as its type and bytes. Throws when it is missing,
// malformed or not one of `types`.
function decodeImageData(imageData, types = IMAGE_EXTENSIONS) {
  if (!imageData || typeof imageData !== "string") throw new Error("Missing imageData");
  const match = imageData.match(/^data:image\/(\w+);base64,(.+)$/);
  if (!match) throw new Error("Invalid data URL");
  const [, ext, base64] = match;
  if (!types.includes(ext)) {
    const names = [...new Set(types.map((type) => TYPE_NAMES[type]))];
    throw new Error(`Unsupported image type "${ext}": use ${names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0]}`);
  }
  return { ext, buffer: Buffer.from(base64, "base64") };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// A PNG's natural size ({ width, height }), from its header chunk. Throws on anything that isn't
// a PNG, so a file is only stored once its size is known.
function pngSize(buffer) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE) || buffer.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Not a PNG image");
  }
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// Throws unless `buffer` starts as a JPEG does (its start-of-image marker), so only a picture the
// browser can draw is stored.
function assertJpeg(buffer) {
  if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) throw new Error("Not a JPEG image");
}

// An Express handler that stores a base64 data-URL image (`{ imageData }`) as
// `<dir>/<id>.<ext>` for the record at `:id`, replacing its image of any other type.
// `kind` names the record in errors; `exists(id)` and `onSaved(id, ext, body)` tie it to the
// owning table.
function createImageUploadHandler({ kind, dir, exists, onSaved = () => {} }) {
  return (req, res) => {
    try {
      let image;
      try {
        image = decodeImageData(req.body?.imageData);
      } catch (error) {
        fail(res, error);
        return;
      }
      const { ext, buffer } = image;
      const id = NUMERIC_ID.test(req.params.id) ? Number(req.params.id) : null;
      if (!id) {
        fail(res, `Missing ${kind} id`);
        return;
      }
      if (!exists(id)) {
        fail(res, `${kind[0].toUpperCase()}${kind.slice(1)} not found`, 404, "NOT_FOUND");
        return;
      }
      const target = dir();
      removeImages(target, id, ext);
      fs.writeFileSync(path.join(target, `${id}.${ext}`), buffer);
      onSaved(id, ext, req.body);
      ok(res, { success: true });
    } catch (error) {
      fail(res, error, 500, "INTERNAL_ERROR");
    }
  };
}

module.exports = { removeImages, copyImage, sameImage, sendImage, decodeImageData, pngSize, assertJpeg, createImageUploadHandler };
