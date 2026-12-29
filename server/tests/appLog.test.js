const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { TAIL_BYTES, readRecentLog } = require("../services/appLog");

// A log file holding `text`, deleted after the test.
function logHolding(t, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-log-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "lapstream.log");
  fs.writeFileSync(file, text);
  return file;
}

test("what isn't for a public report is left out of the log", async (t) => {
  const log = await readRecentLog(
    logHolding(
      t,
      [
        "backend stdout: Admin set-up code: AB12-CD34",
        "backend stdout: Active source: race-frame-url - http://robin:hunter2@192.168.1.20:8080/race?key=s3cret",
        "backend stderr: [db] pilot short codes are not unique; skipping the unique index. Fix these -- ACE: Alex Example | Sam Example",
        "backend stderr: ENOENT: open 'C:\\Users\\Robin Example\\AppData\\db.sqlite'",
        "backend stderr: at C:/Users/Robin Example/app/index.js:12",
        "backend stdout: Active source: race-control - the LapRF at 192.168.1.10",
      ].join("\n")
    )
  );
  for (const secret of ["AB12", "robin", "hunter2", "s3cret", "Alex", "Sam", "Robin"]) assert.ok(!log.includes(secret), `${secret} is still in:\n${log}`);
  for (const useful of ["Admin set-up code", "192.168.1.20:8080/race", "short codes are not unique", "db.sqlite", "index.js:12", "the LapRF at 192.168.1.10"])
    assert.ok(log.includes(useful), `${useful} is gone from:\n${log}`);
});

test("a long log is cut to its latest whole lines", async (t) => {
  const lines = Array.from({ length: 5000 }, (_, idx) => `line ${idx} of the log`);
  const log = await readRecentLog(logHolding(t, `${lines.join("\n")}\n`));
  assert.ok(log.length <= TAIL_BYTES);
  assert.match(log, /^line \d+ of the log\n/);
  assert.ok(log.endsWith(lines.at(-1)));
});

test("with no log there is nothing to show, and it is no error", async () => {
  assert.strictEqual(await readRecentLog(undefined), null);
  assert.strictEqual(await readRecentLog(path.join(os.tmpdir(), "no-such-folder", "lapstream.log")), null);
});
