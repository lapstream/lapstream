const test = require("node:test");
const assert = require("node:assert");
const { scratchStore, testEvent } = require("./testHarness");

const { run, raceStore } = scratchStore("race-control-restage-");
const { scratchRaceControl } = require("./raceControlSourceFixture");
const { handDrawnFormat } = require("./formatFixture");

// A change on the Format page reaches a race staged and not yet run: it is staged
// again when it would now be staged differently, left alone when it wouldn't, and a race being
// re-run keeps what it was staged with.

const event = testEvent(raceStore);
run("DELETE FROM sessions");
run("INSERT INTO sessions (id, eventId, name, orderNumber, isActive) VALUES (1, @eventId, 'Practice', 1, 1)", { eventId: event.id });
const PILOTS = [401, 402];
PILOTS.forEach((id) => run("INSERT INTO pilots (id, name, code, nickname) VALUES (@id, @name, @code, @nickname)", { id, name: `Pilot ${id}`, code: `P${id}`, nickname: `Nick${id}` }));
// Practice: best 3 consecutive laps, open-ended, on the event's channels, minimum lap and countdown.
const PRACTICE = { rankingMode: "consecutive", raceDistance: null, scoringLaps: 3, repeats: 3 };
const saveFormat = (rules) => raceStore.saveFormatVersion(event.id, handDrawnFormat(1, [PILOTS], { ...PRACTICE, ...rules }));
saveFormat({});

const START = Date.parse("2026-11-22T16:40:00Z");
const { source, clock } = scratchRaceControl(test, { raceStore, start: START });
const status = () => source.raceControl();
const later = (ms) => clock.runUntil(clock.now() + ms);

test("a time limit set after a race was staged reaches it before its start", () => {
  source.start();
  const staged = status().raceId;
  assert.strictEqual(status().race.rules.timeLimitMs, null);
  later(1000);
  saveFormat({ timeLimitSeconds: 120 });
  source.databaseChanged();
  assert.strictEqual(status().state, "staged");
  assert.strictEqual(status().race.rules.timeLimitMs, 120000);
  assert.notStrictEqual(status().raceId, staged, "staged again, with a log of its own");
});

test("a change that doesn't alter the race leaves it staged as it was", () => {
  const staged = status().raceId;
  later(1000);
  saveFormat({ timeLimitSeconds: 120 });
  source.databaseChanged();
  assert.strictEqual(status().raceId, staged);
});

test("the event's channels, minimum lap and countdown reach the staged race and the one after it, but not a setting the group has of its own", () => {
  raceStore.updateEvent(event.id, { channelsMhz: [5695, 5880], minLapSeconds: 6, countdown: "beeps" });
  source.databaseChanged();
  const { race } = status();
  assert.deepStrictEqual([race.seats.map((seat) => seat.frequencyMhz), race.rules.minLapMs, race.countdown], [[5695, 5880], 6000, "beeps"]);
  const after = () => raceStore.getRaceAfter(1, race.slotKey).seats.map((seat) => seat.frequencyMhz);
  assert.deepStrictEqual(after(), [5695, 5880]);
  raceStore.updateEvent(event.id, { channelsMhz: [5732, 5843] });
  assert.deepStrictEqual(after(), [5732, 5843]);

  saveFormat({ timeLimitSeconds: 120, countdown: "random" });
  source.databaseChanged();
  assert.strictEqual(status().race.countdown, "random");

  saveFormat({ timeLimitSeconds: 120 });
  source.databaseChanged();
  assert.strictEqual(status().race.countdown, "beeps", "its own taken off, it has the event's again");
});

test("a race being re-run keeps the rules it was staged with", () => {
  later(5000);
  source.command({ kind: "start" });
  later(3000);
  assert.strictEqual(status().state, "racing");
  source.command({ kind: "end" });
  source.command({ kind: "re-run" });
  const staged = status().raceId;
  saveFormat({ timeLimitSeconds: 60 });
  source.databaseChanged();
  assert.deepStrictEqual([status().state, status().raceId, status().race.rules.timeLimitMs], ["staged", staged, 120000]);
});
