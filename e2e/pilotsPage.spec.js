// The Roster's pilot dialog: a pilot's "say it as", how the commentary voice says their name
// (docs/design/speech-feed.md), the class they usually fly in and their categories (docs/ideas/entrants.md); and the
// Roster's Categories tab. The routes are answered here, not by the dev server, so nothing is written to the database it runs
// on; what is sent is caught and checked instead.
// Writes a PNG to .screenshots/pilots/.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

const PILOT = { id: 41, name: "SuPeRNoVa", nickname: null, code: "HYP", teamId: null, spokenName: null };

// Answers the page's pilot, team, alias and category routes, and returns the bodies of the saves it makes.
async function answer(page, { pilots = [PILOT], categories = [] } = {}) {
  const saves = [];
  await page.route("**/api/pilots", (route) => route.fulfill({ json: { data: pilots, error: null } }));
  await page.route("**/api/categories", (route) => route.fulfill({ json: { data: categories, error: null } }));
  await page.route(`**/api/pilots/${PILOT.id}`, (route) => {
    saves.push(route.request().postDataJSON());
    route.fulfill({ json: { data: { ...PILOT, ...saves.at(-1) }, error: null } });
  });
  await page.route("**/api/teams", (route) => route.fulfill({ json: { data: [], error: null } }));
  await page.route("**/api/class-names", (route) => route.fulfill({ json: { data: ["Pro", "Sport"], error: null } }));
  await page.route("**/api/pilot-aliases*", (route) => route.fulfill({ json: { data: [], error: null } }));
  return saves;
}

test.beforeEach(({ page }) => signInAsAdmin(page));

test("a pilot's \"say it as\" and usual class are typed in their dialog and saved with them", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saves = await answer(page);
  await page.goto("/roster");
  await page.getByRole("button", { name: /SuPeRNoVa/ }).click();
  const sayAs = page.getByLabel("Say it as");
  await expect(sayAs).toHaveValue("");
  await sayAs.fill("Super Nova");
  await page.getByLabel("Usual class").fill("Sport");
  await expect(page.locator("#class-names option")).toHaveCount(2);
  await shoot(page, "pilots/say-it-as");
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ name: "SuPeRNoVa", spokenName: "Super Nova", usualClass: "Sport" });
  expect(errors).toEqual([]);
});

test("a pilot is ticked into a category in their dialog, and into one made there, which Save sends though Add wasn't pressed", async ({ page }) => {
  const saves = await answer(page, { categories: [{ id: 3, name: "Club Members", pilotIds: [] }, { id: 4, name: "Over 40", pilotIds: [PILOT.id] }] });
  await page.goto("/roster");
  await page.getByRole("button", { name: /SuPeRNoVa/ }).click();
  const group = page.getByRole("group", { name: "Categories" });
  await expect(group.getByLabel("Over 40")).toBeChecked();
  await group.getByLabel("Club Members").check();
  await group.getByLabel("Over 40").uncheck();
  await group.getByLabel("New category").fill("Marshal");
  await group.getByRole("button", { name: "Add" }).click();
  await expect(group.getByLabel("Marshal")).toBeChecked();
  await group.getByLabel("New category").fill("Beginner");
  await shoot(page, "pilots/categories");
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].categories).toEqual([3, "Marshal", "Beginner"]);
});

// The Categories tab on a list of categories held here, changed as the server would. Returns it and the changes sent.
async function openCategories(page, categories) {
  const pilots = ["Kestrel", "Volt", "Hexed"].map((name, i) => ({ id: i + 1, name, nickname: null, teamName: null }));
  await answer(page, { pilots });
  const held = { categories, sent: [] };
  await page.route(/\/api\/categories(\/\d+)?$/, (route) => {
    const request = route.request();
    const id = Number(new URL(request.url()).pathname.split("/")[3]);
    const body = request.postDataJSON();
    if (request.method() !== "GET") held.sent.push([request.method(), id || null, body]);
    if (request.method() === "POST") held.categories = [...held.categories, { id: 9, pilotIds: [], ...body }];
    if (request.method() === "DELETE") held.categories = held.categories.filter((category) => category.id !== id);
    if (request.method() === "PATCH") {
      const change = ({ name, pilotIds }) => ({ id, name: body.name ?? name, pilotIds: [...pilotIds.filter((p) => !body.remove?.includes(p)), ...(body.add ?? [])] });
      held.categories = held.categories.map((category) => (category.id === id ? change(category) : category));
    }
    return route.fulfill({ json: { data: held.categories, error: null } });
  });
  await page.goto("/roster/categories");
  await expect(page.getByRole("button", { name: "Add a category" })).toBeVisible({ timeout: 15_000 });
  return held;
}
const listedPilots = (page) => page.getByRole("table", { name: "Pilots and their categories" }).locator("tbody tr td:first-child").allTextContents();

test("a category is added and named on the Categories tab, pilots are ticked into it, and it finds them", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await openCategories(page, []);
  await expect(page.getByText("There are no categories yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add a category" }).click();
  await expect(page.getByLabel("Name of New category")).toBeFocused();
  await page.keyboard.type("Club Members");
  await page.keyboard.press("Enter");
  await page.getByLabel("Hexed is in Club Members").check();
  await page.getByLabel("Volt is in Club Members").check();
  await expect.poll(() => held.sent.slice(-2)).toEqual([["PATCH", 9, { add: [3] }], ["PATCH", 9, { add: [2] }]]);
  await shoot(page, "roster/categories");

  await page.getByLabel("Show").selectOption({ label: "Club Members (2)" });
  await expect.poll(() => listedPilots(page)).toEqual(["Hexed", "Volt"]);
  await page.getByLabel("Show").selectOption({ label: "In no category (1)" });
  await expect.poll(() => listedPilots(page)).toEqual(["Kestrel"]);
  expect(errors).toEqual([]);
});

test("a removed category can be put back, with the pilots who were in it", async ({ page }) => {
  const over40 = { id: 4, name: "Over 40", pilotIds: [2] };
  const held = await openCategories(page, [over40]);
  await page.getByRole("button", { name: "Remove Over 40" }).click();
  await expect(page.getByText("There are no categories yet.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByLabel("Volt is in Over 40")).toBeChecked();
  expect(held.sent.at(-1)).toEqual(["POST", null, over40]);
});
