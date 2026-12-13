const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");
const { handDrawnFormat } = require("./formatFixture");

// A typed-in race (`source = 'manual'`): a result typed in by hand, as when the feed missed the
// race. In its slot it counts in the format and the event's figures. One migration 79 put in its
// slot didn't move the running order, so the order goes on from the slot a timed race filled
// last. It wasn't flown at a time we know, so whatever asks what flew last passes over it. When a
// typed-in race moves the order is in http.formatFinish.test.js.

const { run, raceStore } = scratchStore("typed-in-fills-");

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run(`INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Quals', 1, 1)`, { eventId: event.id });
run("INSERT INTO pilots (id, name, code) VALUES (1, 'Ada', 'ADA'), (2, 'Bo', 'BO'), (3, 'Cy', 'CY'), (4, 'Di', 'DI')");
// Two line-ups, raced round after round: group:1:0, group:1:1, group:2:0...
raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [[1, 2], [3, 4]]));

// A finished timed race with a lap each for `pilots`, in `slotKey`.
function feedRace(id, pilots, slotKey) {
  run(
    `INSERT INTO heats (id, eventId, sessionId, heatNumber, label, finishedAt, source)
     VALUES (@id, @eventId, 1, @id, @label, '2026-11-09T12:00:00.000Z', 'feed')`,
    { id, eventId: event.id, label: `Race ${id}` }
  );
  pilots.forEach((pilotId) => run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @id, 30, 1)", { pilotId, id }));
  raceStore.fillSlot(event.id, slotKey, id);
}

// A typed-in race saved after the timed ones, with two laps each for `pilots`: in `slotKey` as
// migration 79 puts one, its fill moving nothing, or in no slot without one.
function typedInRace(id, pilots, slotKey = null) {
  run(
    `INSERT INTO heats (id, eventId, sessionId, heatNumber, finishedAt, source)
     VALUES (@id, @eventId, 1, @id, '2026-11-09T13:00:00.000Z', 'manual')`,
    { id, eventId: event.id }
  );
  if (slotKey) run("INSERT INTO slot_races (heatId, eventId, slotKey, seq) VALUES (@id, @eventId, @slotKey, NULL)", { id, eventId: event.id, slotKey });
  raceStore.saveResultVersion(id, {
    source: "manual",
    entries: pilots.map((pilotId, i) => ({ pilotId, position: i + 1, laps: [{ lapNumber: 1, lapTime: 28 }, { lapNumber: 2, lapTime: 27 }] })),
  });
}

const nextSlot = () => raceStore.evaluateEventFormat(event.id).order.next?.id ?? null;

test("a typed-in race counts in the format and the event", () => {
  feedRace(1, [1, 2], "group:1:0");
  assert.strictEqual(nextSlot(), "group:1:1");

  typedInRace(10, [1, 2], "group:2:0");
  const result = raceStore.evaluateEventFormat(event.id);
  const run2 = result.state.runs["group:2:0"];
  assert.strictEqual(run2.heatId, 10);
  assert.strictEqual(run2.seq, null);
  assert.deepStrictEqual(run2.entries.map((e) => [String(e.pilotId), e.laps]), [["1", 2], ["2", 2]]);
  assert.strictEqual(result.order.slots.find((s) => s.id === "group:2:0").state, "done");
  assert.strictEqual(raceStore.getStandings(event.id).totalsByPilot["1"].laps, 3, "its laps count with the timed race's");
  assert.deepStrictEqual(raceStore.listRacedPilotIds(event.id), [1, 2]);
});

test("a typed-in race migration 79 put in its slot leaves what runs next where it was", () => {
  assert.strictEqual(nextSlot(), "group:1:1", "the order still goes on from the last timed race");
  feedRace(2, [3, 4], "group:1:1");
  assert.strictEqual(nextSlot(), "group:2:1", "and passes over the slot the typed-in race filled");
});

test("a typed-in race's laps name the session its slot runs in, and come before every race flown", () => {
  const laps = raceStore.getStandings(event.id).timedLapsByPilot["1"];
  const typedIn = laps.filter((lap) => lap.heatId === 10);
  assert.deepStrictEqual(
    typedIn.map((lap) => [lap.sessionId, lap.lapNumber]),
    [
      [1, 1],
      [1, 2],
    ]
  );
  assert.ok(laps.indexOf(typedIn[0]) < laps.findIndex((lap) => lap.heatId === 1), "listed before every race flown");
});

test("a pilot's last lap is from the last race they flew, not one typed in after it", () => {
  assert.strictEqual(raceStore.getStandings(event.id).lastLapsByPilot["1"].lapTimeMs, 30000);
});

test("the last race to finish is a timed one, and a typed-in race saved after it doesn't make its result final", () => {
  assert.strictEqual(raceStore.getLastFinishedHeatId(event.id), 2);
  assert.strictEqual(raceStore.getLastRaceRecap(event.id).resultStatus, "provisional", "no race has started since");
});

test("a typed-in race saved while a race is flown leaves that race counting", () => {
  run("INSERT INTO heats (id, eventId, sessionId, heatNumber, startedAt, source) VALUES (3, @eventId, 1, 3, '2026-11-09T14:00:00.000Z', 'feed')", {
    eventId: event.id,
  });
  run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (3, 3, 29, 1)");
  typedInRace(11, [1, 2]);
  assert.strictEqual(raceStore.getStandings(event.id).totalsByPilot["3"].laps, 2, "race 2's lap and the live race's");
});

test("the feed never writes to a typed-in race: one with the same numbers makes the next run", () => {
  run(
    `INSERT INTO heats (id, eventId, sessionId, heatNumber, roundNumber, heatInRound, runNumber, finishedAt, source)
     VALUES (20, @eventId, 1, 20, 5, 1, 1, '2026-11-09T15:00:00.000Z', 'manual')`,
    { eventId: event.id }
  );
  const heat = raceStore.resolveHeatForLive({ ref: { round: 5, heat: 1 }, label: "Round 5 Heat 1" });
  assert.notStrictEqual(heat.id, 20);
  assert.strictEqual(heat.runNumber, 2);
});
