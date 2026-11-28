import { describe, expect, test } from "vitest";
import { colourAlong, readableAccent } from "../lib/overlayColor";

// WCAG relative luminance, written out again here so the test checks the floor the module
// promises rather than trusting its own arithmetic.
function luminance(hex) {
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

describe("readableAccent", () => {
  test("a colour already bright enough is returned untouched", () => {
    expect(readableAccent("#ffd400")).toBe("#ffd400");
    expect(readableAccent("#22d3ee")).toBe("#22d3ee");
    expect(readableAccent("#fff")).toBe("#fff");
  });

  test("a dark colour is lifted to the floor, keeping its hue", () => {
    const lifted = readableAccent("#0b1a4a");
    expect(lifted).not.toBe("#0b1a4a");
    expect(luminance(lifted)).toBeGreaterThanOrEqual(0.18);
    expect(luminance(lifted)).toBeLessThan(0.2);
    // Still a blue: blue is its strongest channel.
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(lifted.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
  });

  test("black has no hue to keep, so it becomes grey", () => {
    const grey = readableAccent("#000000");
    expect(grey.slice(1, 3)).toBe(grey.slice(3, 5));
    expect(grey.slice(3, 5)).toBe(grey.slice(5, 7));
    expect(luminance(grey)).toBeGreaterThanOrEqual(0.18);
  });

  test("anything that isn't a hex colour gets the fallback", () => {
    expect(readableAccent("red")).toBe("#94a3b8");
    expect(readableAccent(null, "#ffffff")).toBe("#ffffff");
    expect(readableAccent("#12345")).toBe("#94a3b8");
  });
});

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
