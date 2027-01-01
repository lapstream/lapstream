// All tracks: finding a track by name, place or month, opening it, using it at an event, and what an event with no track
// opens on (docs/design/track-page.md, 10). Its routes are answered here, so nothing is written to the database it runs on.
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
const COURSE = {
  course: ["a", "b", "c"].map((obstacle) => ({ obstacle, level: 1, flown: "through" })),
  obstacles: [gate("a", [0.5, 0.8], 180), gate("b", [0.2, 0.3], 270), gate("c", [0.8, 0.3], 90)],
  loneTimingPoints: [],
};
const at = (id, lastRaceAt, usesIt = true) => ({ ...EVENTS.find((event) => event.id === id), lastRaceAt, usesIt });

// A track as the server lists it, a triangle standing for its shape.
const listed = (id, name, over) => ({ id, name, line: [[0.5, 0.8], [0.2, 0.3], [0.8, 0.3], [0.5, 0.8]], obstacles: COURSE.obstacles.map(({ kind, at: place, orientation }) => ({ kind, at: place, orientation })), aspect: 1.6, size: { width: 40, height: 25 }, lapMetres: 90, events: [], ...over });
const HALL = listed(3, "Hall eight", { lapMetres: 80, events: [at(5, "2026-03-11T12:00:00.000Z")] });
const GREEN = listed(1, "Village green", { events: [at(6, "2026-11-08T12:00:00.000Z")] });
const BOW = listed(4, "Bow tie", { lapMetres: 66 });
const ARENA = listed(2, "Arena", { events: [at(7, null)], lapMetres: null, size: null });
const LIST = [HALL, GREEN, BOW, ARENA];

// Answers the page's events and tracks. `tracks` is the list, which a change to it in the test replaces, each of whose
// tracks opens; `asked` collects every write as [method, path, body].
async function serve(page, { tracks = LIST, timedPoints = [] } = {}) {
  const state = { tracks, asked: [] };
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  const open = (track) => (track ? { ...COURSE, points: [], timedPoints, layout: false, nextName: `${track.name} (2)`, ...track, size: null, obstacles: COURSE.obstacles } : null);
  const usedAt = (eventId) => state.tracks.find(({ events }) => events.some(({ id, usesIt }) => usesIt && id === eventId));
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => reply(route, EVENTS));
  await page.route("**/api/tracks", (route) => reply(route, state.tracks));
  await page.route(/\/api\/(events\/\d+\/track|tracks\/\d+(\/name)?)$/, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const id = Number(pathname.match(/\d+/)[0]);
    const body = request.postDataJSON();
    if (request.method() !== "GET") state.asked.push([request.method(), pathname, body]);
    if (body?.trackId) state.tracks = state.tracks.map((track) => ({ ...track, events: [...track.events.filter((event) => event.id !== id || event.lastRaceAt), ...(track.id === body.trackId ? [at(id, null)] : [])] }));
    if (request.method() === "DELETE") return reply(route, { id });
    return reply(route, open(pathname.includes("/events/") ? usedAt(id) : state.tracks.find((track) => track.id === id)));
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
  await expect(names(page), "the event's own first, then the last flown").toContainText(["Arena", "Village green", "Hall eight", "Bow tie"]);
  await expect(chosen(page).getByRole("heading", { name: "Arena" })).toBeVisible();
  await expect(chosen(page)).toContainText("Winter League uses this track now.");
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
  await page.goto("/track?event=8");
  await expect(page.getByRole("heading", { name: "Choose a track for Spring Open" })).toBeVisible({ timeout: 15_000 });
  await shoot(page, "all-tracks/new-event");
  await names(page).filter({ hasText: "Village green" }).click();
  await page.getByRole("button", { name: "Use at Spring Open" }).click();
  await expect(page).toHaveURL(/\/track\?event=8$/);
  await expect(page.getByRole("heading", { level: 1, name: "Village green" })).toBeVisible();
  await expect(page.getByText("Spring Open's track")).toBeVisible();
  expect(state.asked).toEqual([["PUT", "/api/events/8/track", { trackId: 1 }]]);
  expect(errors).toEqual([]);
});

test("any track opens to look round, from the list, and nothing is changed by it", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/track/all");
  await names(page).filter({ hasText: "Hall eight" }).click({ timeout: 15_000 });
  await chosen(page).getByRole("link", { name: "Open" }).click();
  await expect(page).toHaveURL(/\/track\?track=3$/);
  await expect(page.getByRole("heading", { level: 1, name: "Hall eight" })).toBeVisible();
  await expect(page.getByRole("button", { name: "3D", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Lights", exact: true }), "those are an event's").toHaveCount(0);
  await nav(page).getByRole("link", { name: "Timing" }).click();
  await expect(page).toHaveURL(/\/timing$/);
  await nav(page).getByRole("link", { name: "Track", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Arena" }), "still the active event's").toBeVisible();
  expect(state.asked).toEqual([]);
});

test("a new track is drawn for nobody from the list, and for the event one is being chosen for", async ({ page }) => {
  await serve(page);
  await page.goto("/track/all");
  const draw = page.getByRole("link", { name: /Draw a new track/ });
  await expect(draw).toHaveAttribute("href", "/track/new", { timeout: 15_000 });
  await page.goto("/track?event=8");
  await draw.click({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/track\/new\?event=8$/);
  await expect(page.locator("svg.touch-none")).toBeVisible();
});

test("with no tracks at all, an event's opens on the map, as there is nothing to choose", async ({ page }) => {
  await serve(page, { tracks: [] });
  await page.goto("/track?event=8");
  await expect(page.locator("svg.touch-none")).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(/\/track\/new\?event=8$/);
  await page.goto("/track/all?event=8");
  await expect(page.getByRole("link", { name: "Draw a track for Spring Open" })).toBeVisible();
});

test("an event changes track freely until it has raced, and then is told what becomes of its races", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/track/all");
  await names(page).filter({ hasText: "Bow tie" }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Use at Winter League" }).click();
  await expect(page).toHaveURL(/\/track$/);
  await expect(page.getByRole("heading", { level: 1, name: "Bow tie" })).toBeVisible();
  expect(state.asked).toEqual([["PUT", "/api/events/7/track", { trackId: 4 }]]);
});

test("once the event has raced, no to the question keeps the track it uses", async ({ page }) => {
  const state = await serve(page, { tracks: LIST.with(3, { ...ARENA, events: [at(7, "2026-11-14T12:00:00.000Z")] }), timedPoints: ["t"] });
  await page.goto("/track/all");
  await names(page).filter({ hasText: "Bow tie" }).click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Use at Winter League" }).click();
  const question = page.getByRole("dialog");
  await expect(question).toContainText("Use Bow tie for Winter League?");
  await expect(question).toContainText("Winter League has raced on Arena. Those races stay with it");
  await expect(question, "its timing points have been timed at").toContainText("start new records");
  await shoot(page, "all-tracks/asks-first");
  await question.getByRole("button", { name: "Cancel" }).click();
  expect(state.asked).toEqual([]);

  await page.getByRole("button", { name: "Use at Winter League" }).click();
  await question.getByRole("button", { name: "Use it" }).click();
  await expect(page).toHaveURL(/\/track$/);
  expect(state.asked).toEqual([["PUT", "/api/events/7/track", { trackId: 4 }]]);
});

test("a track is renamed, and deleted unless an event has it", async ({ page }) => {
  const state = await serve(page);
  await page.goto("/track/all");
  await names(page).filter({ hasText: "Hall eight" }).click({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Delete" })).toBeDisabled();
  await names(page).filter({ hasText: "Bow tie" }).click();
  await page.getByRole("button", { name: "Rename" }).click();
  state.tracks = LIST.with(2, { ...BOW, name: "Crossover" });
  await page.getByLabel("New name").fill("Crossover");
  await page.getByLabel("New name").press("Enter");
  await expect(chosen(page).getByRole("heading", { name: "Crossover" })).toBeVisible();

  await page.getByRole("button", { name: "Delete" }).click();
  await expect(chosen(page)).toContainText("Delete Crossover?");
  state.tracks = LIST.toSpliced(2, 1);
  await chosen(page).getByRole("button", { name: "Delete", exact: true }).last().click();
  await expect(names(page)).toHaveCount(3);
  await expect(chosen(page).getByRole("heading", { name: "Arena" }), "back to the event's own").toBeVisible();
  expect(state.asked).toEqual([
    ["PUT", "/api/tracks/4/name", { name: "Crossover" }],
    ["DELETE", "/api/tracks/4", null],
  ]);
});
