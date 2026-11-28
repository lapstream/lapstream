import { describe, expect, test } from "vitest";
import { lineMark, mergeLines, speechNote, voiceStatus } from "../lib/commentary";

// The Dashboard's commentary panel: the marks it puts on lines, the lines it lists, and what the
// voice did with them.

describe("lineMark", () => {
  test("a result that can still change, and a correction, are marked", () => {
    expect(lineMark("result-provisional")).toEqual({ label: "Provisional", tone: "provisional" });
    expect(lineMark("result-under-review").label).toBe("Under review");
    expect(lineMark("result-changed")).toEqual({ label: "Correction", tone: "warn" });
    expect(lineMark("result-stands").tone).toBe("warn");
  });

  test("every other line goes unmarked", () => {
    expect(lineMark("result")).toBeNull();
    expect(lineMark("lap-end")).toBeNull();
  });
});

describe("mergeLines", () => {
  test("the feed's latest and the whole log as one list, each line once, newest first", () => {
    const log = [1, 2, 3].map((id) => ({ id, text: `old ${id}` }));
    const feed = [4, 3].map((id) => ({ id, text: `new ${id}` }));
    expect(mergeLines(feed, log).map((line) => line.id)).toEqual([4, 3, 2, 1]);
  });

  test("a missing list is no lines", () => {
    expect(mergeLines(undefined, null)).toEqual([]);
  });
});

describe("speechNote", () => {
  test("a line said, how long after it was written; one not said, why", () => {
    expect(speechNote({ decision: "said", afterMs: 1740 })).toBe("said 1.7s after");
    expect(speechNote({ decision: "said", afterMs: 0 })).toBe("said 0.0s after");
    expect(speechNote({ decision: "stale", afterMs: null })).toBe("not said: too old by its turn");
    expect(speechNote({ decision: "superseded", afterMs: null })).toBe("not said: a newer call replaced it");
    expect(speechNote({ decision: "cleared", afterMs: null })).toBe("not said: a new event");
    expect(speechNote({ decision: "waiting", afterMs: null })).toBe("waiting to be said");
  });

  test("a line the feed has no word on has no note", () => {
    expect(speechNote(undefined)).toBe(null);
  });
});

describe("voiceStatus", () => {
  test("a voice listening, or the pace the lines go at without one", () => {
    expect(voiceStatus({ listening: 1 })).toBe("Voice: 1 listening");
    expect(voiceStatus({ listening: 0 })).toMatch(/^No voice listening/);
    expect(voiceStatus(undefined)).toBe(null);
  });
});
