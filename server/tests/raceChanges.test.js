const test = require("node:test");
const assert = require("node:assert");
const { changeLine, changeable, decisionsOf, undoLine } = require("../services/timing/raceChanges");

// The race director's changes as lines, and the decisions in force worked out from them: undo
// takes back a whole change, a hand lap's id is never used twice, and a change that can't be made
// is refused saying why.

const crossings = (...ids) => ids.map((id) => ({ id }));
// Pilot 8 has no timer slot on the split timer.
const RACE = changeable({ crossings: crossings(1, 2, 3), seats: [{ pilotId: 7 }, { pilotId: 8 }], splits: [{ split: 1, crossings: crossings(1, 2), seats: [{ pilotId: 7 }] }], fromMs: 1000, untilMs: 60000 });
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

test("a change to a split's crossings is about that split alone, whose crossings have ids of their own", () => {
  let changes = make([], [{ op: "stop", split: 1, crossingId: 2 }, { op: "add-lap", split: 1, pilotId: 7, atMs: 31000, how: "hand" }]);
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [], counted: [], handLaps: [] });
  assert.deepStrictEqual(decisionsOf(changes, 1), { stopped: [2], counted: [], handLaps: [{ id: "h1", pilotId: 7, atMs: 31000, how: "hand" }] });
  assert.throws(() => make(changes, [{ op: "remove-lap", handLapId: "h1" }]), /no lap timed by hand called h1/, "it isn't a lap");
  changes = make(changes, [{ op: "stop", crossingId: 2 }]);
  changes = undo(undo(changes));
  assert.deepStrictEqual(decisionsOf(changes, 1), { stopped: [], counted: [], handLaps: [] }, "one undo for every timer's");
  const refused = (op, message) => assert.throws(() => make([], [{ split: 1, ...op }]), message);
  refused({ op: "stop", crossingId: 3 }, /no crossing 3/);
  refused({ op: "add-lap", pilotId: 8, atMs: 5000, how: "hand" }, /Pilot 8 has no timer slot on Split 1/);
  refused({ op: "stop", split: 2, crossingId: 1 }, /no Split 2/);
});

test("a check marked fine changes nothing about the scoring, and needs the check's key", () => {
  const changes = make([], [{ op: "fine", check: "long-lap:7:c2" }]);
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [], counted: [], handLaps: [] });
  assert.throws(() => make([], [{ op: "fine" }]), /marked fine by its key/);
});
