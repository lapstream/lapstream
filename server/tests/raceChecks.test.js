const test = require("node:test");
const assert = require("node:assert");
const { checksOf } = require("../services/timing/raceChecks");
const { scoreRace } = require("../services/timing/scoreRace");
const { createPadWatch } = require("../services/timing/padWatch");
const { FPVGATE_SHAPE, LAPRF_SHAPE } = require("../services/timing/timerSetup");
const { TONE, at } = require("./madeUpRaceFixture");

// What needs the race director's look (the race timeline's design): a pilot not seen on
// their channel before the start, a lap far from the race's usual lap, a pass left out that looks like
// a lap, a pilot who didn't finish; and a check marked fine.

const RACE = { rules: { laps: 3, timeLimitMs: null, windowMs: 30000, minLapMs: 3000 }, lineup: [{ pilotId: 11, timerSlot: 1 }, { pilotId: 12, timerSlot: 2 }] };
const pass = (atMs, crossingId) => ({ atMs, crossingId });
// Pilot 11 flies 30-second laps, but their second took 55 (a crossing missed over the gate);
// pilot 12's first lap was split at 0:17 by another channel's bleed, and they stopped after it.
const PILOTS = [
  { pilotId: 11, finishedAtMs: at(1, 59), passes: [pass(at(0, 4), 1), pass(at(0, 34), 2), pass(at(1, 29), 3), pass(at(1, 59), 4)] },
  { pilotId: 12, finishedAtMs: null, passes: [pass(at(0, 5), 5), pass(at(0, 17), 6), pass(at(0, 35), 7), pass(at(1, 5), 8)] },
];
const status = (state, changes = []) => ({ state, toneAtMs: TONE, score: { pilots: PILOTS, crossings: [] }, crossings: [], changes });
const kinds = (checks) => checks.map(({ kind, pilotId, lap = null, level }) => [kind, pilotId, lap, level]);

test("a lap under half the usual lap and one over 1.6 times it, laps running crossing to crossing", () => {
  // Laps: 30, 55, 30 and 12, 18, 30; the usual lap is their median, 30.
  assert.deepStrictEqual(kinds(checksOf({ status: status("racing"), race: RACE })), [
    ["short-lap", 12, 1, "bad"],
    ["long-lap", 11, 2, "warn"],
  ]);
});

test("once the race is over, a pilot who didn't fly the race's laps, with their last pass", () => {
  const ended = checksOf({ status: status("ended"), race: RACE }).filter((check) => check.kind === "no-finish");
  assert.deepStrictEqual(ended.map(({ key, pilotId, atMs }) => [key, pilotId, atMs]), [["no-finish:12", 12, at(1, 5)]]);
  const endless = { ...RACE, rules: { ...RACE.rules, laps: null } };
  assert.deepStrictEqual(checksOf({ status: status("ended"), race: endless }).filter((check) => check.kind === "no-finish"), [], "a race with no finish");
  const timed = { ...RACE, rules: { ...RACE.rules, laps: null, timeLimitMs: 120000 } };
  const short = checksOf({ status: status("ended"), race: timed }).filter((check) => check.kind === "no-finish");
  assert.deepStrictEqual(short, [], "a time limit alone: a pilot on a lap when its window closes keeps the laps they flew");
});

test("a race needs four laps before it has a usual lap to go by", () => {
  const few = { ...status("racing"), score: { crossings: [], pilots: [{ ...PILOTS[0], passes: PILOTS[0].passes.slice(0, 3) }, { ...PILOTS[1], passes: PILOTS[1].passes.slice(0, 2) }] } };
  assert.deepStrictEqual(checksOf({ status: few, race: RACE }), []);
});

// The checks on a qualifying race with a 10-second minimum lap, scored by race control's own rules:
// `passesBySlot` is each pilot's passes in seconds from the tone, pilot 11's first, and `counted`
// the crossings the race director made count, numbered from 1 in the order given.
function checksWith(passesBySlot, { counted = [], changes = [] } = {}) {
  const rules = { laps: null, timeLimitMs: 120000, windowMs: 30000, minLapMs: 10000 };
  const seats = passesBySlot.map((_, idx) => ({ pilotId: 11 + idx, timerSlot: idx + 1 }));
  const crossings = passesBySlot.flatMap((passes, idx) => passes.map((sec) => ({ timerSlot: idx + 1, crossedAtMs: at(0, sec) }))).map((crossing, idx) => ({ id: idx + 1, ...crossing }));
  const score = scoreRace({ crossings, seats, rules, toneAtMs: TONE, decisions: { counted } });
  return checksOf({ status: { state: "racing", toneAtMs: TONE, score, crossings, changes }, race: { rules, lineup: seats } });
}
const STEADY = [3, 15, 27, 39, 51];
const FAST = [2, 11.5, 21, 30.5, 40];
const leftOut = (checks) => checks.map(({ kind, pilotId, atMs, gapMs, from }) => [kind, pilotId, (atMs - TONE) / 1000, gapMs, from]);

test("a fast pilot's laps under the minimum lap are flagged, and the long laps they leave aren't as well", () => {
  const checks = checksWith([FAST, STEADY]);
  assert.deepStrictEqual(leftOut(checks), [["left-out-lap", 11, 11.5, 9500, "last"], ["left-out-lap", 11, 30.5, 9500, "last"]]);
  assert.deepStrictEqual([checks[0].level, checks[0].minLapMs], ["bad", 10000]);
});

test("a whole field under the minimum lap is flagged, though every counted lap is then twice as long", () => {
  assert.deepStrictEqual(leftOut(checksWith([FAST, FAST.map((sec) => sec + 1)])).map(([kind, pilotId, sec]) => [kind, pilotId, sec]), [
    ["left-out-lap", 11, 11.5],
    ["left-out-lap", 12, 12.5],
    ["left-out-lap", 11, 30.5],
    ["left-out-lap", 12, 31.5],
  ]);
});

test("a drone lingering by the timer is what the minimum lap is for, and isn't flagged", () => {
  assert.deepStrictEqual(checksWith([STEADY.flatMap((sec) => [sec, sec + 0.3, sec + 2.7]), STEADY]), []);
});

test("a pass just ahead of one the race director set isn't flagged", () => {
  assert.deepStrictEqual(checksWith([[3, 15, 26.2, 27, 39, 51], STEADY], { counted: [4] }), []);
});

test("counting the flagged passes one by one ends with every lap counted", () => {
  // A pass set by hand holds the minimum lap on both sides, so each one counted leaves out the
  // passes beside it, which have to be flagged in their turn.
  const counted = [];
  for (let checks = checksWith([FAST, STEADY]); checks.length; checks = checksWith([FAST, STEADY], { counted })) {
    assert.ok(counted.length < FAST.length, "it comes to an end");
    counted.push(FAST.indexOf((checks[0].atMs - TONE) / 1000) + 1);
    if (counted.length === 1) assert.deepStrictEqual(leftOut(checksWith([FAST, STEADY], { counted }))[0], ["left-out-lap", 11, 2, 9500, "next"]);
  }
  assert.deepStrictEqual(counted.sort(), [1, 2, 3, 4, 5]);
});

test("before the start, a pilot not seen on their channel; nothing when it can't be told", () => {
  const staged = { state: "staged", toneAtMs: null, score: null, changes: [], seats: RACE.lineup };
  const seen = new Map([[1, true], [2, false]]);
  assert.deepStrictEqual(kinds(checksOf({ status: staged, race: RACE, seen })), [["not-seen", 12, null, "warn"]]);
  assert.deepStrictEqual(checksOf({ status: staged, race: RACE, seen: new Map([[1, null], [2, null]]) }), []);
});

test("a check marked fine stays listed, with who marked it; undone, it is waiting again", () => {
  const fine = { kind: "change", attempt: 1, by: "Robin", ops: [{ op: "fine", check: "long-lap:11:c3" }], atMs: at(2, 0) };
  const marked = checksOf({ status: status("racing", [fine]), race: RACE }).find((check) => check.kind === "long-lap");
  assert.deepStrictEqual(marked.fine, { by: "Robin", atMs: at(2, 0) });
  const undone = checksOf({ status: status("racing", [fine, { kind: "change", attempt: 1, by: "Robin", undo: true }]), race: RACE });
  assert.strictEqual(undone.find((check) => check.kind === "long-lap").fine, undefined);
});

test("a pilot is seen once their timer slot stands clear of its background over the last second", () => {
  const pads = createPadWatch(LAPRF_SHAPE);
  const lineup = [850, 960, null].map((background, idx) => ({ timerSlot: idx + 1, background }));
  assert.deepStrictEqual([...pads.seen(lineup)], [[1, null], [2, null], [3, null]], "no signal yet");
  for (let idx = 0; idx < 20; idx += 1) pads.signal([idx === 10 ? 2500 : 1300, 1100, 2000]);
  assert.deepStrictEqual([...pads.seen(lineup)], [[1, true], [2, false], [3, null]], "timer slot 3's background isn't known");
  pads.signal([850, 1100, 2000]);
  assert.strictEqual(pads.seen(lineup.slice(0, 1)).get(1), true, "one low reading doesn't flicker it");
  pads.clear();
  assert.strictEqual(pads.seen(lineup.slice(0, 1)).get(1), null);
});

test("how far clear is the timer's own scale: a drone on an FPVGate's pads is seen, and its noise isn't", () => {
  const lineup = [1, 2].map((timerSlot) => ({ timerSlot, background: 33 }));
  // The weakest drone at 5 metres on the test timer, and the furthest a timer slot rose with none.
  const levels = [42, 35];
  const seenOn = (shape) => {
    const pads = createPadWatch(shape);
    for (let idx = 0; idx < 20; idx += 1) pads.signal(levels);
    return [...pads.seen(lineup).values()];
  };
  assert.deepStrictEqual(seenOn(FPVGATE_SHAPE), [true, false]);
  assert.deepStrictEqual(seenOn(LAPRF_SHAPE), [false, false], "a LapRF would take both for noise");
});

test("a pilot whose timer slot has stopped answering, until the race is over, and not also as not seen", () => {
  const seats = [{ pilotId: 11, timerSlot: 1 }, { pilotId: 12, timerSlot: 2 }];
  const race = { ...RACE, setup: null };
  const found = (state, seen = null) =>
    checksOf({ status: { state, seats, crossings: [], changes: [] }, race, seen, quietTimerSlots: [2, 5] }).map(({ key, level, timerSlot }) => [key, level, timerSlot]);
  const quiet = ["not-answering:12", "bad", 2];
  assert.deepStrictEqual(found("staged", new Map([[1, false], [2, false]])), [quiet, ["not-seen:11", "warn", 1]]);
  assert.deepStrictEqual(found("racing"), [quiet]);
  assert.deepStrictEqual(found("ended"), []);
});
