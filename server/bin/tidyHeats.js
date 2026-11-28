#!/usr/bin/env node
//
// One-off clean-up after the heat-identity change (migrations 31 + 32).
//
// Before heats had a key, the live feed left a duplicate of every race behind at its
// checkered flag -- often two or three copies of one race, holding the same laps. This
// removes the copies that are provably redundant (see tidyDuplicateHeats in
// raceStore/heats.js: every lap and result they hold exists identically in the run that is
// kept).
//
// Usage (stop the server first -- two processes must not write one database):
//   node server/bin/tidyHeats.js                  preview only, writes nothing
//   node server/bin/tidyHeats.js --apply          remove the redundant copies
//
// DB_PATH picks the database, as it does for the server (default: data/db.sqlite).
// Opening the database runs any pending migrations, exactly as starting the server would.

const path = require("path");

const apply = process.argv.includes("--apply");

const db = require(path.join(__dirname, "..", "db", "db"));
const raceStore = require(path.join(__dirname, "..", "services", "raceStore"));

const eventId = raceStore.resolveEventId(null);
if (!eventId) {
  console.error("No active event.");
  process.exit(1);
}
const event = raceStore.getEvent(eventId);
console.log(`Event: ${event.name} (id ${eventId})${apply ? "" : "  -- PREVIEW, nothing will be written"}`);

const before = raceStore.listHeats(eventId).length;
const tidy = raceStore.tidyDuplicateHeats(eventId, { dryRun: !apply });
console.log(`\nRedundant copies ${apply ? "removed" : "to remove"}: ${tidy.removed.length}`);
tidy.removed.forEach((row) =>
  console.log(`  heat ${row.id}  Round ${row.roundNumber} Heat ${row.heatInRound}  "${row.label}"  (copy of heat ${row.duplicateOf})`)
);
if (tidy.multiRunHeats.length) {
  console.log("\nHeats still run more than once (left for you to look at):");
  tidy.multiRunHeats.forEach((k) =>
    console.log(`  Round ${k.roundNumber} Heat ${k.heatInRound}: heats ${k.heatIds.join(", ")}`)
  );
}
if (apply) console.log(`\nHeats in the event: ${before} -> ${raceStore.listHeats(eventId).length}`);

console.log(`\nIntegrity check: ${db.getDb().pragma("integrity_check", { simple: true })}`);
// Fold the journal back into db.sqlite so the file on its own is complete -- it is copied
// between machines, and a db.sqlite without its -wal is missing writes.
db.getDb().pragma("wal_checkpoint(TRUNCATE)");
db.getDb().close();
