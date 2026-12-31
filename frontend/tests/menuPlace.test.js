import { describe, expect, it } from "vitest";
import { clearOf, menuPlace } from "../lib/menuPlace";

const ROOM = { width: 1280, height: 720 };
const SIZE = { width: 360, height: 300 };
const buttonAt = (left, top) => ({ left, top, right: left + 40, bottom: top + 21 });

describe("where a menu opens", () => {
  it("beside its button, level with it, where there's room", () => {
    const place = menuPlace(buttonAt(30, 200), SIZE, ROOM);
    expect(place.left).toBeGreaterThan(70);
    expect(place.top).toBe(200);
  });

  it("moved up only as far as it needs near the bottom of the window", () => {
    const { top } = menuPlace(buttonAt(30, 650), SIZE, ROOM);
    expect(top + SIZE.height).toBeLessThan(ROOM.height);
    expect(menuPlace(buttonAt(30, 700), SIZE, ROOM).top).toBe(top);
  });

  it("all on the screen at the right-hand edge, and from its top where it is as tall as the window", () => {
    expect(menuPlace(buttonAt(1200, 200), SIZE, ROOM).left + SIZE.width).toBeLessThan(ROOM.width);
    expect(menuPlace(buttonAt(30, 200), SIZE, { width: 1280, height: 300 }).top).toBeGreaterThan(0);
  });
});

describe("a menu clear of its button's row", () => {
  const row = (top) => ({ left: 20, top, right: 900, bottom: top + 80 });

  it("is under the row, level with the button", () => {
    const place = clearOf(row(100), buttonAt(180, 140), SIZE, ROOM);
    expect(place.left).toBe(180);
    expect(place.top).toBeGreaterThan(180);
  });

  it("is over the row where there's no room below", () => {
    const { top } = clearOf(row(600), buttonAt(180, 640), SIZE, ROOM);
    expect(top + SIZE.height).toBeLessThan(600);
  });

  it("stays on the screen on a narrow one", () => {
    expect(clearOf(row(100), buttonAt(180, 140), SIZE, { width: 400, height: 720 }).left + SIZE.width).toBeLessThan(400);
  });
});
