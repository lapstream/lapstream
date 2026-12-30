const test = require("node:test");
const assert = require("node:assert");
const { manualClock } = require("../services/clock");
const { createReading } = require("../services/driverSync");

// What the drivers share, on its own: a reading with every line it hands over.
function reading() {
  const lines = [];
  return { lines, ...createReading({ clock: manualClock(0), onLine: (line) => lines.push(line), quietMs: 5000 }) };
}
const crossing = (number) => ({ timerSlot: 1, timerUs: 1000, peak: 90, number, resent: false, raw: "" });

// Listing every crossing up to a number like this one takes all the server's memory.
const FAR_TOO_MANY = 1e9;

test("a count far past the last is garbled, not crossings missed, and the numbering carries on from before it", () => {
  const { lines, book, report } = reading();
  [3, FAR_TOO_MANY, 5].forEach((count) => report(book.count(count)));
  assert.deepStrictEqual(lines.map(({ event, from, until }) => [event, from, until]), [["garbled", undefined, undefined], ["missed", 4, 5]]);
});

test("a crossing numbered far past the last is garbled and not handed on", () => {
  const { lines, crossing: crossed } = reading();
  [1, FAR_TOO_MANY, 2].forEach((number) => crossed(crossing(number)));
  assert.deepStrictEqual(lines.map(({ kind, event, number }) => event ?? [kind, number]), [["crossing", 1], "garbled", ["crossing", 2]]);
});

test("a first count that was far too high is put right by the next, as a timer that restarted", () => {
  const { lines, book, report } = reading();
  [FAR_TOO_MANY, FAR_TOO_MANY - 1, 2].forEach((count) => report(book.count(count)));
  assert.deepStrictEqual(lines.map(({ event }) => event), ["restarted", "garbled", "missed"]);
});
