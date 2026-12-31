// Changing line-ups by hand on the Format page's Preview: picking a heat's pilots in a draw made by hand, the clicks
// that fill a heat and what stops them; Undo; the way there from the canvas; and a
// locked line-up's change, settled on Race control (raceControlStrip.spec.js). The moves themselves
// are the server's (http.formats.test.js), so the format is answered here, with each save slow
// enough for a run of clicks to pile up behind it.
const { test, expect } = require("@playwright/test");
const { enteredWith, formatView } = require("./fixtures/formatView");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const PILOTS = ["Ash", "Bex", "Cal", "Dee", "Eli"].map((name, i) => ({ id: i + 1, name, nickname: null }));
const SAVE_MS = 150;

// The format view for a draw of two heats, with `pins` saying who is placed where, `locked` the
// groups' line-ups that are locked, `ownTiming` whether race control is the timing source, and
// `changed` (raced or not) Heat 1's pilots changed since it was locked. A group's seats are on R1
// and R3.
function viewOf({ steps, pins, seeding = "hand", locked = false, ownTiming = false, changed = null }) {
  const seat = (id) => ({ pilotId: id, state: "final", hand: true });
  const seatsIn = (key) => PILOTS.filter((p) => pins[p.id] === key).map((p) => seat(p.id));
  const channelled = (seats) => seats.map((s, i) => ({ ...s, frequencyMhz: [5658, 5732][i] ?? null }));
  const lineup = (key) => ({ seats: channelled(seatsIn(key)), locked, runnable: true, provisional: false, waitingOn: [], overflow: false, raced: false });
  const heat1 = changed ? { ...lineup("H1"), locked: true, conflict: { added: [3], removed: [1], slot: "quali:1:0" }, raced: changed.raced } : lineup("H1");
  return formatView({
    undo: steps.at(-1) ?? null,
    entered: enteredWith(PILOTS.map((p) => p.id)),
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
  });
}

// Answers the format's routes from `pins`, and returns the bodies of the saves it receives.
async function answer(page, options = {}) {
  const pins = {};
  const saves = [];
  const steps = [];
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", (route) => reply(route, { id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", (route) => reply(route, PILOTS));
  await page.route("**/api/events/1/format", (route) => reply(route, viewOf({ steps, pins, ...options })));
  await page.route("**/api/events/1/format/nodes/draw/lineups", async (route) => {
    const edit = route.request().postDataJSON();
    saves.push(edit);
    await new Promise((resolve) => setTimeout(resolve, SAVE_MS));
    steps.push({ id: steps.length + 1, note: `Change ${steps.length + 1}`, pins: { ...pins } });
    if (edit.action === "move") pins[edit.pilotId] = edit.to;
    else delete pins[edit.pilotId];
    await reply(route, viewOf({ steps, pins, ...options }));
  });
  await page.route("**/api/events/1/format/lineups/undo", async (route) => {
    const { step } = route.request().postDataJSON();
    const undone = steps.pop();
    expect(step).toBe(undone.id);
    Object.keys(pins).forEach((id) => delete pins[id]);
    Object.assign(pins, undone.pins);
    await reply(route, viewOf({ steps, pins, ...options }));
  });
  return { saves, pins };
}

const preview = (page) => page.locator("main");
// The line a draw is folded to.
const drawLine = (page) => preview(page).getByRole("button", { name: /^Qualifying draw/ });
const openPage = async (page) => {
  await page.goto("/format/preview");
  await drawLine(page).click();
  await expect(preview(page).getByText("Not in a line-up:")).toBeVisible();
};
const picker = (page, n) => page.getByRole("button", { name: /Pick pilots|Stop picking/ }).nth(n);
// A placed pilot's chip is also named "placed by hand", from its icon.
const name = (page, pilot) => page.getByRole("button", { name: new RegExp(`^${pilot}( placed by hand)?$`) });

test.beforeEach(({ page }) => signInAsAdmin(page));

test("a draw is folded to a line that still says what needs doing, and opens to its line-ups", async ({ page }) => {
  const { pins } = await answer(page, { changed: { raced: false } });
  Object.assign(pins, { 1: "H1" });
  await page.goto("/format/preview");
  await expect(drawLine(page)).toContainText("1 pilot in 2 line-ups");
  await expect(drawLine(page)).toContainText("4 pilots not in a line-up · Heat 1: changed since it was locked");
  await expect(name(page, "Ash")).toHaveCount(0);
  await drawLine(page).click();
  await expect(name(page, "Ash")).toBeVisible();
  await drawLine(page).click();
  await expect(name(page, "Ash")).toHaveCount(0);
});

test("pilots a draw's rule leaves out aren't said to be waiting for a line-up", async ({ page }) => {
  const { pins } = await answer(page, { seeding: "snake" });
  Object.assign(pins, { 1: "H1" });
  await page.goto("/format/preview");
  await expect(drawLine(page)).toContainText("1 pilot in 2 line-ups · 4 not in one");
  await expect(drawLine(page)).not.toContainText("not in a line-up");
});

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
  expect(saves.map((s) => s.pilotId)).toEqual([1, 2]);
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

test("a locked line-up whose pilots changed says who is in and out, and is settled at its race on Race control", async ({ page }) => {
  await answer(page, { changed: { raced: false } });
  await openPage(page);
  const change = preview(page).getByText("The pilots arriving here changed after it was locked.");
  await expect(change).toContainText("Now in: Cal. Now out: Ash.");
  await expect(change.getByRole("link", { name: "Settle it on Race control" })).toHaveAttribute("href", `/race-control?slot=${encodeURIComponent("quali:1:0")}`);
  await expect(page.getByRole("button", { name: /Use the new line-up|Keep this one/ })).toHaveCount(0);
});

test("once it has raced, a changed line-up says it stays as it is", async ({ page }) => {
  await answer(page, { changed: { raced: true } });
  await openPage(page);
  await expect(preview(page).getByText("Races have run with it, so it stays as it is.", { exact: false })).toBeVisible();
});

test("Undo steps back one change at a time, and is on Preview alone", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { pins } = await answer(page);
  await openPage(page);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toHaveCount(0);
  await picker(page, 0).click();
  await name(page, "Ash").click();
  await name(page, "Bex").click();
  await expect(page.getByText("Change 2")).toBeVisible();
  await shoot(page, "format/preview-undo");

  await undo.click();
  await expect.poll(() => pins).toEqual({ 1: "H1" });
  await expect(page.getByText("Change 1")).toBeVisible();
  await page.getByRole("link", { name: "Canvas" }).click();
  await expect(undo).toHaveCount(0);
  await page.getByRole("link", { name: "Preview" }).click();
  await undo.click();
  await expect.poll(() => pins).toEqual({});
  await expect(undo).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a draw's panel says how its line-ups stand and opens them on Preview, where pilots are moved", async ({ page }) => {
  const { pins } = await answer(page);
  Object.assign(pins, { 2: "H2" });
  await page.goto("/format/canvas?node=draw");
  const panel = page.locator("main + aside");
  await expect(panel.getByText("1 pilot in 2 line-ups · 4 not in one · 1 changed by hand")).toBeVisible();
  await expect(panel.getByRole("button", { name: /Pick pilots|Bex/ })).toHaveCount(0);
  await panel.getByRole("button", { name: "Show the line-ups on Preview" }).click();
  await expect(page).toHaveURL(/\/format\/preview$/);
  await name(page, "Bex").click();
  await expect(page.getByRole("heading", { name: "Move to" })).toBeVisible();
});
