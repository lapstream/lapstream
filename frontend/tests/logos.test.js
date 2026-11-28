import { describe, expect, it } from "vitest";
import { titleLogoBox } from "@/lib/logos";

describe("titleLogoBox", () => {
  it("draws a logo up to 4:1 at the accent bar's full height", () => {
    expect(titleLogoBox({ w: 400, h: 400 })).toEqual({ width: 66, height: 66 });
    expect(titleLogoBox({ w: 800, h: 400 })).toEqual({ width: 132, height: 66 });
    expect(titleLogoBox({ w: 800, h: 200 })).toEqual({ width: 264, height: 66 });
  });

  it("shrinks a wider logo to the box's width", () => {
    expect(titleLogoBox({ w: 800, h: 114 })).toEqual({ width: 264, height: 38 });
  });
});
