import { describe, expect, test } from "vitest";
import { advance, changesAt, holdMs, receive } from "../lib/ticker";

// The commentary ticker's pacing: which lines are up, and when that next changes.

const line = (id, atMs, text = "Hawk takes the lead on lap 2") => ({ id, atMs, text, kind: "lead-change" });
// The feed's lines, newest first.
const feed = (...lines) => [...lines].reverse();
const ONE = { count: 1, clearMs: 20000 };
const RECENT = 20000;
const texts = (state) => state.shown.map((l) => l.text);

describe("receive", () => {
  test("opening mid-event takes only the lines of the last moments, not the backlog", () => {
    const state = receive(null, feed(line(1, 0), line(2, 95000)), 100000, RECENT);
    expect(state.waiting.map((l) => l.id)).toEqual([2]);
    expect(state.lastId).toBe(2);
  });

  test("a new line waits its turn, oldest first; lines seen before are not taken again", () => {
    const first = receive(null, feed(line(1, 0)), 0, RECENT);
    const next = receive(first, feed(line(1, 0), line(2, 10), line(3, 10)), 10, RECENT);
    expect(next.waiting.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(receive(next, feed(line(1, 0), line(2, 10), line(3, 10)), 20, RECENT)).toBe(next);
  });
});

describe("advance", () => {
  test("a burst is shown a line at a time, each held long enough to read", () => {
    const short = line(1, 0, "Hawk wins it");
    let state = receive(null, feed(short, line(2, 0, "Race 1: Spark second and Ziggy third")), 0, RECENT);
    state = advance(state, 0, ONE);
    expect(texts(state)).toEqual(["Hawk wins it"]);
    expect(advance(state, holdMs(short) - 1, ONE)).toBe(state);
    expect(changesAt(state, ONE)).toBe(holdMs(short));
    state = advance(state, holdMs(short), ONE);
    expect(texts(state)).toEqual(["Race 1: Spark second and Ziggy third"]);
  });

  test("the hold is long enough to read: seconds for a call, longer for a full result", () => {
    expect(holdMs(line(1, 0, "x".repeat(60)))).toBe(4500);
    expect(holdMs(line(1, 0, "x".repeat(250)))).toBe(14000);
  });

  test("three up keeps the two before the current one", () => {
    let state = receive(null, feed(...[1, 2, 3, 4].map((id) => line(id, 0, `line ${id}`))), 0, RECENT);
    const three = { count: 3, clearMs: 20000 };
    for (let at = 0; state.waiting.length; at += 10000) state = advance(state, at, three);
    expect(texts(state)).toEqual(["line 2", "line 3", "line 4"]);
  });

  test("nothing new clears it after the set time, never before a line has had its time", () => {
    const long = line(1, 0, "x".repeat(400));
    let state = advance(receive(null, feed(long), 0, RECENT), 0, ONE);
    expect(changesAt(state, ONE)).toBe(holdMs(long));
    expect(advance(state, 20000, ONE)).toBe(state);
    state = advance(state, holdMs(long), ONE);
    expect(state.shown).toEqual([]);
    expect(changesAt(state, ONE)).toBeNull();
  });

  test("a clear time of 0 keeps the last line up", () => {
    const state = advance(receive(null, feed(line(1, 0)), 0, RECENT), 0, { count: 1, clearMs: 0 });
    expect(changesAt(state, { clearMs: 0 })).toBeNull();
    expect(advance(state, 3600000, { count: 1, clearMs: 0 })).toBe(state);
  });

  test("a line arriving after it cleared goes straight up", () => {
    let state = advance(receive(null, feed(line(1, 0)), 0, RECENT), 0, ONE);
    state = advance(state, 30000, ONE);
    state = advance(receive(state, feed(line(1, 0), line(2, 60000)), 60000, RECENT), 60000, ONE);
    expect(state.shown.map((l) => l.id)).toEqual([2]);
  });
});
