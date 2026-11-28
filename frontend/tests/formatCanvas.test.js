import { describe, expect, test } from "vitest";
import { dropFrame, frameMembers, framesAt } from "../lib/formatCanvas";

// Dropping nodes onto a session's box on the Format canvas: which session a drop means.

const frame = (id, x, y, width, height, members = [], joinable = true) => ({ id, position: { x, y }, width, height, data: { members, joinable } });
const quali = frame("frame:quali", 0, 0, 400, 300, ["q"]);
const empty = frame("frame:finals", 500, 0, 240, 96);
const frames = [quali, empty];

describe("dropFrame", () => {
  test("a node dropped on a session it isn't in joins that session", () => {
    expect(dropFrame(frames, { x: 600, y: 50 }, ["bracket"])?.id).toBe("frame:finals");
  });

  test("a drop outside every box joins nothing", () => {
    expect(dropFrame(frames, { x: 450, y: 50 }, ["bracket"])).toBeNull();
    expect(dropFrame(frames, { x: NaN, y: NaN }, ["bracket"])).toBeNull();
  });

  test("a node's own session, which stretches to follow it, is never the target", () => {
    expect(dropFrame(frames, { x: 100, y: 100 }, ["q"])).toBeNull();
    expect(dropFrame(frames, { x: 600, y: 50 }, ["q"])?.id).toBe("frame:finals");
  });

  test("dragging several joins a session unless all of them are already in it", () => {
    expect(dropFrame(frames, { x: 100, y: 100 }, ["q", "bracket"])?.id).toBe("frame:quali");
  });

  test("a nudge inside a box the node merely sits in doesn't join it, until the pointer has left", () => {
    expect(dropFrame(frames, { x: 100, y: 100 }, ["board"], ["frame:quali"])).toBeNull();
    expect(dropFrame(frames, { x: 100, y: 100 }, ["board"], [])?.id).toBe("frame:quali");
  });

  test("where boxes overlap, the smallest wins", () => {
    const inner = frame("frame:inner", 50, 50, 100, 100);
    expect(dropFrame([quali, inner], { x: 100, y: 100 }, ["board"])?.id).toBe("frame:inner");
  });

  test("a frame with no session can't be joined", () => {
    expect(dropFrame([frame("frame:loose", 0, 0, 100, 100, [], false)], { x: 50, y: 50 }, ["board"])).toBeNull();
  });
});

describe("framesAt", () => {
  test("lists every box at the point", () => {
    expect(framesAt(frames, { x: 100, y: 100 })).toEqual(["frame:quali"]);
    expect(framesAt(frames, { x: 450, y: 100 })).toEqual([]);
  });
});

describe("frameMembers", () => {
  const graph = {
    nodes: {
      draw: { id: "draw" },
      bracket: { id: "bracket" },
      "bracket.R1": { id: "bracket.R1", parent: "bracket" },
      "bracket.R2": { id: "bracket.R2", parent: "bracket" },
    },
  };
  const brackets = { id: "brackets", nodes: ["draw", "bracket.R1", "bracket.R2", "gone"] };

  test("at the top level, a bracket's stages show once, as the bracket", () => {
    expect(frameMembers(graph, brackets)).toEqual(["draw", "bracket"]);
  });

  test("inside the bracket, its stages show and what is outside it doesn't", () => {
    expect(frameMembers(graph, brackets, "bracket")).toEqual(["bracket.R1", "bracket.R2"]);
  });
});
