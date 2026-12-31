import { describe, expect, it } from "vitest";
import { rowsOf, sessionBlocks } from "../lib/raceRows";

const slot = (id, label, inTurns = null) => ({ id, label, inTurns });
const laidOut = (slots) => rowsOf(slots).map((row) => [row.label, row.slots.map(({ id }) => id)]);

describe("races in rows", () => {
  it("starts a row where the round changes, and only there", () => {
    expect(laidOut([slot("a", "R1"), slot("b", "R1"), slot("c", "R2")])).toEqual([["R1", ["a", "b"]], ["R2", ["c"]]]);
  });

  it("keeps two turns apart that have the same name, as a final's runs do", () => {
    const slots = [slot("a1", "A Final", { turn: 1, row: "R" }), slot("a2", "A Final", { turn: 2, row: "R" })];
    expect(laidOut(slots)).toEqual([["R", ["a1"]], ["R", ["a2"]]]);
  });
});

it("sessions taking turns are one block, where the first of them runs", () => {
  const turns = { sessions: ["pro", "sport"] };
  const sessions = [{ frame: "practice", turns: null }, { frame: "pro", turns }, { frame: "sport", turns }, { frame: "finals", turns: null }];
  expect(sessionBlocks(sessions).map((block) => block.map(({ frame }) => frame))).toEqual([["practice"], ["pro", "sport"], ["finals"]]);
});
