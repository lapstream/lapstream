"use strict";

const fs = require("node:fs/promises");

// About 300 lines, and well inside the 65,536 characters GitHub takes for a whole issue.
const TAIL_BYTES = 30_000;

// What the log may hold that isn't for a public issue: the code that sets the admin password, a key or a sign-in in
// a race feed's address, pilots' names, and the computer's user name in a path. The key goes before the sign-in, as
// the space in "(left out)" would end the address for the key's pattern.
const PRIVATE = [
  [/(Admin set-up code: )\S+/g, "$1(left out)"],
  [/(https?:\/\/[^\s?]+\?)\S+/gi, "$1(left out)"],
  [/(https?:\/\/)[^\s/@]+@/gi, "$1(left out)@"],
  [/(pilot short codes are not unique).*/g, "$1 (names left out)"],
  [/([\\/](?:Users|home)[\\/]+)[^\\/\r\n]+/gi, "$1(name)"],
];

// `text` without what PRIVATE lists.
function withoutPrivate(text) {
  return PRIVATE.reduce((kept, [pattern, replacement]) => kept.replace(pattern, replacement), text);
}

// The end of the log at `logPath`, in whole lines and fit to be made public, or null when there is no log: only the
// desktop app writes one (electron/main.js).
async function readRecentLog(logPath) {
  if (!logPath) return null;
  let file;
  try {
    file = await fs.open(logPath);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const { size } = await file.stat();
    const start = Math.max(0, size - TAIL_BYTES);
    const { buffer, bytesRead } = await file.read(Buffer.alloc(size - start), 0, size - start, start);
    const text = buffer.toString("utf8", 0, bytesRead);
    return withoutPrivate(start > 0 ? text.slice(text.indexOf("\n") + 1) : text).trim();
  } finally {
    await file.close();
  }
}

module.exports = { TAIL_BYTES, readRecentLog };
