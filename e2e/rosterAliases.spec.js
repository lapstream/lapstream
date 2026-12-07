// The Roster's Aliases view: a name from the timing feed that matched no pilot, given a new pilot
// from its own row. The routes are answered here, not by the dev server, so nothing is written to
// the database it runs on; the saves are caught and checked instead. Writes a PNG to
// .screenshots/roster/.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

const ALIAS = { id: 7, rawNickname: "SuPeRNoVa", needsReview: 1, matchedBy: "none", confidence: 0, eventName: "Spring Cup", updatedAt: "2026-03-01T10:00:00Z" };
const NEW_PILOT_ID = 51;

// Answers the view's reads, and returns the pilot created and the alias saves it makes.
async function answer(page) {
  const saves = { pilots: [], aliases: [] };
  await page.route("**/api/pilot-aliases*", (route) => route.fulfill({ json: { data: [ALIAS], error: null } }));
  await page.route(`**/api/pilot-aliases/${ALIAS.id}`, (route) => {
    saves.aliases.push(route.request().postDataJSON());
    route.fulfill({ json: { data: { ...ALIAS, needsReview: 0 }, error: null } });
  });
  await page.route("**/api/pilots", (route) => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { data: [], error: null } });
    saves.pilots.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { id: NEW_PILOT_ID, ...saves.pilots.at(-1) }, error: null } });
  });
  return saves;
}

test.beforeEach(({ page }) => signInAsAdmin(page));

test("Create & assign opens under its alias, starts from the feed's name, and assigns the new pilot", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const saves = await answer(page);
  await page.goto("/roster/aliases");
  const row = page.getByRole("row", { name: /SuPeRNoVa/ });
  await row.getByRole("button", { name: "Create & assign" }).click();

  const form = page.locator("form", { has: page.getByLabel("Full name") });
  await expect(form.getByLabel("Nickname")).toHaveValue("SuPeRNoVa");
  const create = form.getByRole("button", { name: "Create and assign" });
  await expect(create).toBeDisabled();
  await form.getByLabel("Full name").fill("Sam Nova");
  await shoot(page, "roster/aliases-create");
  await create.click();

  await expect.poll(() => saves.aliases.length).toBe(1);
  expect(saves.pilots).toEqual([{ name: "Sam Nova", nickname: "SuPeRNoVa" }]);
  expect(saves.aliases[0]).toMatchObject({ pilotId: NEW_PILOT_ID, needsReview: false });
  await expect(form).toHaveCount(0);
  expect(errors).toEqual([]);
});
