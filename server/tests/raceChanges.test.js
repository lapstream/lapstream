const test = require("node:test");
const assert = require("node:assert");
const { changeLine, decisionsOf, undoLine } = require("../services/timing/raceChanges");

// The race director's changes as lines, and the decisions in force worked out from them: undo
// takes back a whole change, a hand lap's id is never used twice, and a change that can't be made
// is refused saying why.

const RACE = { crossingIds: new Set([1, 2, 3]), pilotIds: new Set([7, 8]), fromMs: 1000, untilMs: 60000 };
const make = (changes, ops) => [...changes, changeLine({ ops, by: "Robin", attempt: 1, changes, race: RACE })];
const undo = (changes) => [...changes, undoLine({ by: "Robin", attempt: 1, changes })];

test("a change's ops make the decisions, and the latest wins for a crossing", () => {
  let changes = make([], [{ op: "stop", crossingId: 2 }]);
  changes = make(changes, [{ op: "add-lap", pilotId: 7, atMs: 31000, how: "peak" }]);
  changes = make(changes, [{ op: "count", crossingId: 2 }]);
  assert.deepStrictEqual(decisionsOf(changes), {
    stopped: [],
    counted: [2],
    handLaps: [{ id: "h1", pilotId: 7, atMs: 31000, how: "peak" }],
  });
  assert.deepStrictEqual(changes[0], { kind: "change", attempt: 1, by: "Robin", ops: [{ op: "stop", crossingId: 2 }] });
});

test("undo takes back a whole change, latest first, and a hand lap's id is never reused", () => {
  // A lap moved: the crossing stopped and a lap timed by hand in its place, as one change.
  let changes = make([], [
    { op: "stop", crossingId: 3 },
    { op: "add-lap", pilotId: 8, atMs: 42000, how: "hand" },
  ]);
  changes = make(changes, [{ op: "stop", crossingId: 1 }]);
  changes = undo(changes);
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [3], counted: [], handLaps: [{ id: "h1", pilotId: 8, atMs: 42000, how: "hand" }] });
  changes = undo(changes);
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [], counted: [], handLaps: [] });
  assert.throws(() => undo(changes), /nothing to undo/);
  changes = make(changes, [{ op: "add-lap", pilotId: 8, atMs: 43000, how: "typed" }]);
  assert.deepStrictEqual(decisionsOf(changes).handLaps.map((lap) => lap.id), ["h2"], "h1 was undone, not forgotten");
  changes = make(changes, [{ op: "remove-lap", handLapId: "h2" }]);
  assert.deepStrictEqual(decisionsOf(changes).handLaps, []);
});

test("a change that can't be made is refused, saying why", () => {
  const refused = (ops, message) => assert.throws(() => make([], ops), message);
  refused([], /needs something to change/);
  refused([{ op: "stop", crossingId: 9 }], /no crossing 9/);
  refused([{ op: "remove-lap", handLapId: "h1" }], /no lap timed by hand called h1/);
  refused([{ op: "delete", crossingId: 1 }], /no change called "delete"/);
  refused([{ op: "add-lap", pilotId: 9, atMs: 5000, how: "hand" }], /Pilot 9 isn't in this race/);
  refused([{ op: "add-lap", pilotId: 7, atMs: 5000, how: "guessed" }], /not "guessed"/);
  refused([{ op: "add-lap", pilotId: 7, atMs: 500, how: "hand" }], /between the tone and the end/);
  refused([{ op: "add-lap", pilotId: 7, atMs: 60000, how: "hand" }], /between the tone and the end/);
});

test("a lap moved on one screen can't be moved again from another that hasn't caught up", () => {
  const moveTo = (atMs) => [{ op: "stop", crossingId: 2 }, { op: "add-lap", pilotId: 7, atMs, how: "hand" }];
  const changes = make([], moveTo(31000));
  assert.throws(() => make(changes, moveTo(31050)), /already been taken away/);
  // Undone, the crossing counts again, so the lap can be moved again.
  assert.deepStrictEqual(decisionsOf(make(undo(changes), moveTo(31050))).handLaps.map((lap) => lap.atMs), [31050]);
});

test("a check marked fine changes nothing about the scoring, and needs the check's key", () => {
  const changes = make([], [{ op: "fine", check: "long-lap:7:c2" }]);
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [], counted: [], handLaps: [] });
  assert.throws(() => make([], [{ op: "fine" }]), /marked fine by its key/);
});
