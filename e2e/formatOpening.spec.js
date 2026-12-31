// Opening the format of an event that isn't the active one: from the menu on the event's name, and what then says which
// event the races use. The formats are answered here, as their evaluation is the server's.
const { test, expect } = require("@playwright/test");
const { formatView } = require("./fixtures/formatView");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const EVENTS = [
  { id: 1, name: "Winter Open", isActive: 1, hasFormat: true, createdAt: "2026-03-01 10:00:00" },
  { id: 2, name: "Spring Series", isActive: 0, hasFormat: true, createdAt: "2026-02-01 10:00:00" },
  { id: 3, name: "Whoop Night", isActive: 0, hasFormat: false, createdAt: "2026-01-01 10:00:00" },
];

// A format of one session, named after the event, with a race that counts nowhere, which is settled on Race control.
const viewOf = ({ id, name }) =>
  formatView({
    eventId: id,
    note: `Built for ${name}`,
    graph: { nodes: {}, frames: [{ id: "f1", nodes: [] }] },
    sessions: [{ frame: "f1", name: `${name} qualifying`, sessionId: id }],
    evaluation: { checks: [{ level: "warn", code: "leftover", text: "A race counts nowhere.", heatId: 7 }], runningOrder: { slots: [], repeats: [] }, nodes: {} },
  });

test("another event's format opens from the menu, says it isn't the active one, and goes back to it", async ({ page }) => {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  const restored = [];
  await page.route("**/api/pilots", (route) => reply(route, []));
  await page.route("**/api/events", (route) => reply(route, EVENTS));
  await page.route("**/api/events/active", (route) => reply(route, EVENTS[0]));
  for (const event of EVENTS) {
    await page.route(`**/api/events/${event.id}`, (route) => reply(route, event));
    await page.route(`**/api/events/${event.id}/format`, (route) => reply(route, event.hasFormat ? viewOf(event) : null));
    await page.route(`**/api/events/${event.id}/format/versions`, (route) => reply(route, [{ version: 2, note: "Newer" }, { version: 1, note: "Older" }]));
    await page.route(`**/api/events/${event.id}/format/versions/*/restore`, (route) => {
      restored.push(event.name);
      return reply(route, viewOf(event));
    });
  }
  await page.route("**/api/format-presets", (route) => reply(route, []));
  await page.route("**/api/format-templates", (route) => reply(route, []));

  await page.goto("/format/preview");
  const menu = page.getByRole("dialog", { name: "Open a format" });
  await page.getByRole("button", { name: "Winter Open", exact: true }).click();
  await expect(menu.getByRole("link")).toHaveText([/Winter Open.*Active/, /Spring Series.*Feb/, /Whoop Night.*No format yet/]);
  await menu.getByRole("textbox", { name: "Find an event" }).fill("spr");
  await expect(menu.getByRole("link")).toHaveCount(1);
  await shoot(page, "format-menu");
  await menu.getByRole("link", { name: /Spring Series/ }).click();

  await expect(menu).toBeHidden();
  await expect(page.getByRole("button", { name: "Spring Series qualifying" })).toBeVisible();
  await expect(page.getByText("Races and overlays use Winter Open.")).toBeVisible();
  await expect(page.getByText("A race counts nowhere.")).toBeVisible();
  await expect(page.getByRole("link", { name: "A race counts nowhere." })).toHaveCount(0);
  await shoot(page, "format-not-active");

  // The other tab and a reload stay on it, and what is changed there is that event's.
  await page.getByRole("link", { name: "Canvas" }).click();
  await page.reload();
  await expect(page.getByText("Not active", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Version 1/ }).click();
  await page.getByRole("button", { name: "Go back to this" }).click();
  await expect.poll(() => restored).toEqual(["Spring Series"]);

  await page.getByRole("button", { name: "Spring Series", exact: true }).click();
  await menu.getByRole("link", { name: /Whoop Night/ }).click();
  await expect(page.getByRole("heading", { name: "Choose a format to start from" })).toBeVisible();

  await page.getByRole("link", { name: "Go to it" }).click();
  await page.getByRole("link", { name: "Preview" }).click();
  await expect(page.getByRole("button", { name: "Winter Open qualifying" })).toBeVisible();
  await expect(page.getByRole("link", { name: "A race counts nowhere." })).toBeVisible();
  expect(errors).toEqual([]);
});
