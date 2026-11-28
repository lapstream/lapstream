const test = require("node:test");
const assert = require("node:assert");
const { scratchStore } = require("./testHarness");
const { handDrawnFormat } = require("./formatFixture");

// A slot filled by a typed-in result alone (migration 67): a saved result counts in it with no
// race of ours, as when the feed missed the race. It counts in the format and the event's
// figures, but the running order goes on from the slot the feed filled last, so a typed-in result
// can't skip the races ahead.

const { run, raceStore } = scratchStore("typed-in-fills-");

const event = raceStore.ensureActiveEvent();
run("DELETE FROM sessions");
run(`INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Quals', 1, 1)`, { eventId: event.id });
run("INSERT INTO pilots (id, name, code) VALUES (1, 'Ada', 'ADA'), (2, 'Bo', 'BO'), (3, 'Cy', 'CY'), (4, 'Di', 'DI')");
// Two line-ups, raced round after round: group:1:0, group:1:1, group:2:0...
raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [[1, 2], [3, 4]]));

// A finished race of ours with a lap each for `pilots`, in `slotKey`.
function feedRace(id, pilots, slotKey) {
  run(`INSERT INTO heats (id, eventId, sessionId, heatNumber, label, finishedAt) VALUES (@id, @eventId, 1, @id, @label, '2026-11-09T12:00:00.000Z')`, {
    id,
    eventId: event.id,
    label: `Race ${id}`,
  });
  pilots.forEach((pilotId) => run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @id, 30, 1)", { pilotId, id }));
  raceStore.fillSlot(event.id, slotKey, id);
}

const typeIn = (slotKey, pilots) =>
  raceStore.saveResultVersion(
    { eventId: event.id, slotKey },
    { source: "manual", entries: pilots.map((pilotId, i) => ({ pilotId, position: i + 1, laps: [{ lapNumber: 1, lapTime: 28 }, { lapNumber: 2, lapTime: 27 }] })) }
  );

const nextSlot = () => raceStore.evaluateEventFormat(event.id).order.next?.id ?? null;

test("a typed-in result fills a slot with no race of ours, and counts in the format and the event", () => {
  feedRace(1, [1, 2], "group:1:0");
  assert.strictEqual(nextSlot(), "group:1:1");

  typeIn("group:2:0", [1, 2]);
  const result = raceStore.evaluateEventFormat(event.id);
  const run2 = result.state.runs["group:2:0"];
  assert.strictEqual(run2.heatId, null, "no race is made to hold it");
  assert.strictEqual(run2.seq, null);
  assert.deepStrictEqual(run2.entries.map((e) => [String(e.pilotId), e.laps]), [["1", 2], ["2", 2]]);
  assert.strictEqual(result.order.slots.find((s) => s.id === "group:2:0").state, "done");
  assert.strictEqual(raceStore.getStandings(event.id).totalsByPilot["1"].laps, 3, "its laps count with the race's");
  assert.deepStrictEqual(raceStore.listRacedPilotIds(event.id), [1, 2]);
});

test("a typed-in result leaves what runs next where it was", () => {
  assert.strictEqual(nextSlot(), "group:1:1", "the order still goes on from the feed's last race");
  feedRace(2, [3, 4], "group:1:1");
  assert.strictEqual(nextSlot(), "group:2:1", "and passes over the slot the typed-in result filled");
});

test("a typed-in lap names its slot and the session that runs it", () => {
  const laps = raceStore.getStandings(event.id).timedLapsByPilot["1"];
  const typedIn = laps.filter((lap) => lap.heatId == null);
  assert.deepStrictEqual(
    typedIn.map((lap) => [lap.slotKey, lap.sessionId, lap.lapNumber]),
    [
      ["group:2:0", 1, 1],
      ["group:2:0", 1, 2],
    ]
  );
  assert.ok(laps.indexOf(typedIn[0]) < laps.findIndex((lap) => lap.heatId === 1), "listed before every race we hold");
});
