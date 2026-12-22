import { describe, expect, it } from "vitest";
import { changeText, focusOf, lanesOf, laneStatus, resultTime, rulesText, undoText } from "../lib/raceLanes";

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
        { pilotId: 7, timerSlot: 1, callsign: "KPV", frequencyMhz: 5658, stints: [{ timerSlot: 1, fromMs: null, untilMs: null, background: 840 }] },
        { pilotId: 8, timerSlot: 3, callsign: "Ghost", frequencyMhz: 5843, stints: [{ timerSlot: 3, fromMs: null, untilMs: null, background: 925 }] },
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
    expect(laneStatus(kpv, { ...racing, state: "staged" }).text).toBe("Waiting for the start");
  });

  it("call a pilot short of a race's laps a DNF, but not one still on a lap when a time limit's window closes", () => {
    const ended = { ...page(), state: "ended" };
    const [kpv] = lanesOf(ended);
    expect(resultTime(kpv, ended)).toEqual({ text: "DNF", short: true, hand: false });
    const timed = { ...ended, race: { ...ended.race, rules: { ...RULES, laps: null, timeLimitMs: 120_000 } } };
    expect(laneStatus(kpv, timed)).toEqual({ text: "2 laps", tone: "muted" });
    expect(resultTime(kpv, timed)).toEqual({ text: "0:46.00", short: false, hand: false });
  });

  it("follow a pilot moved to a spare: their crossings on each timer slot while they were on it, and each timer slot's threshold", () => {
    const moved = page();
    // Ghost moved from timer slot 3 to 6 at 0:30: crossing 5, on 6 after, is theirs; 7, on 3 after,
    // isn't.
    moved.race.seats[1] = {
      ...moved.race.seats[1],
      timerSlot: 6,
      stints: [
        { timerSlot: 3, fromMs: null, untilMs: TONE + 30_000, background: 925 },
        { timerSlot: 6, fromMs: TONE + 30_000, untilMs: null, background: 966 },
      ],
    };
    moved.crossings = moved.crossings.map((crossing) => (crossing.id === 5 ? { ...crossing, timerSlot: 6 } : crossing));
    moved.crossings.push({ id: 7, timerSlot: 3, crossedAtMs: TONE + 40_000, peak: 1900 });
    moved.score.crossings.push({ id: 7, status: "no-pilot" });
    moved.thresholds = { ...moved.thresholds, 3: [{ atMs: TONE - 20_000, value: 800 }], 6: [{ atMs: TONE + 30_000, value: 800 }] };
    const [, ghost] = lanesOf(moved);
    expect(ghost.timerSlot).toBe(6);
    expect(ghost.detections.map((d) => d.key)).toEqual(["crossing:5"]);
    expect(ghost.stints.map((stint) => [stint.timerSlot, stint.thresholds.length])).toEqual([
      [3, 1],
      [6, 1],
    ]);
    expect(changeText({ ops: [{ op: "move", pilotId: 8, from: 3, to: 6, atMs: TONE + 30_000 }] }, moved)).toBe("Moved Ghost from timer slot 3 to timer slot 6 at 0:30.00");
    const kept = { ops: [{ op: "move", pilotId: 8, from: 3, to: 6, atMs: TONE - 300_000 }] };
    const text = "Ghost stays on timer slot 6, where they were moved before the re-run";
    expect([changeText(kept, moved), changeText(kept, { ...moved, toneAtMs: null, score: null, crossings: [] })]).toEqual([text, text]);
    const swap = { ops: [{ op: "move", pilotId: 8, from: 3, to: 6, atMs: TONE + 30_000 }] };
    expect(undoText(swap, moved, false)).toBe("End the move of Ghost to timer slot 6");
    const undo = { undo: true };
    expect(changeText(undo, { ...moved, changes: [swap, undo] })).toBe("Ended the move of Ghost to timer slot 6");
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
