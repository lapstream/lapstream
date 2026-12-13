const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");
const { oneGroupFormat } = require("./formatFixture");

// What counts is a slot's (migration 66). The event's figures read each slot's result and the
// race being flown, the event's newest race until it finishes; a finished race in no slot
// counts for nothing, though it keeps its record and still shows its own result.

const { run, raceStore } = scratchStore("counts-by-slot-");

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run(`INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Quals', 1, 1)`, { eventId: event.id });
run("INSERT INTO pilots (id, name, code) VALUES (1, 'Ada', 'ADA'), (2, 'Bo', 'BO')");
raceStore.saveFormatVersion(event.id, oneGroupFormat(1));

// A race with laps for pilot 1 (seconds), finished unless `finished` is false.
function seedRace(id, laps, { finished = true } = {}) {
  run(
    `INSERT INTO heats (id, eventId, sessionId, heatNumber, label, finishedAt)
     VALUES (@id, @eventId, 1, @id, @label, @finishedAt)`,
    { id, eventId: event.id, label: `Race ${id}`, finishedAt: finished ? "2026-11-09T12:00:00.000Z" : null }
  );
  laps.forEach((lapTime, i) =>
    run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (1, @id, @lapTime, @lapNumber)", { id, lapTime, lapNumber: i + 1 })
  );
  return id;
}

const eventLaps = () => raceStore.getStandings(event.id).totalsByPilot["1"]?.laps ?? 0;

test("a finished race in no slot counts towards nothing, and still shows its own result", () => {
  raceStore.fillSlot(event.id, "group:1:0", seedRace(1, [30, 31]));
  const loose = seedRace(2, [29, 28, 27]);

  assert.strictEqual(eventLaps(), 2, "only the race in its slot counts");
  assert.strictEqual(raceStore.getHeatResults(loose).results[0].laps, 3, "the loose race keeps its record");
});

test("the race being flown counts as it runs, and stops counting once a later race starts", () => {
  const running = seedRace(3, [30], { finished: false });
  assert.strictEqual(eventLaps(), 3, "its slot is filled at the checkered, but it counts already");

  // Abandoned for a restart: the restart is the newest race now, and the first run drops out.
  seedRace(4, [], { finished: false });
  assert.strictEqual(eventLaps(), 2);
  assert.strictEqual(raceStore.getHeatResults(running).results[0].laps, 1, "but keeps its record");
});

test("an unfinished race that already fills a slot counts once", () => {
  raceStore.fillSlot(event.id, "group:2:0", seedRace(5, [30, 30], { finished: false }));
  assert.strictEqual(eventLaps(), 4);
});
