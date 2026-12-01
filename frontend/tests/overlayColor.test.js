import { describe, expect, test } from "vitest";
import { colourAlong } from "../lib/overlayColor";

describe("colourAlong", () => {
  const STOPS = ["#000000", "#ff0000", "#ffffff"];

  test("lands on each stop at its own place", () => {
    expect(colourAlong(STOPS, 0)).toBe("#000000");
    expect(colourAlong(STOPS, 0.5)).toBe("#ff0000");
    expect(colourAlong(STOPS, 1)).toBe("#ffffff");
  });

  test("mixes between the two stops either side", () => {
    expect(colourAlong(STOPS, 0.25)).toBe("#800000");
    expect(colourAlong(STOPS, 0.75)).toBe("#ff8080");
  });

  test("holds the end stops outside 0..1", () => {
    expect(colourAlong(STOPS, -0.2)).toBe("#000000");
    expect(colourAlong(STOPS, 1.2)).toBe("#ffffff");
  });
});
