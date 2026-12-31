import { describe, expect, it } from "vitest";
import { changeText, focusOf, lanesOf, laneStatus, pilotsInOrder, resultTime, rulesText, splitNote, undoText } from "../lib/raceLanes";

const TONE = 1_000_000;
const RULES = { laps: 3, timeLimitMs: null, windowMs: 30_000, minLapMs: 5000 };

// A race as the Race control page gets it: two pilots, KPV with a double crossing left out and a
// lap timed by hand, Ghost with a bleed stopped by the race director.
function page(fields = {}) {
  return {
    state: "racing",
    toneAtMs: TONE,
    race: {
      rules: RULES,
      seats: [
        { pilotId: 7, timerSlot: 1, callsign: "KPV", frequencyMhz: 5658 },
        { pilotId: 8, timerSlot: 3, callsign: "Ghost", frequencyMhz: 5843 },
      ],
      spares: [5, 6],
    },
    crossings: [
      { id: 1, timerSlot: 1, crossedAtMs: TONE + 3900, peak: 2300 },
      { id: 2, timerSlot: 3, crossedAtMs: TONE + 4600, peak: 2400 },
      { id: 3, timerSlot: 1, crossedAtMs: TONE + 25_300, peak: 2350 },
      { id: 4, timerSlot: 1, crossedAtMs: TONE + 26_400, peak: 1800 },
      { id: 5, timerSlot: 3, crossedAtMs: TONE + 46_200, peak: 1700 },
      { id: 6, timerSlot: 3, crossedAtMs: null, peak: 2000 },
    ],
    score: {
      pilots: [
        { pilotId: 7, finishedAtMs: null, passes: [{ atMs: TONE + 3900, crossingId: 1, how: "timer" }, { atMs: TONE + 25_300, crossingId: 3, how: "timer" }, { atMs: TONE + 46_000, handLapId: "h1", how: "peak" }] },
        { pilotId: 8, finishedAtMs: null, passes: [{ atMs: TONE + 4600, crossingId: 2, how: "timer" }] },
      ],
      crossings: [
        { id: 1, status: "counted" },
        { id: 2, status: "counted" },
        { id: 3, status: "counted" },
        { id: 4, status: "too-soon" },
        { id: 5, status: "stopped" },
        { id: 6, status: "unplaced" },
      ],
    },
    results: [
      { pilotId: 7, position: 1, scoredLaps: 2, totalSeconds: 46, bestSeconds: 20.7, didNotStart: false },
      { pilotId: 8, position: 2, scoredLaps: 0, totalSeconds: null, bestSeconds: null, didNotStart: false },
    ],
    thresholds: { 1: [{ atMs: TONE - 20_000, value: 800 }] },
    changes: [],
    customThresholds: [],
    ...fields,
  };
}

describe("the lanes", () => {
  it("flag each pass that counts, and show each detection that doesn't, saying why", () => {
    const [kpv, ghost] = lanesOf(page());
    expect(kpv.flags.map((flag) => [flag.label, flag.hand, flag.peak])).toEqual([
      ["HS", false, 2300],
      ["L1", false, 2350],
      ["L2", true, null],
    ]);
    expect(kpv.flags[2].key).toBe("hand:h1");
    expect(kpv.detections.map((d) => [d.key, d.reason])).toEqual([["crossing:4", "it came within the minimum lap of a lap that counts"]]);
    expect(ghost.detections.map((d) => [d.key, d.reason])).toEqual([["crossing:5", "you stopped it counting"]]);
    expect(kpv.thresholds).toEqual([{ atMs: TONE - 20_000, value: 800 }]);
    expect(ghost.thresholds).toEqual([]);
  });

  it("before the tone, every crossing is one before the start", () => {
    const [kpv] = lanesOf(page({ state: "staged", toneAtMs: null, score: null, results: [] }));
    expect(kpv.flags).toEqual([]);
    expect(kpv.detections.map((d) => d.status)).toEqual(["before-start", "before-start", "before-start"]);
  });

  it("say where each pilot is", () => {
    const racing = page();
    const [kpv, ghost] = lanesOf(racing);
    expect(laneStatus(kpv, racing)).toEqual({ text: "On lap 3 of 3", tone: "muted" });
    expect(laneStatus(ghost, racing).text).toBe("On lap 1 of 3");
    const ended = { ...racing, state: "ended" };
    expect(laneStatus(kpv, ended)).toEqual({ text: "2 laps · didn't finish", tone: "warn" });
    expect(laneStatus({ ...kpv, finishedAtMs: TONE + 70_000 }, ended)).toEqual({ text: "Finished · 0:46.00", tone: "ok" });
    expect(laneStatus({ ...kpv, flags: [] }, ended).text).toBe("Didn't start");
    expect(laneStatus(kpv, { ...racing, state: "staged" }).text).toBe("Not started");
  });

  it("call a pilot short of a race's laps a DNF, but not one still on a lap when a time limit's window closes", () => {
    const ended = { ...page(), state: "ended" };
    const [kpv] = lanesOf(ended);
    expect(resultTime(kpv, ended)).toEqual({ text: "DNF", short: true, hand: false });
    const timed = { ...ended, race: { ...ended.race, rules: { ...RULES, laps: null, timeLimitMs: 120_000 } } };
    expect(laneStatus(kpv, timed)).toEqual({ text: "2 laps", tone: "muted" });
    expect(resultTime(kpv, timed)).toEqual({ text: "0:46.00", short: false, hand: false });
  });
});

describe("the pilots in order", () => {
  const results = [
    { pilotId: 7, position: 1, scoredLaps: 2, totalSeconds: 46 },
    { pilotId: 8, position: 2, scoredLaps: 1, totalSeconds: 21.4 },
  ];
  const orderOf = (race) => pilotsInOrder(race, lanesOf(race)).map((lane) => [lane.seat.callsign, lane.result?.position]);

  it("are by position on track until the race has a result, then by the result", () => {
    const race = { ...page(), state: "ended", results };
    expect(orderOf(race)).toEqual([["KPV", 1], ["Ghost", 2]]);
    const ranked = [{ ...results[1], position: 1 }, { ...results[0], position: 2, totalSeconds: null, disqualified: true }];
    expect(orderOf({ ...race, ranked })).toEqual([["Ghost", 1], ["KPV", 2]]);
    const disqualified = pilotsInOrder({ ...race, ranked }, lanesOf(race))[1];
    expect(resultTime(disqualified, race).text).toBe("DQ");
  });
});

describe("the race's words", () => {
  it("give the rules in a line", () => {
    expect(rulesText(RULES)).toBe("3 laps · minimum lap 5 s");
    expect(rulesText({ laps: null, timeLimitMs: 120_000, windowMs: 30_000, minLapMs: 3000 })).toBe("2:00, then 30 s to finish the lap you're on · minimum lap 3 s");
    expect(rulesText({ laps: null, timeLimitMs: 120_000, windowMs: 0, minLapMs: 3000 })).toBe("cut off at 2:00 · minimum lap 3 s");
  });

  it("describe each change with the pilot and the race time", () => {
    const race = page();
    expect(changeText({ ops: [{ op: "stop", crossingId: 5 }] }, race)).toBe("Stopped Ghost's crossing at 0:46.20 counting");
    expect(changeText({ ops: [{ op: "stop", crossingId: 3 }, { op: "add-lap", pilotId: 7, atMs: TONE + 25_000, how: "hand", handLapId: "h2" }] }, race)).toBe(
      "Moved KPV's lap from 0:25.30 to 0:25.00, timed by hand"
    );
    const splits = [{ split: 1, seats: [{ pilotId: 8, timerSlot: 1 }], crossings: [{ id: 3, timerSlot: 1, crossedAtMs: TONE + 12_000 }] }];
    expect(changeText({ ops: [{ op: "stop", split: 1, crossingId: 3 }, { op: "add-lap", split: 1, pilotId: 8, atMs: TONE + 13_000, how: "hand", handLapId: "h2" }] }, { ...race, splits })).toBe(
      "Moved Ghost's S1 crossing from 0:12.00 to 0:13.00, timed by hand"
    );
    expect(changeText({ ops: [{ op: "stop", split: 1, crossingId: 3 }] }, { ...race, splits })).toBe("Stopped Ghost's S1 crossing at 0:12.00 counting");
    expect(changeText({ ops: [{ op: "stop", crossingId: 3 }, { op: "count", crossingId: 4 }] }, race)).toBe("Moved KPV's lap from 0:25.30 to 0:26.40, a detection");
    const made = { ...race, changes: [{ ops: [{ op: "add-lap", pilotId: 7, atMs: TONE + 46_000, how: "peak", handLapId: "h1" }] }] };
    expect(changeText({ ops: [{ op: "remove-lap", handLapId: "h1" }] }, made)).toBe("Removed KPV's lap timed by hand at 0:46.00");
    const stop = { ops: [{ op: "stop", crossingId: 5 }] };
    expect(undoText(stop, race, false)).toBe("Undo: stopped Ghost's crossing at 0:46.20 counting");
    const undo = { undo: true };
    expect(changeText(undo, { ...race, changes: [stop, undo] })).toBe("Undid: stopped Ghost's crossing at 0:46.20 counting");
  });
});

describe("a race with no finish", () => {
  it("has no one fail to finish: each pilot's laps, and time to their last", () => {
    const race = page({ state: "ended" });
    race.race.rules = { laps: null, timeLimitMs: null, windowMs: 30_000, minLapMs: 5000 };
    expect(laneStatus(lanesOf(race)[0], race)).toEqual({ text: "2 laps", tone: "muted" });
  });
});

it("the timeline is shown a selected lap with a little either side, or the seconds about a detection", () => {
  const lanes = lanesOf(page());
  expect(focusOf(lanes, { timerSlot: 1, key: "crossing:3" }, TONE)).toEqual([TONE + 3900 - 6420, TONE + 25_300 + 6420]);
  expect(focusOf(lanes, { timerSlot: 1, key: "crossing:1" }, TONE)).toEqual([TONE - 3000, TONE + 3900 + 3000]);
  expect(focusOf(lanes, { timerSlot: 1, key: "crossing:4" }, TONE)).toEqual([TONE + 18_400, TONE + 34_400]);
  expect(focusOf(lanes, { timerSlot: 1, key: "gone" }, TONE)).toBeNull();
});

describe("a pilot's splits with no time", () => {
  const lane = { seat: { pilotId: 7 }, flags: [{}, {}, {}, {}] };
  const note = (...gaps) => splitNote(lane, { splitGaps: gaps.map(([split, laps, pilotId = 7]) => ({ pilotId, split, laps })) });
  it("names the split and the laps, or that there are no times there at all", () => {
    expect(note()).toBeNull();
    expect(note([1, [2], 8])).toBeNull();
    expect(note([2, [3]]).text).toBe("no S2 on lap 3");
    expect(note([1, [1, 3]], [2, null])).toEqual({
      text: "no S1 on laps 1 and 3, no times at S2",
      title: "Split 1 didn't time them on laps 1 and 3. Split 2 has too few timer slots in use to time them.",
    });
    expect(note([1, [1, 2, 3]]).text).toBe("no S1 on any lap");
  });
});
