const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");

// Deleting things has broken twice in the same way, and will again unless something checks.
//
// Every table that references `pilots`, `heats` or `events` WITHOUT a cascade has to be
// cleared by hand in the matching delete function. Miss one and the symptom is miserable to
// diagnose: most rows delete fine, a few refuse with a bare "FOREIGN KEY constraint failed",
// and which ones depends entirely on what data happens to exist. It went unnoticed when lap
// corrections were added and again when the running order was, because a freshly seeded test
// database has neither.
//
// So this reads the SCHEMA rather than a hand-kept list: for each blocking reference it
// seeds a row, deletes the parent, and requires it to succeed. A new table with a blocking
// foreign key fails here the day it is added.

const { getDb, run, query, raceStore } = scratchStore("deletes-");

// Fill in whatever else the table insists on. Driven off the schema rather than a list of
// known columns, so a NOT NULL column added tomorrow does not turn this guard into a
// failure about the test's own seeding.
function withRequiredColumns(table, cols) {
  const filled = { ...cols };
  const sql = getDb().prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name = ?").get(table).sql;
  getDb()
    .pragma(`table_info(${table})`)
    .forEach((col) => {
      if (col.pk || !col.notnull || col.dflt_value !== null) return;
      if (filled[col.name] !== undefined) return;
      const type = String(col.type || "").toUpperCase();
      // A column limited to a list (`CHECK (kind IN ('laps', ...))`) takes the first value on it.
      const allowed = sql.match(new RegExp(`CHECK \\(${col.name} IN \\('([^']*)'`));
      filled[col.name] = allowed
        ? allowed[1]
        : type.includes("INT") || type.includes("REAL") || type.includes("NUM")
        ? 1
        : "x";
    });
  return filled;
}

// Foreign keys pointing at `target` that will REFUSE a delete: no cascade, no set-null.
function blockingReferences(target) {
  const db = getDb();
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name);

  const found = [];
  tables.forEach((table) => {
    db.pragma(`foreign_key_list(${table})`).forEach((fk) => {
      if (fk.table !== target) return;
      if (fk.on_delete === "CASCADE" || fk.on_delete === "SET NULL") return;
      found.push({ table, column: fk.from });
    });
  });
  return found;
}

test("foreign keys are actually enforced, or none of this means anything", () => {
  assert.strictEqual(getDb().pragma("foreign_keys", { simple: true }), 1);
});

test("every table that blocks a PILOT delete is handled", () => {
  const refs = blockingReferences("pilots");
  assert.ok(refs.length >= 4, `expected several blocking references, saw ${refs.length}`);

  const event = testEvent(raceStore);
  run("UPDATE sessions SET isActive = 0");
  const session = raceStore.createSession(event.id, { name: "Deletes P", isActive: true });
  const heat = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: "H" });

  const unhandled = [];
  refs.forEach(({ table, column }) => {
    const pilotId = run(
      "INSERT INTO pilots (name, nickname, code) VALUES (@n, @n, @n)",
      { n: `FK_${table}_${column}`.slice(0, 40) }
    ).lastInsertRowid;

    // A minimal row in the referencing table. Columns beyond the keys are left to their
    // defaults, which is enough to make the foreign key bite.
    const cols = { [column]: pilotId };
    const info = getDb().pragma(`table_info(${table})`);
    if (info.some((c) => c.name === "heatId")) cols.heatId = heat.id;
    if (info.some((c) => c.name === "eventId")) cols.eventId = event.id;
    if (info.some((c) => c.name === "seat")) cols.seat = 1;
    const row = withRequiredColumns(table, cols);
    const names = Object.keys(row);
    run(
      `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map((n) => `@${n}`).join(", ")})`,
      row
    );

    try {
      raceStore.deletePilot(pilotId);
    } catch (error) {
      unhandled.push(`${table}.${column} (${error.message})`);
    }
  });

  assert.deepStrictEqual(
    unhandled,
    [],
    `deletePilot does not clear: ${unhandled.join(", ")} -- add them to raceStore/pilots.js`
  );
});

// `sourcePilotId` is the timing system's driver number, which can equal any of our pilot ids:
// deleting pilot 93 once took the alias of the timing system's driver 93 with it.
test("deleting a pilot takes their aliases, not one whose driver number is their id", () => {
  const pilot = (name) => run("INSERT INTO pilots (name, nickname) VALUES (@name, @name)", { name }).lastInsertRowid;
  const doomed = pilot("ALIAS_DOOMED");
  const other = pilot("ALIAS_OTHER");
  const alias = (pilotId, sourcePilotId, rawNickname) =>
    run("INSERT INTO pilot_aliases (pilotId, sourcePilotId, rawNickname, normalizedNickname, matchedBy) VALUES (@pilotId, @sourcePilotId, @rawNickname, @rawNickname, 'manual')", { pilotId, sourcePilotId, rawNickname });
  alias(doomed, 500, "doomed feed name");
  alias(other, doomed, "other feed name");

  raceStore.deletePilot(doomed);

  assert.deepStrictEqual(raceStore.listPilotAliases(null, null, doomed), []);
  assert.deepStrictEqual(raceStore.listPilotAliases(null, null, other).map((a) => a.rawNickname), ["other feed name"]);
});

test("every table that blocks a HEAT delete is handled", () => {
  const refs = blockingReferences("heats");
  const event = testEvent(raceStore);
  const session = raceStore.createSession(event.id, { name: "Deletes H" });

  const unhandled = [];
  refs.forEach(({ table, column }) => {
    const heat = raceStore.createHeat({
      eventId: event.id,
      sessionId: session.id,
      label: `FK ${table}`,
    });
    const pilotId = run(
      "INSERT INTO pilots (name, nickname, code) VALUES (@n, @n, @n)",
      { n: `FKH_${table}`.slice(0, 40) }
    ).lastInsertRowid;

    const cols = { [column]: heat.id };
    const info = getDb().pragma(`table_info(${table})`);
    if (info.some((c) => c.name === "pilotId")) cols.pilotId = pilotId;
    if (info.some((c) => c.name === "eventId")) cols.eventId = event.id;
    if (info.some((c) => c.name === "url")) cols.url = `https://example.test/${table}/${heat.id}`;
    if (info.some((c) => c.name === "kind")) cols.kind = "race_result";
    const row = withRequiredColumns(table, cols);
    const names = Object.keys(row);
    run(
      `INSERT INTO ${table} (${names.join(", ")}) VALUES (${names.map((n) => `@${n}`).join(", ")})`,
      row
    );

    try {
      raceStore.deleteHeat(heat.id);
    } catch (error) {
      unhandled.push(`${table}.${column} (${error.message})`);
    }
  });

  assert.deepStrictEqual(
    unhandled,
    [],
    `deleteHeat does not clear: ${unhandled.join(", ")} -- add them to raceStore/heats.js`
  );
});

test("an event with aliases, results, feed changes and a format still deletes", () => {
  // The shape of a real event that has actually been raced, which is exactly the one that
  // refuses to go when a delete path has fallen behind the schema.
  const keeper = raceStore.createEvent({ name: "Keeper", isActive: true });
  raceStore.setActiveEvent(keeper.id);

  const doomed = raceStore.createEvent({ name: "Doomed" });
  const session = raceStore.createSession(doomed.id, { name: "Qualifying" });
  const heat = raceStore.createHeat({ eventId: doomed.id, sessionId: session.id, label: "Heat 1" });
  const pilotId = run(
    "INSERT INTO pilots (name, nickname, code) VALUES ('EVDEL', 'EVDEL', 'EVD')"
  ).lastInsertRowid;

  run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@p, @h, 30.5, 1)", {
    p: pilotId,
    h: heat.id,
  });
  raceStore.saveFormatVersion(doomed.id, { nodes: {}, frames: [] });
  raceStore.fillSlot(doomed.id, "qualifying:1:0", heat.id);
  raceStore.saveResultVersion(heat.id, { source: "manual", entries: [{ pilotId, laps: [{ lapTime: 30.4 }] }] });
  run("INSERT INTO feed_lap_changes (heatId, pilotId, lapNumber, fromMs, toMs) VALUES (@h, @p, 1, 30600, 30500)", {
    h: heat.id,
    p: pilotId,
  });
  run(
    "INSERT INTO pilot_aliases (eventId, pilotId, rawNickname, normalizedNickname) VALUES (@e, @p, 'EVDEL', 'evdel')",
    { e: doomed.id, p: pilotId }
  );
  raceStore.lockLineup(doomed.id, "qualifying", 0, [{ pilotId: Number(pilotId), frequencyMhz: 5658 }], "raced");

  raceStore.deleteEvent(doomed.id);

  assert.strictEqual(query("SELECT id FROM events WHERE id = @id", { id: doomed.id }).length, 0);
  assert.strictEqual(
    query("SELECT id FROM pilot_aliases WHERE eventId = @id", { id: doomed.id }).length,
    0
  );
  ["format_versions", "slot_races", "lineup_locks", "lineup_channels"].forEach((table) =>
    assert.strictEqual(
      query(`SELECT eventId FROM ${table} WHERE eventId = @id`, { id: doomed.id }).length,
      0,
      `${table} goes with its event`
    )
  );
  assert.strictEqual(query("SELECT id FROM result_versions WHERE heatId = @id", { id: heat.id }).length, 0, "its race's results go with it");
  assert.deepStrictEqual(getDb().pragma("foreign_key_check"), [], "nothing left orphaned");
});

// The penalty matters: its table cascades from `heats` and its trigger bumps the version, so a
// delete that cleared `heat_versions` before the heat went would see the row written back.
test("deleting a race heat takes its version row with it", () => {
  const event = raceStore.createEvent({ name: "Version Delete" });
  const session = raceStore.createSession(event.id, { name: "Qualifying" });
  const heat = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: "V" });
  const pilotId = run("INSERT INTO pilots (name, nickname) VALUES ('VERDEL', 'VERDEL')").lastInsertRowid;
  run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@p, @h, 30.5, 1)", { p: pilotId, h: heat.id });
  run("INSERT INTO penalties (heatId, pilotId, name, kind, amount) VALUES (@h, @p, 'Cut', 'laps', 1)", {
    h: heat.id,
    p: pilotId,
  });
  const versionRows = () => query("SELECT heatId FROM heat_versions WHERE heatId = @id", { id: heat.id });
  assert.strictEqual(versionRows().length, 1, "the race has a version to lose");

  raceStore.deleteHeat(heat.id);

  assert.deepStrictEqual(versionRows(), []);
});

// A deleted race stops filling its slot, so the format waits for that race again, and only
// that race: another race's slot is not collateral damage.
test("deleting a race heat empties its own slot and no other", () => {
  const event = raceStore.createEvent({ name: "Slot Delete", isActive: true });
  raceStore.setActiveEvent(event.id);
  const session = raceStore.createSession(event.id, { name: "Qualifying", isActive: true });
  const kept = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: "K" });
  const doomed = raceStore.createHeat({ eventId: event.id, sessionId: session.id, label: "D" });
  raceStore.saveFormatVersion(event.id, { nodes: {}, frames: [] });
  raceStore.fillSlot(event.id, "qualifying:1:0", kept.id);
  raceStore.fillSlot(event.id, "qualifying:1:1", doomed.id);

  raceStore.deleteHeat(doomed.id);

  assert.deepStrictEqual(
    raceStore.listSlots(event.id).map((slot) => [slot.slotKey, slot.heatId]),
    [["qualifying:1:0", kept.id]]
  );
});
