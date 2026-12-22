import { describe, expect, it } from "vitest";
import { TONES, howToPlay, inTime, soundMissing, unheard } from "../lib/raceSounds";

// Race control's sounds as a tab plays them: the ones not heard yet, each spoken or as its tone,
// and the bar's warning when no tab would play a start.

describe("race control's sounds", () => {
  it("are played once: only those whose ids haven't been heard", () => {
    const sounds = [
      { id: "1-1", sound: "beep" },
      { id: "1-2", sound: "beep" },
      { id: "1-3", sound: "tone" },
    ];
    expect(unheard(sounds, new Set(["1-1", "1-2"]))).toEqual([{ id: "1-3", sound: "tone" }]);
    expect(unheard(undefined, new Set())).toEqual([]);
  });

  it("are not played late, as after a lost connection", () => {
    const tone = { id: "1-3", sound: "tone", atMs: 100_000 };
    expect(inTime(tone, 100_200)).toBe(true);
    expect(inTime(tone, 110_000)).toBe(false);
  });

  it("say their words when they have some, and otherwise play their tone", () => {
    expect(howToPlay({ sound: "done", say: "K P V done" })).toEqual({ say: "K P V done" });
    expect(howToPlay({ sound: "tone", say: null })).toEqual({ notes: TONES.tone });
    expect(howToPlay({ sound: "something-new", say: null })).toBeNull();
  });

  it("the countdown's beeps and the tone are one pitch, the tone held longer", () => {
    expect(TONES.beep[0].hz).toBe(TONES.tone[0].hz);
    expect(TONES.tone[0].ms).toBeGreaterThan(TONES.beep[0].ms);
  });

  it("are missed while a race is staged or counting down with the sound on in no tab", () => {
    expect(soundMissing("staged", false)).toBe(true);
    expect(soundMissing("armed", false)).toBe(true);
    expect(soundMissing("staged", true)).toBe(false);
    expect(soundMissing("racing", false)).toBe(false);
  });
});
