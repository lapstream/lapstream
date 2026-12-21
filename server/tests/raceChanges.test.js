const test = require("node:test");
const assert = require("node:assert");
const { changeLine, decisionsOf, undoLine } = require("../services/timing/raceChanges");
const { seatsInForce, pilotOn } = require("../services/timing/seating");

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
    moves: [],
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
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [3], counted: [], handLaps: [{ id: "h1", pilotId: 8, atMs: 42000, how: "hand" }], moves: [] });
  changes = undo(changes);
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [], counted: [], handLaps: [], moves: [] });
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

test("a pilot moved onto a spare while racing has the timer slot they left and the moment filled in, and undone, the move ends there", () => {
  const racing = { ...RACE, racing: true, nowMs: 30000, timerSlotOf: (pilotId) => (pilotId === 7 ? 1 : 2), spares: [5, 6] };
  const moved = (ops, race = racing) => changeLine({ ops, by: "Robin", attempt: 1, changes: [], race });
  const changes = [moved([{ op: "move", pilotId: 7, to: 5 }])];
  assert.deepStrictEqual(changes[0].ops, [{ op: "move", pilotId: 7, from: 1, to: 5, atMs: 30000 }]);
  assert.deepStrictEqual(decisionsOf(changes).moves, [{ pilotId: 7, from: 1, to: 5, atMs: 30000, untilMs: null }]);
  const undone = [...changes, { ...undoLine({ by: "Robin", attempt: 1, changes }), atMs: 45000 }];
  assert.deepStrictEqual(decisionsOf(undone).moves, [{ pilotId: 7, from: 1, to: 5, atMs: 30000, untilMs: 45000 }]);
  // The timer was tuned to the move until the undo, so who had a crossing follows it till then.
  const seats = seatsInForce([{ pilotId: 7, timerSlot: 1 }], decisionsOf(undone).moves);
  assert.deepStrictEqual(
    [20000, 40000, 50000].map((atMs) => [pilotOn(seats, 1, atMs), pilotOn(seats, 5, atMs)]),
    [
      [7, null],
      [null, 7],
      [7, null],
    ]
  );

  assert.throws(() => moved([{ op: "move", pilotId: 7, to: 5 }], { ...racing, racing: false }), /only while the race is racing/);
  assert.throws(() => moved([{ op: "move", pilotId: 7, to: 4 }]), /Timer slot 4 isn't a spare: the spares are 5, 6/);
  assert.throws(() => moved([{ op: "move", pilotId: 7, to: 5 }], { ...racing, spares: [] }), /There's no spare timer slot/);
  assert.throws(() => moved([{ op: "move", pilotId: 9, to: 5 }]), /Pilot 9 isn't in this race/);
});

test("a check marked fine changes nothing about the scoring, and needs the check's key", () => {
  const changes = make([], [{ op: "fine", check: "long-lap:7:c2" }]);
  assert.deepStrictEqual(decisionsOf(changes), { stopped: [], counted: [], handLaps: [], moves: [] });
  assert.throws(() => make([], [{ op: "fine" }]), /marked fine by its key/);
});
