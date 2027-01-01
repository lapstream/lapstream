// All events: finding one by name, place or month, making one active apart from looking at it, and making, copying and
// deleting them (docs/design/dashboard-and-navigation.md, "All events"). Its answers are given here, as the server's own
// tests cover what each change does.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { feedSockets, controlFrame } = require("./fixtures/feedSockets");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { controlStatus } = require("./fixtures/raceBarStatus");

const listed = (id, name, over) => ({ id, name, location: null, organiser: null, isActive: 0, scoringLaps: 3, createdAt: "2026-12-01 10:00:00", pilots: 0, races: 0, lastRaceAt: null, trackName: null, ...over });
const EVENTS = () => [
  listed(1, "Winter Open", { isActive: 1, location: "Indoor arena", pilots: 24, races: 38, lastRaceAt: "2026-12-13T12:00:00.000Z", trackName: "Hall eight" }),
  listed(4, "Spring Series", { location: "Showground", pilots: 12 }),
  listed(3, "Whoop night", { location: "Sports hall", organiser: "The whoopers", pilots: 8, races: 1, lastRaceAt: "2026-03-11T12:00:00.000Z" }),
  listed(2, "Whoop night", { location: "Sports hall", pilots: 9, races: 14, lastRaceAt: "2025-11-05T12:00:00.000Z" }),
];

// Answers the page's events. `held.events` is the list, which the changes made here change as the server would, and
// `held.sent` collects every write as [method, path, body].
async function answer(page, events = EVENTS()) {
  const held = { events, sent: [] };
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  const make = (event) => {
    if (event.isActive) held.events = held.events.map((each) => ({ ...each, isActive: 0 }));
    held.events = [...held.events, event];
    return event;
  };
  await signInAsAdmin(page);
  await page.route(/\/api\/events(\/\d+(\/(activate|duplicate))?)?$/, (route) => {
    const request = route.request();
    const [, , , id, what] = new URL(request.url()).pathname.split("/");
    if (request.method() === "GET") return reply(route, held.events);
    held.sent.push([request.method(), new URL(request.url()).pathname, request.postDataJSON()]);
    const event = held.events.find((each) => each.id === Number(id));
    if (request.method() === "DELETE") {
      held.events = held.events.filter((each) => each !== event);
      return reply(route, { success: true });
    }
    if (what === "activate") {
      held.events = held.events.map((each) => ({ ...each, isActive: Number(each === event) }));
      return reply(route, { ...event, isActive: 1 });
    }
    if (what === "duplicate") return reply(route, make(listed(9, `${event.name} (copy)`)));
    const { name, isActive } = request.postDataJSON();
    return reply(route, make(listed(9, name, { isActive: Number(isActive) })));
  });
  return held;
}

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const rows = (page) => page.locator("[data-row]");
const chosen = (page) => page.getByRole("complementary", { name: "The event chosen" });
const LOADED = { timeout: 15_000 };

test("an event is found by the month it raced, and Back from opening it comes back to the same search", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await page.goto("/events/all");
  await expect(page.getByRole("heading", { name: "All events" })).toBeVisible(LOADED);
  await expect(rows(page)).toHaveText([/^Winter Open.*Indoor arena.*24 pilots.*38 races/, /^Spring Series.*Made.*12 pilots/, /^Whoop night.*1 race$/, /^Whoop night.*14 races$/]);
  await expect(page.getByRole("heading", { level: 2 }).filter({ hasText: /active event|yet|\d{4}/ })).toHaveText(["The active event", "Not raced yet", "2026", "2025"]);
  await expect(chosen(page), "the active one is shown first").toContainText("Hall eight");
  await shoot(page, "all-events/list");

  await rows(page).first().press("ArrowDown");
  await expect(chosen(page).getByRole("heading", { name: "Spring Series" })).toBeVisible();

  await page.getByLabel("Find an event").fill("whoop march");
  await expect(rows(page)).toHaveText([/^Whoop night.*1 race$/]);
  await expect(page.getByText("1 of 4 events")).toBeVisible();
  await chosen(page).getByRole("link", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(/\/events\/3$/);
  await page.goBack();
  await expect(page.getByLabel("Find an event")).toHaveValue("whoop march");
  await expect(rows(page)).toHaveCount(1);

  await page.getByLabel("Find an event").fill("nowhere");
  await button(page, "Show every event").click();
  await expect(rows(page)).toHaveCount(4);
  expect(held.sent, "looking at events changes nothing").toEqual([]);
  expect(errors).toEqual([]);
});

// The server refuses to change which event is active, or delete it, while a timing source runs, which the feed shows.
test("another event is made the active one from its panel, though not while the timing runs", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  const sockets = await feedSockets(page, controlFrame(controlStatus()));
  await page.goto("/events/all");
  await rows(page).filter({ hasText: "Spring Series" }).click(LOADED);
  const active = chosen(page).getByRole("region", { name: "The active event" });
  await expect(active).toContainText("Winter Open is the active event.");
  await expect(button(active, "Make active")).toBeDisabled();
  await expect(button(active, "Make active")).toHaveAttribute("title", "Stop the timing before making another event active");

  sockets.send(buildFeedFrame());
  await button(active, "Make active").click();
  await expect(active).toContainText("Races are recorded at this event");
  await expect(rows(page).first()).toHaveText(/^Spring Series/);
  expect(held.sent).toEqual([["POST", "/api/events/4/activate", {}]]);
  expect(errors).toEqual([]);
});

test("a new event is named first and then opens on its Details, active unless that is unticked", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await page.goto("/events/all");
  await button(page, "New event").click(LOADED);
  const dialog = page.getByRole("dialog");
  await expect(button(dialog, "Make event"), "it needs a name").toBeDisabled();
  await dialog.getByLabel("Name for the new event").fill("Autumn Cup");
  await expect(dialog.getByRole("checkbox")).toBeChecked();
  await dialog.getByRole("checkbox").uncheck();
  await shoot(page, "all-events/new");
  await button(dialog, "Make event").click();
  await expect(page).toHaveURL(/\/events\/9$/);
  await expect(page.getByLabel("Event name")).toHaveValue("Autumn Cup");
  expect(held.sent).toEqual([["POST", "/api/events", { name: "Autumn Cup", isActive: false }]]);
  expect(errors).toEqual([]);
});

test("with no events, Events leads straight to naming the first", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, []);
  await page.goto("/events");
  await expect(page).toHaveURL(/\/events\/all$/, LOADED);
  await expect(page.getByText("There are no events yet.")).toBeVisible();
  await page.getByLabel("Name for the new event").fill("First of all");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/events\/9$/);
  expect(held.sent).toEqual([["POST", "/api/events", { name: "First of all", isActive: true }]]);
  expect(errors).toEqual([]);
});

test("Duplicate makes a copy of the event and opens its Details to rename it", async ({ page }) => {
  const held = await answer(page);
  await page.goto("/events/all");
  await rows(page).filter({ hasText: "Spring Series" }).click(LOADED);
  await button(chosen(page), "Duplicate").click();
  await expect(page).toHaveURL(/\/events\/9$/);
  await expect(page.getByLabel("Event name")).toHaveValue("Spring Series (copy)");
  expect(held.sent).toEqual([["POST", "/api/events/4/duplicate", {}]]);
});

test("the active event deletes once asked, saying what goes with it, though not while the timing runs", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  const sockets = await feedSockets(page, controlFrame(controlStatus()));
  await page.goto("/events/all");
  const panel = chosen(page);
  await expect(button(panel, "Delete")).toBeDisabled(LOADED);
  await expect(button(panel, "Delete")).toHaveAttribute("title", "Stop the timing before deleting the active event");

  sockets.send(buildFeedFrame());
  await button(panel, "Delete").click();
  await expect(panel).toContainText("Delete Winter Open? Its 38 races go with it. It's the active event, so no event will be active until you make one active.");
  expect(held.sent).toEqual([]);
  await button(panel, "Delete").click();
  await expect(rows(page)).toHaveCount(3);
  await expect(panel).toContainText("No event is active.");
  expect(held.sent).toEqual([["DELETE", "/api/events/1", null]]);
  expect(errors).toEqual([]);
});
