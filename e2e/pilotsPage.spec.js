// The Roster's pilot dialog: a pilot's "say it as", how the commentary voice says their name
// (docs/design/speech-feed.md), and the class they usually fly in (docs/ideas/entrants.md). The pilot routes are answered here, not by the dev server,
// so nothing is written to the database it runs on; the save is caught and checked instead.
// Writes a PNG to .screenshots/pilots/.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");

const PILOT = { id: 41, name: "SuPeRNoVa", nickname: null, code: "HYP", teamId: null, spokenName: null };

// Answers the page's pilot, team and alias routes, and returns the bodies of the saves it makes.
async function answer(page) {
  const saves = [];
  await page.route("**/api/pilots", (route) => route.fulfill({ json: { data: [PILOT], error: null } }));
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
