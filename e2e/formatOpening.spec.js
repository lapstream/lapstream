// Opening the format of an event that isn't the active one, from that event's page, and what then says which event the
// races use. The formats are answered here, as their evaluation is the server's.
const { test, expect } = require("@playwright/test");
const { EVENTS, reply, signInWithEvents } = require("./fixtures/formatEvents");
const { formatView } = require("./fixtures/formatView");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

// A format of one session, named after the event, with a race that counts nowhere, which is settled on Race control.
const viewOf = ({ id, name }) =>
  formatView({
    eventId: id,
    note: `Built for ${name}`,
    graph: { nodes: {}, frames: [{ id: "f1", nodes: [] }] },
    sessions: [{ frame: "f1", name: `${name} qualifying`, sessionId: id }],
    evaluation: { checks: [{ level: "warn", code: "leftover", text: "A race counts nowhere.", heatId: 7 }], runningOrder: { slots: [], repeats: [] }, nodes: {} },
  });

test("another event's format opens from that event's page, says it isn't the active one, and goes back to it", async ({ page }) => {
  await signInWithEvents(page);
  const errors = trackConsoleErrors(page);
  const restored = [];
  for (const event of EVENTS) {
    await page.route(`**/api/events/${event.id}/format`, (route) => reply(route, viewOf(event)));
    await page.route(`**/api/events/${event.id}/format/versions`, (route) => reply(route, [{ version: 2, note: "Newer" }, { version: 1, note: "Older" }]));
    await page.route(`**/api/events/${event.id}/format/versions/*/restore`, (route) => {
      restored.push(event.name);
      return reply(route, viewOf(event));
    });
  }

  await page.goto("/format/preview");
  await expect(page.getByRole("heading", { name: "Winter Open", exact: true })).toBeVisible({ timeout: 15_000 });
  await page.goto("/events/2");
  await page.getByTitle("Set out what this event is meant to run").click({ timeout: 15_000 });

  await expect(page).toHaveURL(/\/format\/canvas\?event=2$/);
  await page.getByRole("link", { name: "Preview" }).click();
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

  // The menu keeps to the active event, so choosing this one another is done from here.
  const nav = page.getByRole("navigation", { name: "Pages" }).first();
  await nav.getByRole("button", { name: "Pages under Format" }).click();
  await expect(nav.locator("[data-places] a")).toHaveCount(2);
  await expect(nav.getByRole("link", { name: /^The active event's format/ })).toHaveAttribute("href", "/format");
  await expect(nav.getByRole("link", { name: /^All formats/ })).toHaveAttribute("href", "/format/all");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "Use another format" })).toHaveAttribute("href", "/format/all?event=2");

  await page.getByRole("link", { name: "Go to it" }).click();
  await page.getByRole("link", { name: "Preview" }).click();
  await expect(page.getByRole("button", { name: "Winter Open qualifying" })).toBeVisible();
  await expect(page.getByRole("link", { name: "A race counts nowhere." })).toBeVisible();
  expect(errors).toEqual([]);
});
