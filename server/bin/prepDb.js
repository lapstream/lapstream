#!/usr/bin/env node
//
// Folds the write-ahead log back into data/db.sqlite so the file can travel through git.
//
// The server runs the database in WAL mode: recent writes live in db.sqlite-wal (with its
// index, db.sqlite-shm) until SQLite checkpoints them into the main file. Those two files are
// not tracked, so committing db.sqlite alone can leave the newest writes behind -- and a WAL
// left beside a *different* copy of db.sqlite corrupts it when next opened.
//
// This checkpoints everything into db.sqlite, switches the file to rollback-journal mode (so
// no -wal/-shm is left beside it; the server switches back to WAL when it next starts), checks
// the result, and confirms the side files are gone.
//
// Usage (stop the server / Electron app first):
//   npm run db:prep                 before committing db.sqlite on the machine that has the data
//                                   -- and before `git pull` on the machine receiving it, so any
//                                   local WAL is folded in (git then refuses the pull if that
//                                   machine had changes of its own, instead of losing them)
//
// DB_PATH picks the database, as it does for the server (default: data/db.sqlite).
// Deliberately opens the file directly rather than through db/db.js: no migrations are run.

const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

const dbPath = process.env.DB_PATH || path.resolve(__dirname, "..", "..", "data", "db.sqlite");
const sideFiles = ["-wal", "-shm"].map((suffix) => dbPath + suffix);

function describe(file) {
  if (!fs.existsSync(file)) return "none";
  const stat = fs.statSync(file);
  return `${(stat.size / 1024).toFixed(0)} KB, last written ${stat.mtime.toLocaleString()}`;
}

function fail(message) {
  console.error(`\nNOT READY: ${message}`);
  process.exit(1);
}

if (!fs.existsSync(dbPath)) fail(`no database at ${dbPath}`);

console.log(`Database: ${dbPath}`);
console.log(`  -wal: ${describe(sideFiles[0])}`);
console.log(`  -shm: ${describe(sideFiles[1])}`);

const db = new Database(dbPath, { fileMustExist: true, timeout: 2000 });
try {
  // Anything else holding the file open (the server, a DB browser) blocks both of these.
  const [checkpoint] = db.pragma("wal_checkpoint(TRUNCATE)");
  if (checkpoint && checkpoint.busy) {
    fail("the database is in use -- stop the server / Electron app (and any DB browser) and run again.");
  }
  let mode;
  try {
    mode = db.pragma("journal_mode = DELETE", { simple: true });
  } catch (err) {
    if (err.code === "SQLITE_BUSY" || err.code === "SQLITE_LOCKED") {
      fail("the database is in use -- stop the server / Electron app (and any DB browser) and run again.");
    }
    throw err;
  }
  if (mode !== "delete") fail(`could not leave WAL mode (journal_mode is "${mode}").`);

  const check = db.pragma("quick_check", { simple: true });
  if (check !== "ok") fail(`integrity check failed: ${check}`);
} finally {
  if (db.open) db.close();
}

const leftovers = sideFiles.filter((file) => fs.existsSync(file));
if (leftovers.length) fail(`still present: ${leftovers.map((f) => path.basename(f)).join(", ")}`);

const size = (fs.statSync(dbPath).size / 1024).toFixed(0);
console.log(`\nReady: everything is in ${path.basename(dbPath)} (${size} KB), integrity ok, no -wal/-shm.`);
console.log("Commit it with:  git add data/db.sqlite && git commit");
