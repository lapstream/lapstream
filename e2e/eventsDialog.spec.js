// The Events page's edit dialog: the "say it as" fields fit, and save with the event; and
// Duplicate opens the copy's settings. The save and the copy are answered in the test, never sent.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { shoot } = require("./fixtures/shoot");

const EVENT = { id: 1, name: "BDRA Champs", spokenName: "B D R A Champs", organiser: "BDRA", location: "Buckminster", spokenOrganiser: null, spokenLocation: null, isActive: 1, scoringLaps: 3, trackPoints: 0, createdAt: "2026-10-31" };

test("an event's say-it-as words show, fit on the row and save", async ({ page }) => {
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [EVENT], error: null } }));
  let saved = null;
  await page.route("**/api/events/1", async (route) => {
    if (route.request().method() === "PUT") saved = route.request().postDataJSON();
    await route.fulfill({ json: { data: EVENT, error: null } });
  });
  await page.goto("/events");
  await page.getByRole("button", { name: /edit/i }).first().click();

  const name = page.getByLabel("Say the name as");
  const organiser = page.getByLabel("Say the organiser as");
  const location = page.getByLabel("Say the location as");
  await expect(name).toHaveValue("B D R A Champs");
  await organiser.fill("B D R A");
  await location.fill("Buck Minster");

  const boxes = await Promise.all([name, organiser, location].map((input) => input.boundingBox()));
  expect(new Set(boxes.map((box) => box.y)).size, "one row").toBe(1);
  boxes.forEach((box) => expect(box.width).toBeGreaterThan(120));
  await shoot(page, "events/edit-dialog");

  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saved).toMatchObject({ spokenName: "B D R A Champs", spokenOrganiser: "B D R A", spokenLocation: "Buck Minster" });
});

test("Duplicate makes a copy of the event and opens its settings to rename it", async ({ page }) => {
  await signInAsAdmin(page);
  const copy = { ...EVENT, id: 2, name: "BDRA Champs (copy)", isActive: 0 };
  let duplicated = false;
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: duplicated ? [EVENT, copy] : [EVENT], error: null } }));
  await page.route("**/api/events/1/duplicate", async (route) => {
    duplicated = route.request().method() === "POST";
    await route.fulfill({ json: { data: copy, error: null } });
  });
  await page.goto("/events");
  await page.getByRole("button", { name: "Duplicate" }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("#2");
  await expect(dialog.getByRole("textbox").first()).toHaveValue("BDRA Champs (copy)");
  await expect(page.getByRole("button", { name: "Duplicate" })).toHaveCount(2, { timeout: 5000 });
});
