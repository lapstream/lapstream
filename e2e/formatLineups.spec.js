// Picking a heat's pilots on the Format page, for a draw made by hand: the clicks that fill a heat
// and what stops them. The moves themselves are the server's (http.formats.test.js), so the format
// is answered here, with each save slow enough for a run of clicks to pile up behind it.
const { test, expect } = require("@playwright/test");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const PILOTS = ["Ash", "Bex", "Cal", "Dee", "Eli"].map((name, i) => ({ id: i + 1, name, nickname: null }));
const SAVE_MS = 150;

// The format view for a draw of two heats, with `pins` saying who is placed where, `locked` the
// groups' line-ups that are locked, `ownTiming` whether race control is the timing source, and
// `changed` (raced or not) Heat 1's pilots changed since it was locked. A group's seats are on R1
// and R3.
function viewOf({ version, pins, seeding = "hand", locked = false, ownTiming = false, changed = null }) {
  const seat = (id) => ({ pilotId: id, state: "final", hand: true });
  const seatsIn = (key) => PILOTS.filter((p) => pins[p.id] === key).map((p) => seat(p.id));
  const channelled = (seats) => seats.map((s, i) => ({ ...s, frequencyMhz: [5658, 5732][i] ?? null }));
  const lineup = (key) => ({ seats: channelled(seatsIn(key)), locked, runnable: true, provisional: false, waitingOn: [], overflow: false, raced: false });
  const heat1 = changed ? { ...lineup("H1"), locked: true, conflict: { added: [3], removed: [1] }, raced: changed.raced } : lineup("H1");
  return {
    version,
    note: "",
    savedAt: null,
    ownTiming,
    graph: {
      nodes: {
        draw: { id: "draw", type: "draw", title: "Qualifying draw", seeding, lineups: [{ key: "H1", label: "Heat 1", seats: 2 }, { key: "H2", label: "Heat 2", seats: 2 }] },
        quali: { id: "quali", type: "rankingGroup", title: "Qualifying", lineups: [] },
      },
      frames: [{ id: "f1", nodes: ["draw", "quali"], running: { order: "linear", sequence: [] } }],
    },
    sessions: [{ frame: "f1", name: "Qualifying", sessionId: 1, isActive: false }],
    evaluation: {
      checks: [],
      runningOrder: { slots: [] },
      nodes: {
        draw: {
          edits: Object.keys(pins).length,
          feeds: [{ out: "H1", group: "quali", lineup: 0 }, { out: "H2", group: "quali", lineup: 1 }],
          outputs: { H1: { seats: seatsIn("H1") }, H2: { seats: seatsIn("H2") }, rest: { seats: PILOTS.filter((p) => !pins[p.id]).map((p) => ({ pilotId: p.id, state: "final" })) } },
        },
        quali: { lineups: [heat1, lineup("H2")] },
      },
    },
  };
}

// Answers the format's routes from `pins`, and returns the bodies of the saves it receives.
async function answer(page, options = {}) {
  const pins = {};
  const saves = [];
  let version = 1;
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", (route) => reply(route, { id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", (route) => reply(route, PILOTS));
  await page.route("**/api/events/1/format", (route) => reply(route, viewOf({ version, pins, ...options })));
  await page.route("**/api/events/1/format/nodes/draw/lineups", async (route) => {
    const edit = route.request().postDataJSON();
    saves.push(edit);
    await new Promise((resolve) => setTimeout(resolve, SAVE_MS));
    if (edit.action === "move") pins[edit.pilotId] = edit.to;
    else delete pins[edit.pilotId];
    version += 1;
    await reply(route, viewOf({ version, pins, ...options }));
  });
  return { saves, pins };
}

const openPage = async (page) => {
  await page.goto("/format/sessions");
  await expect(page.getByText("Not in a line-up:")).toBeVisible();
};
const picker = (page, n) => page.getByRole("button", { name: /Pick pilots|Stop picking/ }).nth(n);
// A placed pilot's chip is also named "placed by hand", from its icon.
const name = (page, pilot) => page.getByRole("button", { name: new RegExp(`^${pilot}( placed by hand)?$`) });

test.beforeEach(({ page }) => signInAsAdmin(page));

test("a heat fills from Not in a line-up, stops when full, and a quick run of clicks all saves in turn", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { saves, pins } = await answer(page);
  await openPage(page);

  await picker(page, 0).click();
  await expect(page.getByText("Click a name below to put them in Heat 1: 0 of 2 seats filled.")).toBeVisible();
  await shoot(page, "format/picker-on");
  // Faster than a save, so the second waits behind the first.
  await name(page, "Ash").click();
  await name(page, "Bex").click();

  await expect(picker(page, 0)).toHaveText("Pick pilots");
  await expect.poll(() => saves.length).toBe(2);
  await expect.poll(() => pins).toEqual({ 1: "H1", 2: "H1" });
  expect(saves.map((s) => s.baseVersion)).toEqual([1, 2]);
  expect(errors).toEqual([]);
});

test("a name in the heat being picked goes back to Not in a line-up, and one in another heat can't be clicked", async ({ page }) => {
  const { saves, pins } = await answer(page);
  await openPage(page);

  await picker(page, 1).click();
  await name(page, "Cal").click();
  await expect.poll(() => pins).toEqual({ 3: "H2" });
  await picker(page, 1).click();

  await picker(page, 0).click();
  await expect(name(page, "Cal")).toBeDisabled();
  await name(page, "Ash").click();
  await expect.poll(() => pins).toEqual({ 1: "H1", 3: "H2" });
  await name(page, "Ash").click();
  await expect.poll(() => pins).toEqual({ 3: "H2" });
  expect(saves.at(-1).action).toBe("restore");
});

test("turning on another heat's picker turns the first off, and with none on a name opens its panel", async ({ page }) => {
  await answer(page);
  await openPage(page);

  await picker(page, 0).click();
  await picker(page, 1).click();
  await expect(picker(page, 0)).toHaveText("Pick pilots");
  await expect(picker(page, 1)).toHaveText("Stop picking");
  await picker(page, 1).click();

  await name(page, "Dee").click();
  await expect(page.getByRole("heading", { name: "Move to" })).toBeVisible();
});

test("a full heat's picker can take a pilot out, but Not in a line-up can't be clicked until it does", async ({ page }) => {
  const { pins } = await answer(page);
  await openPage(page);

  await picker(page, 0).click();
  await name(page, "Ash").click();
  await name(page, "Bex").click();
  await expect.poll(() => pins).toEqual({ 1: "H1", 2: "H1" });
  await picker(page, 0).click();

  await expect(page.getByText("Heat 1 is full. Click a name in it to take them out.")).toBeVisible();
  await expect(name(page, "Cal")).toBeDisabled();
  await name(page, "Bex").click();
  await expect(name(page, "Cal")).toBeEnabled();
});

test("there is no picker on a draw that deals by rule", async ({ page }) => {
  await answer(page, { seeding: "snake" });
  await openPage(page);
  await expect(page.getByRole("button", { name: "Pick pilots" })).toHaveCount(0);
});

test("there is no picker on a locked heat", async ({ page }) => {
  await answer(page, { locked: true });
  await openPage(page);
  await expect(page.getByRole("button", { name: "Pick pilots" })).toHaveCount(0);
});

test("under our own timing each pilot in a heat shows their seat's channel first", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { pins } = await answer(page, { ownTiming: true });
  Object.assign(pins, { 1: "H1", 2: "H1", 3: "H2" });
  await openPage(page);
  await expect(page.getByRole("button", { name: /Ash/ })).toHaveText("R1Ash");
  await expect(page.getByRole("button", { name: /Bex/ })).toHaveText("R3Bex");
  await expect(page.getByRole("button", { name: /Cal/ })).toHaveText("R1Cal");
  // Not in a line-up has no seat, so no channel.
  await expect(page.getByRole("button", { name: /Dee/ })).toHaveText("Dee");
  await shoot(page, "format/lineup-channels");
  expect(errors).toEqual([]);
});

test("a locked line-up whose pilots changed offers both ways out", async ({ page }) => {
  await answer(page, { changed: { raced: false } });
  await openPage(page);
  await expect(page.getByRole("button", { name: "Use the new line-up" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep this one" })).toBeVisible();
});

test("once it has raced, a changed line-up can only be kept, and says why", async ({ page }) => {
  await answer(page, { changed: { raced: true } });
  await openPage(page);
  await expect(page.getByRole("button", { name: "Keep this one" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Use the new line-up" })).toHaveCount(0);
  await expect(page.getByText("Races have run with it, so it stays as it is.", { exact: false })).toBeVisible();
});
