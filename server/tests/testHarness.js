const fs = require("fs");
const path = require("path");
const os = require("os");
const { after } = require("node:test");

// Boots the real server (the actual production module, not a test double) against an
// isolated temp DB/settings file and an OS-assigned ephemeral port, so HTTP tests exercise
// the genuine request path. Must be called before any other module in the test file
// requires "../index.js" (or transitively "../db/db.js"), since DB_PATH/SETTINGS_PATH are
// read once at require time.
//
// Registers its own test.after() teardown so individual test files don't need to remember
// to close the server — without this, the WS heartbeat interval keeps the process alive
// and `node --test` hangs after the file's tests finish.
//
// `settings`, if given, is written as the settings file before the server reads it, for a
// test that needs a field no API sets.
//
// Every request is signed in at level `as` (admin unless given; null for nobody) unless it
// brings its own Authorization header or cookie, which is how the login tests sign in.
function bootServer({ settings = null, as = "admin" } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lapstream-test-"));
  process.env.DB_PATH = path.join(tmpDir, "db.sqlite");
  process.env.SETTINGS_PATH = path.join(tmpDir, "config.json");
  if (settings) fs.writeFileSync(process.env.SETTINGS_PATH, JSON.stringify(settings));
  process.env.WS_PORT = "0"; // OS-assigned free port avoids collisions between parallel test files

  const server = require("../index.js");

  if (as) {
    const { token } = require("../services/auth").createSession(as, `Test ${as}`);
    // Ahead of the app's own listener, so the header is in place before the access gate reads it.
    server.prependListener("request", (req) => {
      if (!req.headers.authorization && !req.headers.cookie) req.headers.authorization = `Bearer ${token}`;
    });
  }

  after(() => {
    server.wsWrapper?.close();
    server.close();
  });

  return server;
}

// A raceStore on its own temp database, for tests that need no HTTP server. Like bootServer,
// call it before anything requires "../db/db.js", since DB_PATH is read once. Returns the db
// helpers (`run`, `get`, `query`, `getDb`, ...) and `raceStore`; closes the database and
// deletes its folder after the file's tests.
function scratchStore(prefix = "race-store-") {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  process.env.DB_PATH = path.join(tmpDir, "db.sqlite");
  const db = require("../db/db");
  const raceStore = require("../services/raceStore");
  after(() => {
    try {
      db.getDb().close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* already closed, or the OS will clear tmp */
    }
  });
  return { ...db, raceStore };
}

// The active event, made the first time: a database starts with none, as a fresh install does.
function testEvent(raceStore) {
  return raceStore.getActiveEvent() ?? raceStore.createEvent({ name: "Test event", isActive: true });
}

// Race control's `timers` by type, address and timing point alone, as a test chose them, without the names and ids
// they were given.
const asChosen = (timers) => timers.map(({ type, address, timingPoint }) => ({ type, ...(address && { address }), ...(timingPoint && { timingPoint }) }));

// The route to race `heatId`'s saved result, for a test that changes a result over HTTP.
function resultRoute(heatId) {
  return `/api/heats/${heatId}/result`;
}

// Pilots made through `server`'s API, one for each of `names`, each name their nickname too,
// because a feed's entrants are matched on it.
async function makePilots(server, names) {
  const request = require("supertest");
  const out = [];
  for (const name of names) {
    const res = await request(server).post("/api/pilots").send({ name, nickname: name, code: name.slice(0, 6) });
    out.push(res.body.data);
  }
  return out;
}

// Sends a request to `server`'s API: `call("patch", path, body)`.
const callerFor = (server) => (method, path, body = {}) => require("supertest")(server)[method](path).send(body);

// Sends one that has to work, and resolves to its answer's `data`.
function senderFor(server) {
  const call = callerFor(server);
  return async (...asked) => {
    const res = await call(...asked);
    if (res.status !== 200) throw new Error(`${asked[0]} ${asked[1]} answered ${res.status}: ${JSON.stringify(res.body)}`);
    return res.body.data;
  };
}

// What a read answers, without the envelope.
const readerFor = (server) => async (path) => (await callerFor(server)("get", path)).body.data;

module.exports = { bootServer, callerFor, readerFor, senderFor, scratchStore, testEvent, asChosen, resultRoute, makePilots };
