import { describe, expect, it } from "vitest";
import { moveText, pilotText, rulesChangeText, sameText } from "../lib/scoringAgain";
import { changeText } from "../lib/raceLanes";

const RULES = { laps: null, timeLimitMs: 120_000, windowMs: 30_000, minLapMs: 10_000 };
const figures = (laps, position, totalTimeMs = 60_000, bestLapMs = 19_000) => ({ laps, position, totalTimeMs, bestLapMs });

describe("scoring a flown race again, in words", () => {
  it("names only the settings that differ", () => {
    expect(rulesChangeText(RULES, { ...RULES, minLapMs: 7_500 })).toBe("Minimum lap 10 s → 7.5 s");
    expect(rulesChangeText(RULES, { ...RULES, laps: 3, timeLimitMs: null })).toBe("Race distance no limit → 3 laps · Time limit 2:00 → none");
    expect(rulesChangeText({ ...RULES, timeLimitMs: null }, { ...RULES, timeLimitMs: null, windowMs: 0, minLapMs: 5_000 })).toBe("Minimum lap 10 s → 5 s");
  });

  it("says what changes for a pilot: laps and place, or their time when neither does", () => {
    expect(pilotText({ before: figures(3, 3), after: figures(6, 1, 57_000, 9_500) })).toBe("3 → 6 laps, 3rd → 1st");
    expect(pilotText({ before: figures(3, 1), after: figures(3, 2) })).toBe("1st → 2nd");
    expect(pilotText({ before: figures(3, 1), after: figures(3, 1, 57_000) })).toBe("time 1:00.00 → 57.00");
    expect(pilotText({ before: figures(3, 1), after: figures(3, 1, 60_000, 9_500) })).toBe("best lap 19.00 → 9.50");
    expect(pilotText({ before: figures(0, null, null, null), after: figures(1, 4) })).toBe("0 → 1 lap, no place → 4th");
    expect(moveText({ from: 3, to: 1 })).toBe("3rd → 1st");
  });

  it("counts the races that wouldn't change, and says nothing with none", () => {
    expect([sameText(0), sameText(1), sameText(4)]).toEqual([null, expect.stringMatching(/^1 other race was/), expect.stringMatching(/^4 other races were/)]);
  });

  it("is a line in the race's changes", () => {
    const page = { toneAtMs: 0, crossings: [], changes: [], race: { seats: [] } };
    expect(changeText({ ops: [{ op: "rules", rules: { ...RULES, laps: 3 } }] }, page)).toBe("Scored again with new settings: 3 laps · 2:00, then 30 s to finish the lap you're on · minimum lap 10 s");
  });
});
