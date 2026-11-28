import { describe, expect, test } from "vitest";
import { formatClock, formatMs, formatStamp } from "../lib/timeUtils";
import { DEFAULT_PILOT_NAME_MODE, PILOT_NAME_MODES, pilotDisplayName, resolvePilotNameMode, shortCode } from "../lib/pilotName";
import { displayPosition } from "../lib/raceUtils";

// The overlays' formatting helpers: presentation only, so every overlay shows a figure the
// same way.

describe("formatMs", () => {
  test("seconds to the millisecond under a minute, m:ss.mmm from a minute", () => {
    expect(formatMs(34123)).toBe("34.123");
    expect(formatMs(59999)).toBe("59.999");
    expect(formatMs(60000)).toBe("1:00.000");
    expect(formatMs(98402)).toBe("1:38.402");
    expect(formatMs(605000)).toBe("10:05.000");
  });

  test("nothing to show for a missing time, and zero is a time", () => {
    expect(formatMs(null)).toBeNull();
    expect(formatMs(undefined)).toBeNull();
    expect(formatMs(0)).toBe("0.000");
  });
});

describe("formatStamp", () => {
  test("today is the time alone, any other day leads with the date", () => {
    const now = new Date();
    const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(formatStamp(now.toISOString())).toBe(time);
    const earlier = new Date(now.getTime() - 3 * 86400000);
    expect(formatStamp(earlier.toISOString())).toMatch(/\d.* \d{2}:\d{2}$/);
    expect(formatStamp(earlier.toISOString())).not.toBe(formatStamp(now.toISOString()));
  });

  test("nothing to show for a missing or unreadable stamp", () => {
    expect(formatStamp(null)).toBeNull();
    expect(formatStamp("not a date")).toBeNull();
  });
});

describe("pilotDisplayName", () => {
  const pilot = { name: "Karl Payne", nickname: "KPV", code: "KPV" };

  test("each mode shows its own name", () => {
    expect(pilotDisplayName(pilot, "full")).toBe("Karl Payne");
    expect(pilotDisplayName(pilot, "nickname")).toBe("KPV");
    expect(pilotDisplayName({ ...pilot, code: "KAR" }, "code")).toBe("KAR");
  });

  test("a missing nickname or code falls back to the full name, never to the other", () => {
    expect(pilotDisplayName({ name: "Karl Payne", code: "KAR" }, "nickname")).toBe("Karl Payne");
    expect(pilotDisplayName({ name: "Karl Payne", nickname: "KPV" }, "code")).toBe("Karl Payne");
  });

  test("no pilot, or no names at all, is an empty label", () => {
    expect(pilotDisplayName(null, "full")).toBe("");
    expect(pilotDisplayName({}, "nickname")).toBe("");
  });

  test("three letters for a marker: the code, else the name raced under, the full name last", () => {
    expect(shortCode({ code: "kpv", nickname: "Hawk", name: "Full Name" })).toBe("KPV");
    expect(shortCode({ nickname: "Hawk", name: "Demo pilot 1" })).toBe("HAW");
    expect(shortCode({ name: "Spark" })).toBe("SPA");
    expect(shortCode(null)).toBe("");
  });

  test("a URL parameter resolves to a known mode, else the caller's default", () => {
    PILOT_NAME_MODES.forEach((mode) => expect(resolvePilotNameMode(mode)).toBe(mode));
    expect(resolvePilotNameMode("off")).toBe(DEFAULT_PILOT_NAME_MODE);
    expect(resolvePilotNameMode(undefined, "code")).toBe("code");
  });
});

describe("displayPosition", () => {
  test("a position once the pilot has progress, else the placeholder", () => {
    expect(displayPosition(3, true)).toBe(3);
    expect(displayPosition(3, false)).toBe("-");
    expect(displayPosition(null, true)).toBe("-");
    expect(displayPosition(undefined, false, "")).toBe("");
  });
});

describe("formatClock", () => {
  test("a timestamp or an ISO string as the same local clock time", () => {
    const at = new Date(2026, 9, 10, 14, 32, 7).getTime();
    expect(formatClock(at)).toMatch(/14:32:07/);
    expect(formatClock(new Date(at).toISOString())).toBe(formatClock(at));
  });

  test("N/A for a missing or unreadable one", () => {
    expect(formatClock(null)).toBe("N/A");
    expect(formatClock("")).toBe("N/A");
    expect(formatClock("not a time")).toBe("N/A");
  });
});
