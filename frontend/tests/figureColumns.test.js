import { describe, expect, test } from "vitest";
import { columnsParam, formatPitStops, formatTopSpeed, parseColumns, pickFigures } from "../lib/figureColumns";

const FIGURES = ["score", "behind", "speed", "pits"].map((key) => ({ key }));
const DEFAULTS = ["score", "behind"];
const keysOf = (figures) => figures.map((figure) => figure.key);

describe("parseColumns", () => {
  test("no cols is the overlay's defaults, an empty one is none", () => {
    expect(parseColumns(null, DEFAULTS)).toEqual(DEFAULTS);
    expect(parseColumns("", DEFAULTS)).toEqual([]);
  });

  test("the keys in the operator's order", () => {
    expect(parseColumns("pits, score", DEFAULTS)).toEqual(["pits", "score"]);
  });
});

describe("columnsParam", () => {
  test("nothing to write for the defaults, the pick otherwise", () => {
    expect(columnsParam(["score", "behind"], DEFAULTS)).toBeNull();
    expect(columnsParam(["behind", "score"], DEFAULTS)).toBe("behind,score");
    expect(columnsParam([], DEFAULTS)).toBe("");
  });

  test("round-trips through parseColumns", () => {
    const picked = ["speed", "score", "pits"];
    expect(parseColumns(columnsParam(picked, DEFAULTS), DEFAULTS)).toEqual(picked);
  });
});

describe("pickFigures", () => {
  test("keeps the order picked", () => {
    expect(keysOf(pickFigures(FIGURES, ["pits", "score"], 3))).toEqual(["pits", "score"]);
  });

  test("drops unknown keys and repeats, and cuts at the cap", () => {
    expect(keysOf(pickFigures(FIGURES, ["speed", "lap", "speed", "pits"], 3))).toEqual(["speed", "pits"]);
    expect(keysOf(pickFigures(FIGURES, ["score", "behind", "speed", "pits"], 3))).toEqual(["score", "behind", "speed"]);
  });
});

describe("formatTopSpeed", () => {
  test("whole kph", () => {
    expect(formatTopSpeed(142.3)).toBe("142 kph");
    expect(formatTopSpeed(138.5)).toBe("139 kph");
  });

  test("nothing for no reading", () => {
    expect(formatTopSpeed(null)).toBeNull();
    expect(formatTopSpeed(undefined)).toBeNull();
  });
});

describe("formatPitStops", () => {
  test("count and total in tenths of a second", () => {
    expect(formatPitStops(2, 14321)).toBe("2 · 14.3s");
    expect(formatPitStops(7, 147300)).toBe("7 · 147.3s");
  });

  test("the count alone when no stop had a time, nothing with no stops", () => {
    expect(formatPitStops(1, 0)).toBe("1");
    expect(formatPitStops(0, 0)).toBeNull();
    expect(formatPitStops(undefined, undefined)).toBeNull();
  });
});
