import { describe, expect, test } from "vitest";
import { adjustmentEffect, penaltyEffect, shownPenalties } from "../lib/penalties";

// How the admin words a penalty: the head judge's list, the race director's list.

describe("penaltyEffect", () => {
  test("laps off and seconds added carry their amount", () => {
    expect(penaltyEffect({ kind: "laps", amount: 1 })).toBe("−1 lap");
    expect(penaltyEffect({ kind: "laps", amount: 2 })).toBe("−2 laps");
    expect(penaltyEffect({ kind: "seconds", amount: 5 })).toBe("+5 s");
  });

  test("a struck lap names the lap and its time once decided", () => {
    expect(penaltyEffect({ kind: "lap", amount: null })).toBe("lap void");
    expect(penaltyEffect({ kind: "lap", lapNumber: 4, lapTimeMs: 25276 })).toBe("lap 4 (25.276)");
    expect(penaltyEffect({ kind: "lap", lapNumber: 4 })).toBe("lap 4");
  });

  test("a disqualification is DQ", () => {
    expect(penaltyEffect({ kind: "dq", amount: null })).toBe("DQ");
  });
});

// How the overlays word a judged race's adjustments.

describe("adjustmentEffect", () => {
  test("laps off, a struck lap, seconds and a disqualification", () => {
    expect(adjustmentEffect({ kind: "laps", amount: 1 })).toBe("−1 LAP");
    expect(adjustmentEffect({ kind: "laps", amount: 2 })).toBe("−2 LAPS");
    expect(adjustmentEffect({ kind: "lap", amount: null })).toBe("−1 LAP");
    expect(adjustmentEffect({ kind: "seconds", amount: 30 })).toBe("+30s");
    expect(adjustmentEffect({ kind: "dq", amount: null })).toBe("DQ");
  });
});

describe("shownPenalties", () => {
  test("a lap penalty that found no lap is left out; pending seconds say so", () => {
    const adjustments = {
      list: [
        { penaltyId: 1, name: "Jump start", kind: "seconds", amount: 5, status: "pending" },
        { penaltyId: 2, name: "Cut a gate", kind: "lap", amount: null, status: "lap-not-found" },
        { penaltyId: 3, name: "Missed flag", kind: "laps", amount: 1, status: "applied" },
      ],
    };
    expect(shownPenalties(adjustments)).toEqual([
      { key: 1, name: "Jump start", effect: "+5s", pending: true },
      { key: 3, name: "Missed flag", effect: "−1 LAP", pending: false },
    ]);
    expect(shownPenalties(null)).toEqual([]);
  });
});
