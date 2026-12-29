import { describe, expect, it } from "vitest";
import { addressWith, packTrack, readTrack, textIn } from "../lib/trackLink";

const gate = (id, at, over = {}) => ({ id, kind: "gate", name: "", at, orientation: 90, high: 1, raised: 0, ...over });
const pass = (obstacle, level = 1, flown = "through") => ({ obstacle, level, flown });
const TRACK = {
  name: "Winter Open – round 2",
  aspect: 1.6,
  size: { width: 24, gate: 0.75 },
  plan: {
    obstacles: [gate("start", [0.5, 0.8], { name: "Start gate" }), gate("tower", [0.2, 0.3], { high: 3, raised: 1.5 }), { ...gate("flag", [0.8, 0.7]), kind: "flag" }, { ...gate("banner", [0.9, 0.6]), kind: "flag", tall: 4.5 }],
    course: [pass("start"), { controlPoint: [0.123, 0.9] }, pass("tower", 3), { controlPoint: [0.2, 0.3], height: 4.2 }, pass("flag", 1, "clockwise"), { ...pass("banner", 1, "anticlockwise"), reach: 0.044 }, { ...pass("flag", 1, "anticlockwise"), round: true }, { ...pass("flag", 1, "clockwise"), round: true, reach: 0.05 }, pass("start", 1, "back")],
    loneTimingPoints: [],
  },
};
// `track` with each obstacle known by its place, as only the course uses their ids.
const byPlace = ({ plan, ...track }) => {
  const ids = plan.obstacles.map(({ id }) => id);
  const known = (id) => ids.indexOf(id);
  return { ...track, obstacles: plan.obstacles.map((obstacle) => ({ ...obstacle, id: known(obstacle.id) })), course: plan.course.map((entry) => (entry.controlPoint ? entry : { ...entry, obstacle: known(entry.obstacle) })) };
};

// Text as packTrack would make it from anything at all.
async function packedAs(value) {
  const stream = new Blob([typeof value === "string" ? value : JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return `1${Buffer.from(await new Response(stream).arrayBuffer()).toString("base64url")}`;
}

describe("a track in a link", () => {
  it("is found in the address again, however long it is and whatever else a site adds", () => {
    const PAGE = "https://lapstream.org/track/";
    const found = (address) => textIn(new URL(address));
    expect(found(addressWith(PAGE, "1abc-_"))).toBe("1abc-_");
    expect(found(`${addressWith(PAGE, "1abc")}&fbclid=2`)).toBe("1abc");
    expect(found(addressWith(PAGE, "1".repeat(20_000)))).toHaveLength(20_000);
    expect(found(PAGE)).toBe("");
  });

  it("is still found in a link from 0.5.0, after the #", () => {
    expect(textIn(new URL("https://lapstream.org/track/#1abc"))).toBe("1abc");
    expect(textIn(new URL("https://lapstream.org/track/?fbclid=2#1abc"))).toBe("1abc");
  });

  it("isn't after the #, which a preview's link loses", () => {
    expect(new URL(addressWith("https://lapstream.org/track/", "1".repeat(3000))).hash).toBe("");
  });

  it("comes out as it went in, in letters an address can hold", async () => {
    const text = await packTrack(TRACK);
    expect(text).toMatch(/^[\w-]+$/);
    const { track } = await readTrack(text);
    expect(byPlace(track)).toEqual(byPlace(TRACK));
  });

  it("leaves out the timing points, which a pilot doesn't need", async () => {
    const [start, ...rest] = TRACK.plan.course;
    const course = [start, ...rest.map((entry) => (entry.obstacle ? { ...entry, timingPoint: "a" } : entry))];
    const { track } = await readTrack(await packTrack({ ...TRACK, plan: { ...TRACK.plan, course, loneTimingPoints: [{ id: "b", at: [0.1, 0.1] }] } }));
    expect(byPlace(track)).toEqual(byPlace(TRACK));
  });

  it("says why there is none", async () => {
    const text = await packTrack(TRACK);
    const problemOf = async (wrong) => (await readTrack(wrong)).problem;
    expect(await problemOf("")).toBe("none");
    expect(await problemOf(`2${text.slice(1)}`)).toBe("newer");
    expect(await problemOf(text.slice(0, -20))).toBe("broken");
    expect(await problemOf("1not-a-track")).toBe("broken");
  });

  it("refuses one made by hand that couldn't be a track", async () => {
    const good = ["", 1.6, 24, 1, [[0, 500, 500, 0, 1, 0, ""]], [0, [-1, 100, 100], [-1, 900, 100]]];
    const problemWith = async (at, value) => (await readTrack(await packedAs(good.with(at, value)))).problem;
    expect(await problemWith(0, "")).toBeUndefined();
    expect(await problemWith(1, 0)).toBe("broken");
    expect(await problemWith(2, null)).toBe("broken");
    expect(await problemWith(4, [[0, 500, 500, 0, 1e9, 0, ""]])).toBe("broken");
    expect(await problemWith(5, [7])).toBe("broken");
    expect(await problemWith(5, [[-1, 100, 100, 1e9]])).toBe("broken");
    expect(await problemWith(5, Array(501).fill(0))).toBe("broken");
    expect((await readTrack(await packedAs(" ".repeat(5_000_000)))).problem).toBe("broken");
  });
});
