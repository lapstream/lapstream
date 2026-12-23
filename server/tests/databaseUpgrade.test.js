const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const Database = require("better-sqlite3");

// Opening a database another version of Lapstream made: an older one is copied, then upgraded or
// left as it was; a newer or damaged one is refused.

const V0_2_0 = 78;

// A data folder with a database as it stood at `version`, holding one pilot, and a settings file.
// `open()` opens it as the server does, and `versionOf()` reads a database file's version.
function dataFolder(t, version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "database-upgrade-"));
  const file = path.join(dir, "db.sqlite");
  const before = { DB_PATH: process.env.DB_PATH, SETTINGS_PATH: process.env.SETTINGS_PATH };
  Object.assign(process.env, { DB_PATH: file, SETTINGS_PATH: path.join(dir, "config.json") });
  fs.writeFileSync(process.env.SETTINGS_PATH, '{"recordingPostRollSeconds":17}');
  let opened = null;
  t.after(() => {
    opened?.close();
    Object.entries(before).forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value)));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const freshDb = () => {
    delete require.cache[require.resolve("../db/db")];
    return require("../db/db");
  };
  if (version) {
    const db = new Database(file);
    freshDb().applyMigrations(db, version);
    db.prepare("INSERT INTO pilots (name) VALUES ('Kept')").run();
    db.close();
  }
  return {
    file,
    copies: () => (fs.existsSync(path.join(dir, "before-upgrade")) ? fs.readdirSync(path.join(dir, "before-upgrade")).map((name) => path.join(dir, "before-upgrade", name)) : []),
    open: () => {
      opened?.close();
      opened = null;
      return (opened = freshDb().getDb());
    },
    edit: (sql) => {
      const db = new Database(file);
      db.exec(sql);
      db.close();
    },
  };
}

// Runs the server on the data folder, for a database it stops at.
const startServer = () => spawnSync(process.execPath, [path.join(__dirname, "../index.js")], { env: { ...process.env, WS_PORT: "0" }, encoding: "utf8", timeout: 20000 });

// A database file's version and its pilots.
function read(file) {
  const db = new Database(file, { readonly: true });
  const found = { version: db.pragma("user_version", { simple: true }), pilots: db.prepare("SELECT name FROM pilots").pluck().all() };
  db.close();
  return found;
}

test("an older database is copied with its settings, once, before it is upgraded", (t) => {
  const data = dataFolder(t, V0_2_0);
  const db = data.open();
  assert.ok(db.pragma("user_version", { simple: true }) > V0_2_0);
  const [copy, ...others] = data.copies();
  assert.strictEqual(others.length, 0);
  assert.deepStrictEqual(read(path.join(copy, "db.sqlite")), { version: V0_2_0, pilots: ["Kept"] });
  assert.match(fs.readFileSync(path.join(copy, "config.json"), "utf8"), /17/);
  data.open();
  assert.strictEqual(data.copies().length, 1, "none for a database already up to date");
});

test("a new database is not copied", (t) => {
  const data = dataFolder(t, null);
  data.open();
  assert.deepStrictEqual(data.copies(), []);
});

test("an upgrade that fails part-way leaves the database as it was, for the version before to open", (t) => {
  const data = dataFolder(t, V0_2_0);
  // In the way of migration 85, several after the first to run.
  data.edit("CREATE TABLE results_locks (id INTEGER)");
  assert.throws(() => data.open(), { code: "DATABASE_REFUSED", message: /left as it was/ });
  assert.deepStrictEqual(read(data.file), { version: V0_2_0, pilots: ["Kept"] });
  assert.deepStrictEqual(data.copies(), [], "no copy piles up for each try");
});

test("a damaged database stops the server, saying so and leaving it alone", (t) => {
  const data = dataFolder(t, V0_2_0);
  const damaged = Buffer.alloc(8192, "A");
  fs.writeFileSync(data.file, damaged);
  const run = startServer();
  assert.notStrictEqual(run.status, 0);
  assert.match(run.stderr, /^Can't open the database: .*damaged/m);
  assert.ok(run.stderr.includes(path.dirname(data.file)), "says which folder");
  assert.deepStrictEqual(fs.readFileSync(data.file), damaged);
});

test("a database from a newer version stops the server, saying so and leaving it alone", (t) => {
  const data = dataFolder(t, V0_2_0);
  data.edit("PRAGMA user_version = 9999");
  const run = startServer();
  assert.notStrictEqual(run.status, 0);
  assert.match(run.stderr, /^Can't open the database: .*newer version of Lapstream/m, "the line the launcher shows (electron/main.js)");
  assert.strictEqual(read(data.file).version, 9999);
});
