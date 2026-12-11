import { describe, expect, it } from "vitest";
import { moveLines, placeMatches } from "../lib/raceMoves";

// Move…'s search and its preview in words: the preview must tell a slot whose counting race
// changes from one where it doesn't, and say where the running order goes on, since the race
// director decides on it before Put here.

const race = (heatId, name) => ({ heatId, name });
const slot = (slotKey, name) => ({ slotKey, name });

describe("the search", () => {
  const place = { name: "R2 H3", lineup: [1, 2] };
  const pilotName = (id) => ({ 1: "Alpha", 2: "Bravo" })[id];

  it("keeps a place by its race's name or a pilot in its line-up, whatever the case", () => {
    expect(placeMatches(place, "r2 h", pilotName)).toBe(true);
    expect(placeMatches(place, "brav", pilotName)).toBe(true);
    expect(placeMatches(place, "Charlie", pilotName)).toBe(false);
    expect(placeMatches(place, "  ", pilotName)).toBe(true);
  });
});

describe("the preview", () => {
  const moved = race(7, "Heat 3/6");
  const typed = race(9, "Heat 9");
  const preview = (over) => ({
    moves: [{ race: moved, from: slot("q:1:2", "R1 H3"), to: slot("q:2:2", "R2 H3") }],
    slots: [],
    next: { before: slot("q:2:3", "R2 H4"), after: slot("q:2:3", "R2 H4") },
    picksDropped: [],
    ...over,
  });

  it("names each race moving, from where to where, a leftover from no slot", () => {
    const [line] = moveLines(preview({ moves: [{ race: moved, from: null, to: slot("q:2:2", "R2 H3") }] }));
    expect(line).toContain("Heat 3/6");
    expect(line).toContain("no slot");
    expect(line).toContain("R2 H3");
  });

  it("tells a slot whose counting race changes from one where it doesn't", () => {
    const changed = moveLines(preview({ slots: [{ slot: slot("q:2:2", "R2 H3"), before: typed, after: moved }] }));
    const held = moveLines(preview({ slots: [{ slot: slot("q:2:2", "R2 H3"), before: typed, after: typed }] }));
    const emptied = moveLines(preview({ slots: [{ slot: slot("q:1:2", "R1 H3"), before: moved, after: null }] }));
    expect(changed.find((line) => line.startsWith("R2 H3"))).toMatch(/Heat 3\/6.*Heat 9/);
    expect(held.find((line) => line.startsWith("R2 H3"))).not.toContain("Heat 3/6");
    expect(emptied.find((line) => line.startsWith("R1 H3"))).toContain("no race");
  });

  it("says where the running order goes on, and when it doesn't move", () => {
    const stays = moveLines(preview()).at(-1);
    const moves = moveLines(preview({ next: { before: slot("q:2:3", "R2 H4"), after: slot("q:3:0", "R3 H1") } })).at(-1);
    expect(stays).toContain("R2 H4");
    expect(stays).not.toContain("becomes");
    expect(moves.indexOf("R3 H1")).toBeLessThan(moves.indexOf("R2 H4"));
  });

  it("names a pick dropped with the slot that keeps its own", () => {
    const lines = moveLines(preview({ picksDropped: [moved] }));
    expect(lines.at(-1)).toContain("Heat 3/6");
    expect(lines.at(-1)).toContain("R2 H3");
  });
});
