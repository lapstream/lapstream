// Saving a track: nothing is until it is asked for, and then over the track or as another (docs/design/track-page.md, 19).
// The track's routes are answered by trackPage.js. Each test writes a PNG to .screenshots/track-saving/.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");
const { saveButton, serveTrack, withTrack } = require("./fixtures/trackPage");

const EVENT = { id: 7, name: "Winter Open", isActive: 1 };
const LATER = { id: 8, name: "Spring Open", isActive: 0 };
const gate = (id, at, orientation) => ({ id, kind: "gate", name: "", at, orientation, high: 1, raised: 0 });
const DRAWN = {
  course: ["a", "b", "c"].map((obstacle) => ({ obstacle, level: 1, flown: "through" })),
  obstacles: [gate("a", [0.5, 0.8], 180), gate("b", [0.2, 0.3], 270), gate("c", [0.8, 0.3], 90)],
  aspect: 1.6,
};
const FLOWN = { ...DRAWN, events: [withTrack(EVENT, { lastRaceAt: "2026-11-14T12:00:00.000Z" }), withTrack({ id: 5, name: "Club day", isActive: 0 }, { lastRaceAt: "2026-11-08T12:00:00.000Z" })] };

const map = (page) => page.locator("svg.touch-none");
const question = (page) => page.getByRole("dialog");
const title = (page) => page.getByRole("heading", { level: 1 });
const newName = (page) => question(page).getByLabel("Name for the new track");
const nav = (page) => page.getByRole("navigation", { name: "Pages" }).first();

// Puts a gate on the map, `across` and `down` as fractions of it, which is a change to save.
async function addGate(page, [across, down] = [0.5, 0.5]) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Gate", exact: true }).first().click();
  const { width, height } = await map(page).boundingBox();
  await map(page).click({ position: { x: across * width, y: down * height } });
}

// Opens `track` at `address` and changes it.
async function change(page, track, address = "/track") {
  const state = await serveTrack(page, track, [EVENT, LATER]);
  await page.goto(address);
  await expect(title(page)).toHaveText("Club field", { timeout: 15_000 });
  await addGate(page);
  return state;
}

test.beforeEach(({ page }) => signInAsAdmin(page));

test("a track nobody has raced on is saved over without a warning, and only when asked", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const state = await serveTrack(page, DRAWN, [EVENT, LATER]);
  await page.goto("/track");
  await expect(page.getByText("3 obstacles · Saved")).toBeVisible({ timeout: 15_000 });
  await expect(saveButton(page)).toBeDisabled();

  await addGate(page);
  await expect(page.getByText("4 obstacles · Changes not saved yet")).toBeVisible();
  await saveButton(page).click();
  await expect(question(page)).not.toContainText("Flown at");
  await expect(question(page).getByRole("button", { name: "Save", exact: true }), "what Enter does").toBeFocused();
  expect(state.saves, "nothing until it is answered").toEqual([]);
  await page.keyboard.press("Enter");
  await expect(page.getByText("4 obstacles · Saved")).toBeVisible();
  expect(state.saves.map(({ obstacles }) => obstacles.length)).toEqual([4]);
  expect(state.made).toEqual([]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("3 obstacles · Changes not saved yet"), "Undo goes back past a save").toBeVisible();
  expect(errors).toEqual([]);
});

test("a track raced on says what saving over it does, and is kept by saving as another", async ({ page }) => {
  const state = await change(page, FLOWN);
  await saveButton(page).click();
  await expect(question(page)).toContainText("Flown at 2 events. If you overwrite it, they will show the changed track too.");
  await expect(newName(page), "the one that loses nothing").toBeFocused();
  await expect(newName(page)).toHaveValue("Club field (2)");
  const useIt = question(page).getByLabel("Use the new track at Winter Open");
  await expect(useIt).not.toBeChecked();
  await shoot(page, "track-saving/raced-on");

  await question(page).getByRole("button", { name: "Save as" }).click();
  await expect(page, "the event's track is the old one, so the page goes with the new").toHaveURL(/\/track\?track=4$/);
  await expect(title(page)).toHaveText("Club field (2)");
  await expect(page.getByText("Winter Open still uses Club field.")).toBeVisible();
  expect(state.saves).toEqual([]);
  expect(state.made.map(({ name, from, useAt, obstacles }) => [name, from, useAt, obstacles.length])).toEqual([["Club field (2)", 3, [], 4]]);
  await expect(page.getByRole("button", { name: "Undo" }), "the drawing wasn't read again").toBeEnabled();
  await page.reload();
  await expect(title(page)).toHaveText("Club field (2)");
  await expect(page.getByText("4 obstacles · Saved")).toBeVisible();
});

test("the event takes up the new track when that is ticked", async ({ page }) => {
  const state = await change(page, FLOWN);
  await saveButton(page).click();
  await question(page).getByLabel("Use the new track at Winter Open").check();
  await newName(page).fill("Club field, shorter");
  await newName(page).press("Enter");
  await expect(title(page)).toHaveText("Club field, shorter");
  await expect(page).toHaveURL(/\/track$/);
  await expect(page.getByText("Winter Open's track")).toBeVisible();
  expect(state.made.map(({ name, useAt }) => [name, useAt])).toEqual([["Club field, shorter", [EVENT.id]]]);
});

test("leaving with changes asks first, and the Lights tab is no leaving", async ({ page }) => {
  const state = await change(page, FLOWN);
  await page.getByRole("link", { name: "Lights", exact: true }).click();
  await expect(page).toHaveURL(/\/track\/lights$/);
  await page.getByRole("link", { name: "Layout", exact: true }).click();
  await expect(page.getByText("4 obstacles · Changes not saved yet")).toBeVisible();

  await nav(page).getByRole("link", { name: "Timing" }).click();
  await expect(question(page)).toContainText("Save your changes before you go?");
  await shoot(page, "track-saving/leaving");
  await question(page).getByRole("button", { name: "Close" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/track$/);
  await expect(page.getByText("4 obstacles · Changes not saved yet")).toBeVisible();

  await nav(page).getByRole("link", { name: "Timing" }).click();
  await question(page).getByRole("button", { name: "Leave without saving" }).click();
  await expect(page).toHaveURL(/\/timing$/);
  expect([...state.saves, ...state.made]).toEqual([]);
  await nav(page).getByRole("link", { name: "Track", exact: true }).click();
  await expect(page.getByText("3 obstacles · Saved"), "as it was").toBeVisible();
});

test("saved on the way out, Back goes on to where it was going", async ({ page }) => {
  const state = await serveTrack(page, DRAWN, [EVENT, LATER]);
  await page.goto("/timing");
  await nav(page).getByRole("link", { name: "Track", exact: true }).click({ timeout: 15_000 });
  await expect(title(page)).toHaveText("Club field");
  await addGate(page);
  await page.goBack();
  await question(page).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/timing$/);
  expect(state.saves).toHaveLength(1);
});

test("a save that is refused says why and loses nothing", async ({ page }) => {
  await change(page, DRAWN);
  await page.route("**/api/tracks", (route) => (route.request().method() === "POST" ? route.fulfill({ status: 409, json: { data: null, error: { message: "There is already a track called Hall eight", code: "DUPLICATE" } } }) : route.fallback()));
  await saveButton(page).click();
  await newName(page).fill("Hall eight");
  await question(page).getByRole("button", { name: "Save as" }).click();
  await expect(page.getByText("There is already a track called Hall eight")).toBeVisible();
  await expect(newName(page)).toHaveValue("Hall eight");
  await question(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("4 obstacles · Changes not saved yet")).toBeVisible();
});

test("a new track needs a name, and one drawn for an event is then that event's", async ({ page }) => {
  const state = await serveTrack(page, DRAWN, [EVENT, LATER]);
  await page.goto("/track/new");
  await expect(title(page)).toHaveText("New track", { timeout: 15_000 });
  await expect(saveButton(page), "with nothing drawn").toBeDisabled();
  await nav(page).getByRole("link", { name: "Timing" }).click();
  await expect(page, "nor anything to lose").toHaveURL(/\/timing$/);

  await page.goto("/track/new?event=8");
  await addGate(page);
  await saveButton(page).click();
  await expect(question(page)).toContainText("Spring Open will use this track");
  await expect(newName(page)).toHaveValue("Spring Open");
  await shoot(page, "track-saving/new");
  await newName(page).fill("");
  await expect(question(page).getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await newName(page).fill("Show field");
  await newName(page).press("Enter");
  await expect(title(page)).toHaveText("Show field");
  await expect(page).toHaveURL(/\/track\?event=8$/);
  expect(state.made.map(({ name, useAt, from }) => [name, useAt, from])).toEqual([["Show field", [8], undefined]]);
});
