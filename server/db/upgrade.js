"use strict";

const fs = require("fs");
const path = require("path");
const { settingsPath } = require("../services/settings");

// Opening a database an older or newer version of Lapstream made (docs/dev-notes.md, "Upgrading a
// database").

// Why a database can't be used, in words for the person starting Lapstream.
const refused = (message, cause) => Object.assign(new Error(message, { cause }), { code: "DATABASE_REFUSED" });

// The folder's name says when, on this computer's clock, for whoever comes looking for it.
function folderName(now) {
  const two = (number) => String(number).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}`;
}

// Copies the database open as `db`, from `file`, and the settings into a folder of their own beside
// it, under the names they have now, so going back is putting them back. Answers the folder. The
// images and race logs aren't copied, as an upgrade doesn't change them. Copies are never deleted.
function copyBeforeUpgrade(db, file) {
  const folder = path.join(path.dirname(path.resolve(file)), "before-upgrade", folderName(new Date()));
  fs.mkdirSync(folder, { recursive: true });
  try {
    // Not a copy of the file: its latest changes may still be in the write-ahead log.
    db.prepare("VACUUM INTO ?").run(path.join(folder, path.basename(file)));
    if (fs.existsSync(settingsPath())) fs.copyFileSync(settingsPath(), path.join(folder, "config.json"));
  } catch (error) {
    fs.rmSync(folder, { recursive: true, force: true });
    throw error;
  }
  return folder;
}

// The version of the database open as `db`, from `file`. Its first read, so a file that isn't a
// database any more is found here. The message names the folder, not the file: a copy of db.sqlite
// put back beside another's -wal can be damaged by it.
function versionOf(db, file) {
  try {
    return db.pragma("user_version", { simple: true });
  } catch (error) {
    if (!/^SQLITE_(NOTADB|CORRUPT)/.test(error.code)) throw error;
    throw refused(`Your event data is damaged, so Lapstream can't read it. To carry on, put back a copy of your data folder, or move the folder somewhere else to start again with no events. The folder is ${path.dirname(path.resolve(file))}`, error);
  }
}

// Brings the database open as `db`, from `file`, up to version `latest` with `migrate()`, which must
// change all of it or nothing. An older one is copied first, the copy kept only if the upgrade works,
// as without it the database is still what the copy holds. Throws DATABASE_REFUSED for a newer one,
// a damaged one, and one that can't be copied or upgraded.
function upgradeDatabase(db, { file, latest, migrate }) {
  const version = versionOf(db, file);
  if (version === latest) return;
  if (version > latest) {
    throw refused("This event data was last used by a newer version of Lapstream, and this version can't read it. Install the newest version of Lapstream to carry on with it.");
  }
  if (version === 0) {
    migrate();
    return;
  }
  let copy;
  try {
    copy = copyBeforeUpgrade(db, file);
  } catch (error) {
    throw refused(`Lapstream couldn't save a copy of your event data before upgrading it, so it hasn't upgraded it. Check that the disk isn't full. (${error.message})`, error);
  }
  try {
    migrate();
  } catch (error) {
    fs.rmSync(copy, { recursive: true, force: true });
    throw refused(`Your event data couldn't be upgraded for this version of Lapstream. It has been left as it was, so the version you had before can still open it. (${error.message})`, error);
  }
  console.log(`Database upgraded from version ${version} to ${latest}. A copy from before is in ${copy}`);
}

module.exports = { upgradeDatabase };
