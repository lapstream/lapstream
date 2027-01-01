// All tracks: finding a track by name, place or month, using it at an event, and what an event with no track opens on
// (docs/design/track-page.md, 10). Its routes are answered here, so nothing is written to the database it runs on.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

const EVENTS = [
  { id: 7, name: "Winter League", location: "Indoor arena", isActive: 1 },
  { id: 8, name: "Spring Open", location: "Showground", isActive: 0 },
  { id: 5, name: "Whoop night", location: "Sports hall", isActive: 0 },
  { id: 6, name: "Club day", location: "Village green", isActive: 0 },
];
const gate = (id, at, orientation) => ({ id, kind: "gate", name: "", at, orientation, high: 1, raised: 0 });
const DRAWN = {
  course: ["a", "b", "c"].map((obstacle) => ({ obstacle, level: 1, flown: "through" })),
  obstacles: [gate("a", [0.5, 0.8], 180), gate("b", [0.2, 0.3], 270), gate("c", [0.8, 0.3], 90)],
  loneTimingPoints: [],
  aspect: 1.6,
};
const EMPTY = { course: [], obstacles: [], loneTimingPoints: [], aspect: null };
const raced = (id, lastRaceAt, changed = false) => ({ ...EVENTS.find((event) => event.id === id), lastRaceAt, changed });

// A track as the server lists it, a triangle standing for its shape.
const listed = (over) => ({ savedTrackId: null, name: null, line: [[0.5, 0.8], [0.2, 0.3], [0.8, 0.3], [0.5, 0.8]], obstacles: DRAWN.obstacles.map(({ kind, at, orientation }) => ({ kind, at, orientation })), aspect: 1.6, size: { width: 40, height: 25 }, lapMetres: 90, events: [], ...over });
const LIST = [
  listed({ savedTrackId: 3, name: "Hall eight", lapMetres: 80, events: [raced(5, "2026-03-11T12:00:00.000Z")] }),
  listed({ events: [raced(6, "2026-11-08T12:00:00.000Z")] }),
  listed({ savedTrackId: 4, name: "Bow tie", lapMetres: 66 }),
  listed({ events: [raced(7, null)], lapMetres: null, size: null }),
];

// Answers the page's events and tracks. `tracks` is the list, which a change to it in the test replaces, and `drawn` each
// event's own track; `asked` collects every write as [method, path, body].
async function serve(page, { tracks = LIST, drawn = { 7: DRAWN } } = {}) {
  const state = { tracks, drawn, asked: [], reads: [] };
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  const view = (id) => ({ ...EMPTY, size: null, layout: false, timedPoints: [], savedAs: null, points: [], ...state.drawn[id] });
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => reply(route, EVENTS));
  await page.route("**/api/tracks", (route) => {
    state.reads.push(state.asked.length);
    return reply(route, state.tracks);
  });
  await page.route(/\/api\/(events\/\d+\/track(\/copy)?|saved-tracks(\/\d+)?)$/, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const id = Number(pathname.match(/\d+/)?.[0]);
    if (request.method() === "GET") return reply(route, view(id));
    state.asked.push([request.method(), pathname, request.postDataJSON()]);
    if (pathname.endsWith("/copy")) state.drawn[id] = DRAWN;
    if (pathname.endsWith("/track")) state.drawn[id] = request.postDataJSON();
    return reply(route, pathname.includes("saved-tracks") ? { id: id || 90 } : view(id));
  });
  return state;
}

const names = (page) => page.locator("[data-track]");
const chosen = (page) => page.getByRole("complementary", { name: "The track chosen" });
const nav = (page) => page.getByRole("navigation", { name: "Pages" }).first();

test("a track is found by the month it was flown, and Back from it comes back to the same search", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await serve(page);
  await page.goto("/track/all");
  await expect(page.getByRole("heading", { name: "All tracks" })).toBeVisible({ timeout: 15_000 });
  await expect(names(page), "the event's own first, then the last flown").toContainText(["Winter League", "Club day", "Hall eight", "Bow tie"]);
  await expect(chosen(page).getByRole("heading", { name: "Winter League" })).toBeVisible();
  await expect(chosen(page)).toContainText("Winter League has this track now.");
  await shoot(page, "all-tracks/list");

  await page.getByLabel("Find a track").fill("march");
  await expect(names(page)).toContainText(["Hall eight"]);
  await expect(page.getByText("1 of 4 tracks")).toBeVisible();
  await expect(chosen(page)).toContainText("3 obstacles · about 80 m a lap · 40 × 25 m");
  await expect(chosen(page).getByRole("listitem").filter({ hasText: "Whoop night" }).getByRole("link"), "the events are only to read").toHaveCount(0);
  await nav(page).getByRole("link", { name: "Timing" }).click();
  await page.goBack();
  await expect(page.getByLabel("Find a track")).toHaveValue("march");
  await expect(names(page)).toHaveCount(1);

  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(names(page)).toHaveCount(4);
  await page.getByLabel("Find a track").fill("nowhere");
  await page.getByRole("button", { name: "Show every track" }).click();
  await expect(names(page)).toHaveCount(4);
  expect(errors).toEqual([]);
});

test("the arrow keys go from picture to picture, choosing each", async ({ page }) => {
  await serve(page);
  await page.goto("/track/all?sort=name");
  await names(page).first().click({ timeout: 15_000 });
  await page.keyboard.press("ArrowRight");
  await expect(names(page).nth(1)).toBeFocused();
  await expect(names(page).nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(chosen(page).getByRole("heading", { level: 2 })).toHaveText(await names(page).nth(1).getAttribute("title"));
  await page.setViewportSize({ width: 420, height: 900 });
  await page.keyboard.press("ArrowDown");
  await expect(names(page).nth(3), "straight below, two to a row").toBeFocused();
});

test("an event with no track opens on choosing one, which it takes without being asked", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serve(page);
  await page.goto("/track/8");
  await expect(page.getByRole("heading", { name: "Choose a track for Spring Open" })).toBeVisible({ timeout: 15_000 });
  await shoot(page, "all-tracks/new-event");
  await names(page).filter({ hasText: "Club day" }).click();
  await page.getByRole("button", { name: "Use at Spring Open" }).click();
  await expect(page).toHaveURL(/\/track\/8$/);
  await expect(page.getByText("3 obstacles")).toBeVisible();
  expect(state.asked, "an event's own, never saved by name").toEqual([["POST", "/api/events/8/track/copy", { eventId: 6 }]]);
  expect(errors).toEqual([]);
});

test("drawing a new track goes to an empty map, and clearing it stays there", async ({ page }) => {
  await serve(page);
  await page.goto("/track/8");
  await page.getByRole("link", { name: /Draw a new track/ }).click({ timeout: 15_000 });
  const map = page.locator("svg.touch-none");
  await expect(map).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Gate", exact: true }).first().click();
  await map.click({ position: { x: 300, y: 200 } });
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByText("0 obstacles · Saved")).toBeVisible();
  await expect(map).toBeVisible();
});

test("with no tracks at all, an event's opens on the map, as there is nothing to choose", async ({ page }) => {
  await serve(page, { tracks: [], drawn: {} });
  await page.goto("/track/8");
  await expect(page.locator("svg.touch-none")).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/track\/8$/);
  await page.goto("/track/all?event=8");
  await expect(page.getByRole("link", { name: "Draw a track for Spring Open" })).toBeVisible();
});

test("using a track over one already drawn says what would be lost, and no keeps it", async ({ page }) => {
  const state = await serve(page, { drawn: { 7: { ...DRAWN, timedPoints: ["t"], savedAs: { id: 9, name: "Old hall", changed: true } } } });
  await page.goto("/track/all");
  await names(page).filter({ hasText: "Bow tie" }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Use at Winter League" }).click();
  const question = page.getByRole("dialog");
  await expect(question).toContainText("Use Bow tie for Winter League?");
  await expect(question).toContainText("isn't in Old hall yet, and would be lost");
  await expect(question).toContainText("Races have already been timed here");
  await shoot(page, "all-tracks/asks-first");
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(state.asked).toEqual([]);

  await page.getByRole("button", { name: "Use at Winter League" }).click();
  await question.getByRole("button", { name: "Use it" }).click();
  await expect(page).toHaveURL(/\/track\/7$/);
  expect(state.asked).toEqual([["POST", "/api/events/7/track/copy", { savedTrackId: 4 }]]);
});

test("a track is saved by name, renamed and deleted, and stays chosen through each", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/track/all?show=event");
  await names(page).filter({ hasText: "Club day" }).click({ timeout: 15_000 });
  await page.getByLabel("Name to save it under").fill("Green");
  const own = LIST[1];
  state.tracks = LIST.with(1, { ...own, savedTrackId: 90, name: "Green" });
  await page.getByLabel("Name to save it under").press("Enter");
  await expect(chosen(page).getByRole("heading", { name: "Green" })).toBeVisible();
  await expect(page.getByLabel("Show"), "no longer one of those shown").toHaveValue("all");

  await page.getByRole("button", { name: "Rename" }).click();
  state.tracks = LIST.with(1, { ...own, savedTrackId: 90, name: "Village" });
  await page.getByLabel("New name").fill("Village");
  await page.getByLabel("New name").press("Enter");
  await expect(chosen(page).getByRole("heading", { name: "Village" })).toBeVisible();

  await page.getByRole("button", { name: "Delete" }).click();
  await expect(chosen(page)).toContainText("The events that have it keep their own copy.");
  state.tracks = LIST;
  await chosen(page).getByRole("button", { name: "Delete", exact: true }).last().click();
  await expect(chosen(page).getByRole("heading", { name: "Club day" })).toBeVisible();
  expect(state.asked).toEqual([
    ["POST", "/api/saved-tracks", { eventId: 6, name: "Green", replace: false }],
    ["PUT", "/api/saved-tracks/90", { name: "Village" }],
    ["DELETE", "/api/saved-tracks/90", null],
  ]);
});

test("a change made just before leaving the Track page is saved before the tracks are read", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/track/7");
  await expect(page.getByText("3 obstacles · Saved")).toBeVisible({ timeout: 15_000 });
  await nav(page).getByRole("button", { name: "Pages under Track" }).click();
  page.on("dialog", (dialog) => dialog.accept());
  // Both in one go in the page, as the save waits less than half a second.
  await page.getByRole("button", { name: "Clear" }).evaluate((clear) => {
    clear.click();
    [...document.querySelectorAll("a")].find((link) => link.textContent.startsWith("All tracks")).click();
  });
  await expect(page.getByRole("heading", { name: "Choose a track" }).or(page.getByRole("heading", { name: "All tracks" }))).toBeVisible();
  expect(state.asked.map(([method, path, body]) => [method, path, body.course.length])).toEqual([["PUT", "/api/events/7/track", 0]]);
  expect([...new Set(state.reads)], "the list is only read after it").toEqual([1]);
});
