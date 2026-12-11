const test = require("node:test");
const assert = require("node:assert");

const { agreement, distanceFrom, rankPlaces } = require("../services/formatEngine/places");

// The ranking Move… and a leftover's best guesses share, on plain places. Which slots a real race
// gets, with its evidence, is in http.formatFinish.test.js.

const row = (pilotId, laps, timeMs) => ({ pilotId, laps, timeMs });

test("a typed-in race agrees with a timed one only when every pilot is placed alike, laps and time", () => {
  const timed = [row(1, 3, 90000), row(2, 3, 93000), row(3, 0, null)];
  assert.strictEqual(agreement(timed, [row(1, 3, 90060), row(2, 3, 92950), row(3, 0, null)]).agrees, true, "within a tenth, and a pilot who didn't start");

  const slow = agreement(timed, [row(1, 3, 90150), row(2, 3, 93000), row(3, 0, null)]);
  assert.strictEqual(slow.agrees, false);
  assert.deepStrictEqual(slow.places.map((place) => place.sameTime), [false, true, true], "the time marked is the one past a tenth");

  assert.strictEqual(agreement(timed, [row(2, 3, 93000), row(1, 3, 90000), row(3, 0, null)]).agrees, false, "another finishing order");
  assert.strictEqual(agreement(timed, [row(1, 2, 90000), row(2, 3, 93000), row(3, 0, null)]).agrees, false, "a lap fewer");
  assert.strictEqual(agreement(timed, [row(1, 3, 90000), row(2, 3, null), row(3, 0, null)]).agrees, false, "a time missing on one side");
  assert.strictEqual(agreement(timed, timed.slice(0, 2)).agrees, false, "a pilot missing");
});

test("nearness is measured from between the races flown just before and after", () => {
  assert.strictEqual(distanceFrom(5, 3, 8), 0);
  assert.ok(distanceFrom(9, 3, 8) > distanceFrom(8, 3, 8));
  assert.ok(distanceFrom(1, 3, 8) > distanceFrom(2, 3, 8));
  assert.strictEqual(distanceFrom(4, 3, null), 0, "the slot after the race before, when none flew after");
  assert.strictEqual(distanceFrom(4, null, null), null, "unknown for a race with nothing flown around it");
});

test("nearness ranks places alike in all else, ahead of the running order", () => {
  const place = (index, distance) => ({ index, exact: true, common: [1, 2], holds: "empty", typedInRace: null, distance });
  assert.deepStrictEqual(rankPlaces([place(1, 3), place(5, 0), place(9, 1)]).map((p) => p.index), [5, 9, 1]);
  assert.deepStrictEqual(rankPlaces([place(5, null), place(1, null)]).map((p) => p.index), [1, 5], "the running order when where it flew isn't known");
});
