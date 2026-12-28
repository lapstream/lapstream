import { EFFECTS, colourAt } from "@shared/looks.mjs";
import { describe, expect, it } from "vitest";

const rule = (effect, over = {}) => ({ effect, colour: "#ff0000", to: "#0000ff", speed: 50, ...over });
// How many times a strip's first LED changes colour in a second of `played`.
const changes = (played) => {
  const seen = Array.from({ length: 1000 }, (_, ms) => String(colourAt(played, 0, ms)));
  return seen.filter((colour, ms) => ms && colour !== seen[ms - 1]).length;
};

describe("the colours a look shows", () => {
  it("goes round sooner the faster it is set", () => {
    for (const effect of ["blink", "chase"]) expect(changes(rule(effect, { speed: 100 }))).toBeGreaterThan(changes(rule(effect, { speed: 0 })));
  });

  it("gives every effect a colour a screen can show", () => {
    for (const effect of Object.keys(EFFECTS)) {
      for (let ms = 0; ms < 9000; ms += 37) {
        const colour = colourAt(rule(effect), ms / 9000, ms);
        expect(colour.every((v) => v >= -0.001 && v <= 255.001), `${effect} at ${ms}: ${colour}`).toBe(true);
      }
    }
  });
});
