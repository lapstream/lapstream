import { describe, expect, it } from "vitest";
import { channelsChangeable, nowOf, selectionOf, stepSlot, stripBlocks } from "../lib/raceStrip";

// What the Race control page opens on and which race an address picks: "now" must be the race
// the race bar names under either kind of timing, and a slot's item must open its counting race.

const staged = { raceControl: { state: "staged", heatId: null, race: { slotKey: "q:2:0" } }, session: { slotKey: "q:2:0", heatDbId: null } };
const feed = (state, session) => ({ raceFlags: { state }, session });

describe("now", () => {
  it("is race control's race while one is staged, live, whatever the feed's session says", () => {
    expect(nowOf(staged, "q:1:0")).toEqual({ slotKey: "q:2:0", heatId: null, live: true });
  });

  it("is the race running order's next under race control with nothing staged, not the race just run", () => {
    const idle = { raceControl: { state: "idle", heatId: null, race: null }, session: { slotKey: "q:2:0", heatDbId: 7 } };
    expect(nowOf(idle, "q:3:0")).toEqual({ slotKey: "q:3:0", heatId: null, live: false });
  });

  it("is a feed's race, live while it runs and its record once it has finished", () => {
    expect(nowOf(feed("racing", { slotKey: "q:1:1", heatDbId: 9 }), "q:1:0")).toEqual({ slotKey: "q:1:1", heatId: 9, live: true });
    expect(nowOf(feed("finished", { slotKey: "q:1:1", heatDbId: 9 }), "q:2:0").live).toBe(false);
    expect(nowOf(feed("racing", { slotKey: null, heatDbId: 9 }), "q:1:0")).toEqual({ slotKey: null, heatId: 9, live: true });
  });

  it("is the race next between a feed's races, and with no timing at all", () => {
    expect(nowOf(feed("idle", { slotKey: null, heatDbId: null }), "q:1:0")).toEqual({ slotKey: "q:1:0", heatId: null, live: false });
    expect(nowOf(null, null)).toEqual({ slotKey: null, heatId: null, live: false });
  });
});

describe("what an address picks", () => {
  const slotRaces = { "q:1:0": [{ heatId: 4, counts: true }, { heatId: 3, counts: false }] };
  const next = { slotKey: "q:2:0", heatId: null, live: false };

  it("a slot shows the race counting in it, and a race the slot holding it", () => {
    expect(selectionOf({ slot: "q:1:0" }, next, slotRaces)).toEqual({ slotKey: "q:1:0", heatId: 4, live: false });
    expect(selectionOf({ heat: 3 }, next, slotRaces)).toEqual({ slotKey: "q:1:0", heatId: 3, live: false });
    expect(selectionOf({ heat: 8 }, next, slotRaces).slotKey).toBe(null);
  });

  it("now's own slot or race opens it as now, live", () => {
    const live = { slotKey: "q:2:0", heatId: 6, live: true };
    expect(selectionOf({ slot: "q:2:0" }, live, slotRaces)).toBe(live);
    expect(selectionOf({ heat: 6 }, live, slotRaces)).toBe(live);
  });

  it("with nothing asked, now, its slot's counting race when now is a slot that has raced", () => {
    expect(selectionOf({}, { slotKey: "q:1:0", heatId: null, live: false }, slotRaces).heatId).toBe(4);
  });
});

describe("the strip", () => {
  const slot = (id, frame, label) => ({ id, frame, label });
  const order = {
    slots: [slot("q:1:0", "f1", "R1"), slot("q:1:1", "f1", "R1"), slot("q:2:0", "f1", "R2"), slot("a:1:0", "f2", "A")],
    repeats: [{ after: "q:2:0", text: "Round repeats until the session is stopped" }],
  };

  it("groups the slots by session and round, each repeat item after the slot it follows", () => {
    const [qualifying, finals] = stripBlocks(order, [{ frame: "f1", name: "Qualifying" }, { frame: "f2", name: "Finals" }, { frame: "f3", name: "No races yet" }]);
    expect(qualifying.rounds.map((round) => round.items.map((item) => item.slot?.id ?? "repeat"))).toEqual([["q:1:0", "q:1:1"], ["q:2:0", "repeat"]]);
    expect(finals.sessions[0].name).toBe("Finals");
  });

  it("keeps sessions taking turns together, their races in the order they run", () => {
    const turns = { sessions: ["pro", "sport"] };
    const race = (id, frame, turn, row) => ({ ...slot(id, frame, `R${turn}`), inTurns: { turn, row } });
    const slots = [race("p:1:0", "pro", 1, "Pro R1"), race("s:1:0", "sport", 1, "Sport R1"), race("p:2:0", "pro", 2, "Pro R2")];
    const [both, ...rest] = stripBlocks({ slots, repeats: [] }, [{ frame: "pro", turns }, { frame: "sport", turns }]);
    expect(rest).toEqual([]);
    expect(both.sessions.map(({ frame }) => frame)).toEqual(["pro", "sport"]);
    expect(both.rounds.map((round) => [round.label, round.items[0].slot.id])).toEqual([["Pro R1", "p:1:0"], ["Sport R1", "s:1:0"], ["Pro R2", "p:2:0"]]);
  });

  it("steps through the slots and stops at either end", () => {
    expect(stepSlot(order.slots, "q:1:1", 1)).toBe("q:2:0");
    expect(stepSlot(order.slots, "q:2:0", 1)).toBe("a:1:0");
    expect(stepSlot(order.slots, "q:1:0", -1)).toBe(null);
    expect(stepSlot(order.slots, null, 1)).toBe(null);
  });
});

describe("whether a race's channels can be changed", () => {
  const view = { ownTiming: true };
  const slot = { group: "q", lineup: 0, state: "ready" };
  const racing = (state, slotKey) => ({ state, race: { slotKey } });

  it("while it is still to run and our own timing runs it", () => {
    expect(channelsChangeable(slot, view, null).changeable).toBe(true);
    expect(channelsChangeable({ ...slot, state: "done" }, view, null).changeable).toBe(false);
    expect(channelsChangeable(slot, { ownTiming: false }, null).changeable).toBe(false);
    expect(channelsChangeable(null, view, null).changeable).toBe(false);
  });

  it("not while its line-up is racing, in any of its rounds, but while another is", () => {
    expect(channelsChangeable(slot, view, racing("racing", "q:1:0"))).toEqual({ changeable: false, flying: true });
    expect(channelsChangeable(slot, view, racing("ended", "q:1:0")).flying).toBe(true);
    expect(channelsChangeable(slot, view, racing("staged", "q:1:0")).changeable).toBe(true);
    expect(channelsChangeable(slot, view, racing("racing", "q:1:1")).changeable).toBe(true);
  });
});
