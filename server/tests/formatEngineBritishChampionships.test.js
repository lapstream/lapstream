const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Acceptance test for the format against the real record: British Championships 2026, rebuilt as
// its championship format with every race that counted in its slot. The A final was three runs
// scored 10-7-5-3-1-0, and the published table is in docs/design/ranking-groups.md. A1 and A2
// were each re-run, and the re-runs fill their slots.
//
// The fixture is that event alone, cut from the database it was raced into: its races, laps,
// results and format as they were, with every pilot renamed but KPV.
//
// It is copied first: opening it runs migrations, and a fixture must never be written by a test.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "format-engine-bc-"));
fs.copyFileSync(path.join(__dirname, "fixtures", "british-championships-2026.sqlite"), path.join(tmpDir, "db.sqlite"));
process.env.DB_PATH = path.join(tmpDir, "db.sqlite");

const { query } = require("../db/db");
const raceStore = require("../services/raceStore");
const { buildBoards } = require("../services/boards");

const eventId = query("SELECT id FROM events WHERE name = 'British Championships 2026'")[0].id;
const nickById = Object.fromEntries(raceStore.listPilots().map((p) => [String(p.id), p.nickname]));

// A line-up locked with other pilots than the rule seeds would be a conflict, so a clean
// evaluation also says the qualifying ranking seeds exactly the finals the director drew.
test("the format is clean: every pilot placed once, every race in its slot, the finals as they ran", () => {
  const { checks, order } = raceStore.evaluateEventFormat(eventId);
  assert.deepStrictEqual(checks.filter((c) => c.level === "warn" || c.level === "bad"), []);
  // 70 qualifying heats and 12 finals; the three aborted finals count for nothing. 18 of the
  // heats the feed missed are typed-in races, made by migration 79 from the site's results.
  assert.strictEqual(order.slots.filter((slot) => slot.state === "done").length, 82);
  const typedIn = query("SELECT COUNT(*) AS n FROM slot_races sr JOIN heats h ON h.id = sr.heatId WHERE sr.eventId = @eventId AND h.source = 'manual'", { eventId });
  assert.deepStrictEqual([raceStore.listSlots(eventId).length, typedIn[0].n], [82, 18]);
});

test("the event result reproduces the published A final table", () => {
  const { boards } = buildBoards({ inputs: raceStore.getBoardInputs({ eventId }), standings: raceStore.getStandings(eventId) });
  const aFinal = boards["event-result"].rows.filter((row) => row.section === "A Final");
  assert.deepStrictEqual(
    aFinal.map((row) => [row.position, nickById[row.pilotId], row.points]),
    [
      [1, "quilby", 20],
      [2, "FPV Barnaby", 18],
      [3, "SpiralS", 11],
      [4, "KPV", 11],
      [5, "Dale Flyer", 10],
      [6, "BadAndBold", 8],
    ]
  );

  // The tie break the pilots were told on the day: level on laps, 4.235s apart on time.
  const ranking = raceStore.evaluateEventFormat(eventId).ev.info["final-A"].ranking;
  const [spirals, kpv] = [ranking[2], ranking[3]];
  assert.deepStrictEqual([spirals.laps, kpv.laps], [8, 8]);
  assert.strictEqual((spirals.time / 1000).toFixed(3), "165.414");
  assert.strictEqual((kpv.time / 1000).toFixed(3), "169.650");
  assert.strictEqual(((kpv.time - spirals.time) / 1000).toFixed(3), "4.235");
});
