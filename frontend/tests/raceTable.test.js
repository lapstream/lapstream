import { describe, expect, it } from "vitest";
import { cellOf, columnCount, cursorOf, detectionColumn, parseTyped, stepCell, typedTime } from "../lib/raceTable";

const TONE = 1_000_000;
const s = (seconds) => TONE + seconds * 1000;
const flag = (key, seconds, label, hand = false) => ({ key, atMs: s(seconds), label, hand });

// KPV's lane: the holeshot at 4 s, then laps at 34 s and 63 s (the last timed by hand), and a
// double left out at 35 s. The results name lap `bestLap` the best.
function lane({ bestLap = 2 } = {}) {
  const flags = [flag("crossing:1", 4, "HS"), flag("crossing:2", 34, "L1"), flag("hand:h1", 63, "L2", true)];
  return {
    timerSlot: 1,
    flags,
    detections: [
      { key: "crossing:3", atMs: s(35), status: "too-soon" },
      { key: "crossing:0", atMs: s(-2), status: "before-start" },
    ],
    result: { bestLap },
  };
}
const OTHER = { timerSlot: 2, flags: [flag("crossing:4", 5, "HS")], detections: [], result: { bestLap: null } };
const typing = (cells, extra = {}) => ({ insert: false, cells, toneAtMs: TONE, untilMs: s(80), ...extra });

describe("the columns", () => {
  it("a race to 3 laps shows all four crossings; a race without one, an empty column past the longest row", () => {
    expect(columnCount([lane(), OTHER], { laps: 3 })).toBe(4);
    expect(columnCount([lane(), OTHER], { laps: null })).toBe(4);
    expect(columnCount([OTHER], { laps: null })).toBe(2);
  });

  it("a detection left out sits in the lap it came during; one from before the tone sits nowhere", () => {
    const [double, early] = lane().detections;
    expect(detectionColumn(lane(), double, 4)).toBe(2);
    expect(detectionColumn(lane(), early, 4)).toBeNull();
  });
});

describe("a cell", () => {
  it("shows each lap from the crossing before, the holeshot apart from the tone, starred where either end is timed by hand", () => {
    expect([0, 1, 2].map((col) => cellOf(lane(), col, "lap", TONE))).toEqual([
      { text: "4.00", hand: false, best: false },
      { text: "30.00", hand: false, best: false },
      { text: "29.00", hand: true, best: true },
    ]);
    expect(cellOf(lane(), 3, "lap", TONE)).toBeNull();
  });

  it("marks the lap the results name the best, as the overlays will show it", () => {
    expect([1, 2].map((col) => cellOf(lane({ bestLap: 1 }), col, "lap", TONE).best)).toEqual([true, false]);
  });

  it("with race times shows when each crossing came", () => {
    expect(cellOf(lane(), 2, "race", TONE)).toEqual({ text: "1:03.00", hand: true, best: true });
  });
});

describe("a time typed in", () => {
  it("is read as seconds, or minutes and seconds", () => {
    expect([parseTyped("21.6"), parseTyped(" 1:12.60 "), parseTyped("21,6"), parseTyped(".5"), parseTyped("abc"), parseTyped("")]).toEqual([21600, 72600, 21600, 500, null, null]);
  });

  it("as a lap time moves the crossing to the one before plus it, so the next lap takes up the difference", () => {
    expect(typedTime(lane(), 1, 31_000, typing("lap"))).toEqual({ atMs: s(35), flag: lane().flags[1] });
    expect(typedTime(lane(), 0, 3_000, typing("lap"))).toEqual({ atMs: s(3), flag: lane().flags[0] });
  });

  it("as a race time is from the tone, to the hundredth", () => {
    expect(typedTime(lane(), 2, 61_234, typing("race")).atMs).toBe(s(61.23));
  });

  it("inserted before a lap makes a new crossing between it and the one before", () => {
    expect(typedTime(lane(), 2, 20_000, typing("lap", { insert: true }))).toEqual({ atMs: s(54), flag: null });
  });

  it("in the empty cell after the last lap makes the next crossing; a cell further on waits for that one", () => {
    expect(typedTime(lane(), 3, 15_000, typing("lap"))).toEqual({ atMs: s(78), flag: null });
    expect(typedTime(lane(), 3, 30_000, typing("lap")).problem).toBe("That puts it at 1:33.00. It has to come after L2 at 1:03.00 and before the end of the race so far.");
    expect(typedTime(lane(), 4, 15_000, typing("lap"))).toEqual({ problem: "Fill in L3 first." });
  });

  it("is refused out of order, saying where it has to go", () => {
    expect(typedTime(lane(), 1, 70_000, typing("lap"))).toEqual({ problem: "That puts it at 1:14.00. It has to come after HS at 0:04.00 and before L2 at 1:03.00." });
  });
});

describe("the cursor", () => {
  const lanes = [lane(), OTHER];

  it("sits on the selected crossing, on the lap a selected detection came during, or on the empty cell chosen", () => {
    expect(cursorOf(lanes, { timerSlot: 1, key: "hand:h1" }, null, 4)).toEqual({ timerSlot: 1, col: 2 });
    expect(cursorOf(lanes, { timerSlot: 1, key: "crossing:3" }, null, 4)).toEqual({ timerSlot: 1, col: 2 });
    expect(cursorOf(lanes, null, { timerSlot: 2, col: 3 }, 4)).toEqual({ timerSlot: 2, col: 3 });
    expect(cursorOf(lanes, { timerSlot: 1, key: "gone" }, null, 4)).toBeNull();
  });

  it("moves a cell at a time, kept inside the table", () => {
    expect(stepCell(lanes, null, [1, 0], 4)).toEqual({ timerSlot: 1, col: 0 });
    expect(stepCell(lanes, { timerSlot: 1, col: 3 }, [1, 1], 4)).toEqual({ timerSlot: 2, col: 3 });
    expect(stepCell(lanes, { timerSlot: 1, col: 0 }, [-1, -1], 4)).toEqual({ timerSlot: 1, col: 0 });
  });
});
