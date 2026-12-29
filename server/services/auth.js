"use strict";

// Logins (docs/design/logins.md): one password per level, a name typed at sign-in, and the
// session as the identity. Everything lives in the database (migration 49), so a restart
// signs nobody out and the reset script (bin/resetAdmin.js) can change it while the server
// runs.

const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { run, get, query, transaction } = require("../db/db");
const { isServerComputer } = require("./serverComputer");

const scrypt = promisify(crypto.scrypt);

// The levels that sign in, lowest first. Each can do everything the ones before it can.
const LEVELS = ["judge", "headJudge", "admin"];
const LEVEL_NAMES = { judge: "judge", headJudge: "head judge", admin: "admin" };
// A session ends after this long with no request: long enough to outlast
// weather and lunch, so one sign-in covers a race day. Open pages keep theirs alive.
const IDLE_MS = 6 * 60 * 60 * 1000;
// How stale `lastSeenMs` may get before a request rewrites it, so not every request writes.
const TOUCH_MS = 60 * 1000;
const MIN_PASSWORD = 6;
const MAX_NAME = 40;
// No 0/O or 1/I/L: the set-up code is read off a screen and typed in.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

// An Error carrying the HTTP status and code a route answers with (routes/shared.js `fail`).
function refusal(message, status = 400, code = "BAD_REQUEST") {
  return Object.assign(new Error(message), { status, code });
}

// Whether a session at `level` may do what `needed` may.
function atLeast(level, needed) {
  return LEVELS.indexOf(level) >= LEVELS.indexOf(needed);
}

// "scrypt$<salt>$<hash>", hex, with a fresh salt.
async function hashSecret(secret) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(secret, salt, 32);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

// Whether `secret` is the one `stored` (from hashSecret) was made from.
async function matches(secret, stored) {
  const [, saltHex, hashHex] = String(stored).split("$");
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(String(secret), Buffer.from(saltHex, "hex"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Sessions are found by their token's SHA-256: the token is random, so a slow hash adds nothing.
function tokenHash(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// The name as it is kept, or a refusal when there is none.
function checkName(name) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) throw refusal("Enter your name");
  if (trimmed.length > MAX_NAME) throw refusal(`A name is at most ${MAX_NAME} characters`);
  return trimmed;
}

// Refuses a password too short to be one.
function checkPassword(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    throw refusal(`A password needs at least ${MIN_PASSWORD} characters`);
  }
}

// Which levels have a password: { judge, headJudge, admin } as booleans.
function passwordsSet() {
  const set = new Set(query("SELECT level FROM auth_passwords").map((row) => row.level));
  return Object.fromEntries(LEVELS.map((level) => [level, set.has(level)]));
}

// True until the admin password is set: a new install, or one reset (resetAdmin).
function needsSetup() {
  return !get("SELECT 1 AS found FROM auth_passwords WHERE level = 'admin'");
}

// Whether an admin may sign in from other devices than the server's computer: not until it is allowed.
function adminFromOtherDevices() {
  return get("SELECT allowed FROM auth_admin_from_other_devices WHERE id = 1")?.allowed === 1;
}

// Allows that or stops it, asked from `address`. Only the server's computer may: from elsewhere, an admin could
// lock themselves out.
function setAdminFromOtherDevices(allowed, address) {
  if (typeof allowed !== "boolean") throw refusal("Say whether it is allowed");
  if (!isServerComputer(address)) throw refusal("You can only change this on the computer that runs Lapstream.", 403, "FORBIDDEN");
  run(
    "INSERT INTO auth_admin_from_other_devices (id, allowed) VALUES (1, @allowed) ON CONFLICT(id) DO UPDATE SET allowed = excluded.allowed",
    { allowed: allowed ? 1 : 0 }
  );
}

// Whether a sign-in at `level` is no use from `address`.
const isKeptOut = (level, address) => level === "admin" && !adminFromOtherDevices() && !isServerComputer(address);

const KEPT_OUT =
  "An admin can't sign in from this device. To allow it, go to the computer that runs Lapstream, open Passwords from the menu under your name, and tick \"Let an admin sign in from other devices\".";

// Starts a session at `level` for `name`. Returns the token, which is shown once and never
// stored, and the session. Clears out sessions that have gone idle while it is here.
function createSession(level, name) {
  const token = crypto.randomBytes(32).toString("base64url");
  const now = Date.now();
  run("DELETE FROM auth_sessions WHERE lastSeenMs < @cutoff", { cutoff: now - IDLE_MS });
  const { lastInsertRowid } = run(
    "INSERT INTO auth_sessions (tokenHash, level, name, lastSeenMs) VALUES (@hash, @level, @name, @now)",
    { hash: tokenHash(token), level, name, now }
  );
  return { token, session: { id: Number(lastInsertRowid), level, name } };
}

// The session `token` belongs to, as { id, level, name }, or null when it is unknown, has been idle too
// long, or is an admin's sent from an `address` they may not sign in from, so a copied one is no use there.
// Counts as activity, so a session in use never ends.
function sessionFor(token, address) {
  if (!token) return null;
  const row = get("SELECT id, level, name, lastSeenMs FROM auth_sessions WHERE tokenHash = @hash", { hash: tokenHash(token) });
  if (!row || isKeptOut(row.level, address)) return null;
  const now = Date.now();
  if (now - row.lastSeenMs > IDLE_MS) {
    run("DELETE FROM auth_sessions WHERE id = @id", { id: row.id });
    return null;
  }
  if (now - row.lastSeenMs > TOUCH_MS) run("UPDATE auth_sessions SET lastSeenMs = @now WHERE id = @id", { id: row.id, now });
  return { id: row.id, level: row.level, name: row.name };
}

// Signs `name` in, from `address`, at whichever level `password` is the password for.
async function signIn({ name, password } = {}, address) {
  const who = checkName(name);
  if (needsSetup()) throw refusal("Set the admin password first", 401, "SETUP_REQUIRED");
  for (const row of query("SELECT level, hash FROM auth_passwords")) {
    if (!(await matches(password ?? "", row.hash))) continue;
    if (isKeptOut(row.level, address)) throw refusal(KEPT_OUT, 403, "DEVICE_NOT_ALLOWED");
    return createSession(row.level, who);
  }
  throw refusal("That password isn't right", 401, "WRONG_PASSWORD");
}

// Ends the session `token` belongs to, if any.
function signOut(token) {
  if (token) run("DELETE FROM auth_sessions WHERE tokenHash = @hash", { hash: tokenHash(token) });
}

// Sets `level`'s password and ends every session at that level, except `keepSessionId` (the
// admin changing their own password stays signed in). No two levels may share a password,
// since the password is what decides the level at sign-in.
async function setPassword(level, password, { keepSessionId = null } = {}) {
  if (!LEVELS.includes(level)) throw refusal(`There is no ${level} level`, 404, "NOT_FOUND");
  checkPassword(password);
  for (const row of query("SELECT level, hash FROM auth_passwords WHERE level != @level", { level })) {
    if (await matches(password, row.hash)) throw refusal(`That is already the ${LEVEL_NAMES[row.level]} password`);
  }
  const hash = await hashSecret(password);
  transaction(() => {
    run(
      `INSERT INTO auth_passwords (level, hash) VALUES (@level, @hash)
         ON CONFLICT(level) DO UPDATE SET hash = excluded.hash, setAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
      { level, hash }
    );
    run("DELETE FROM auth_sessions WHERE level = @level AND id != @keep", { level, keep: keepSessionId ?? -1 });
  })();
}

// Makes a new one-time set-up code, replacing any earlier one, and returns it as "ABCD-EFGH".
// Only the server's console and the Electron launcher show it, so only someone at the
// server's machine can set the first admin password.
async function issueSetupCode() {
  const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)]).join("");
  run(
    `INSERT INTO auth_setup (id, codeHash) VALUES (1, @hash)
       ON CONFLICT(id) DO UPDATE SET codeHash = excluded.codeHash, createdAt = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    { hash: await hashSecret(code) }
  );
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

// Sets the first admin password with the set-up code, and signs `name` in as the admin. Refused
// from a device an admin may not sign in from, or it would sign them in to a session that is no use there.
async function completeSetup({ code, name, password } = {}, address) {
  if (!needsSetup()) throw refusal("The admin password is already set", 409, "CONFLICT");
  if (isKeptOut("admin", address)) throw refusal("Set the admin password on the computer that runs Lapstream.", 403, "DEVICE_NOT_ALLOWED");
  const who = checkName(name);
  checkPassword(password);
  const stored = get("SELECT codeHash FROM auth_setup WHERE id = 1");
  const typed = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!stored || !(await matches(typed, stored.codeHash))) throw refusal("That isn't the set-up code", 401, "WRONG_CODE");
  const hash = await hashSecret(password);
  // Checked again: two set-ups could both have passed the first check while hashing.
  if (!needsSetup()) throw refusal("The admin password is already set", 409, "CONFLICT");
  transaction(() => {
    run("INSERT INTO auth_passwords (level, hash) VALUES ('admin', @hash)", { hash });
    run("DELETE FROM auth_setup");
  })();
  return createSession("admin", who);
}

// Clears the admin password and signs every admin out, for a password forgotten at an event;
// returns the new set-up code. Run from the server's machine (bin/resetAdmin.js).
async function resetAdmin() {
  transaction(() => {
    run("DELETE FROM auth_passwords WHERE level = 'admin'");
    run("DELETE FROM auth_sessions WHERE level = 'admin'");
  })();
  return issueSetupCode();
}

module.exports = {
  IDLE_MS,
  atLeast,
  passwordsSet,
  needsSetup,
  adminFromOtherDevices,
  setAdminFromOtherDevices,
  createSession,
  sessionFor,
  signIn,
  signOut,
  setPassword,
  issueSetupCode,
  completeSetup,
  resetAdmin,
};
