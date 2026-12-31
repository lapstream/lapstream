// The Events page's Entrants view: entering pilots through the Add pilots panel, ticking what they fly in, and taking one
// out. The entrants' route is answered here by a list held in the test, so nothing is saved.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const EVENT = { id: 1, name: "Club night", isActive: 0, createdAt: "2026-12-01" };
const NAMES = ["Kestrel", "Volt", "Hexed", "Mako", "Pixel", "Sprocket", "Rook", "Blink", "Tango", "Ozone", "Drift", "Comet"];

// Opens the view on an event whose first `count` pilots are entered, everybody in the first discipline and the first
// having raced; `late` is whether the line-ups are fixed by now. Returns the list as it stands and the changes sent.
async function openEntrants(page, { count = 4, disciplines = [{ key: "out", name: null }], late = false } = {}) {
  const pilots = NAMES.map((name, idx) => ({ id: idx + 1, name, nickname: null, teamName: idx % 2 ? "Night Owls" : null }));
  const held = { pilots, sent: [], disciplines, entrants: pilots.slice(0, count).map(({ id }, idx) => ({ pilotId: id, disciplines: ["out"], class: null, raced: idx === 0 })) };
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => reply(route, [EVENT]));
  await page.route("**/api/pilots", (route) => reply(route, held.pilots));
  await page.route("**/api/events/1/entrants", (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      held.sent.push(body);
      held.entrants = held.entrants.filter(({ pilotId }) => !body.remove?.includes(pilotId));
      (body.enter ?? []).forEach(({ pilotId, name, disciplines: flown = ["out"], place }) => {
        if (name) held.pilots = [...held.pilots, { id: held.pilots.length + 1, name, nickname: null }];
        held.entrants.splice(place ?? held.entrants.length, 0, { pilotId: pilotId ?? held.pilots.length, disciplines: flown, class: null, raced: false, toPlace: late });
      });
      (body.change ?? []).forEach(({ pilotId, disciplines: flown }) => Object.assign(held.entrants.find((entrant) => entrant.pilotId === pilotId), { disciplines: flown }));
    }
    return reply(route, { disciplines, classes: [], entrants: held.entrants });
  });
  await page.goto("/events/1/entrants");
  await expect(page.getByRole("button", { name: "Add pilots" })).toBeVisible({ timeout: 15_000 });
  return held;
}

const namesIn = (page) => page.getByRole("table", { name: "Entrants" }).locator("tbody tr td:nth-child(2)").allTextContents();
const panelOf = (page) => page.getByRole("dialog", { name: "Add pilots" });

test("pilots are found, picked and added from the keyboard, one of them new, and Undo takes them out again", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await openEntrants(page);
  await page.getByRole("button", { name: "Add pilots" }).click();
  const find = panelOf(page).getByLabel("Find a pilot, or type a new name");
  await expect(find).toBeFocused();
  await expect(panelOf(page).getByLabel("Volt", { exact: true })).toBeDisabled();
  await expect(panelOf(page).getByRole("group", { name: "They will fly in" })).toHaveCount(0);
  await page.keyboard.type("dri");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Newcomer");
  await shoot(page, "events/entrants-new-name");
  await page.keyboard.press("Enter");
  await expect(panelOf(page).getByText("2 picked")).toBeVisible();
  await expect(find).toHaveValue("");
  await page.keyboard.press("Enter");

  await expect(panelOf(page)).toHaveCount(0);
  await expect.poll(() => namesIn(page)).toEqual(["Kestrel", "Volt", "Hexed", "Mako", "Drift", "Newcomer"]);
  expect(held.sent).toEqual([{ enter: [{ pilotId: 11 }, { name: "Newcomer" }] }]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => namesIn(page)).toEqual(["Kestrel", "Volt", "Hexed", "Mako"]);
  expect(errors).toEqual([]);
});

test("a pilot is taken out and put back in their place, but not one who has raced", async ({ page }) => {
  await openEntrants(page);
  await expect(page.getByRole("row", { name: /Kestrel/ })).toContainText("Raced");
  await expect(page.getByRole("button", { name: "Take Kestrel out" })).toHaveCount(0);
  await page.getByRole("button", { name: "Take Volt out" }).click();
  await expect.poll(() => namesIn(page)).toEqual(["Kestrel", "Hexed", "Mako"]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => namesIn(page)).toEqual(["Kestrel", "Volt", "Hexed", "Mako"]);
});

test("with several disciplines, each has a column of ticks and the panel asks which they will fly in", async ({ page }) => {
  const held = await openEntrants(page, { disciplines: [{ key: "out", name: "Tinywhoop" }, { key: "d2", name: "5-inch" }] });
  await page.getByLabel("Volt flies 5-inch").check();
  await expect.poll(() => held.sent.at(-1)).toEqual({ change: [{ pilotId: 2, disciplines: ["out", "d2"] }] });
  await page.getByLabel("Hexed flies Tinywhoop").click();
  await expect(page.getByText("Hexed has to fly in something")).toBeVisible();
  await expect(page.getByLabel("Hexed flies Tinywhoop")).toBeChecked();

  await page.getByRole("button", { name: "Add pilots" }).click();
  await panelOf(page).getByLabel("Rook").check();
  await panelOf(page).getByLabel("Tango").check();
  const add = panelOf(page).getByRole("button", { name: "Add 2 pilots" });
  await expect(add).toBeDisabled();
  await panelOf(page).getByLabel("5-inch").check();
  await shoot(page, "events/entrants-disciplines");
  await add.click();
  await expect.poll(() => held.sent.at(-1)).toEqual({ enter: [{ pilotId: 7, disciplines: ["d2"] }, { pilotId: 9, disciplines: ["d2"] }] });
  await page.getByLabel("Show").selectOption("d2");
  await expect.poll(() => namesIn(page)).toEqual(["Volt", "Rook", "Tango"]);
  await shoot(page, "events/entrants-shown");
});

test("a pilot entered once racing has started is said to need a line-up", async ({ page }) => {
  await openEntrants(page, { late: true });
  await page.getByRole("button", { name: "Add pilots" }).click();
  await page.keyboard.type("rook");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/Rook is entered\. .*place them in a line-up on the Format page/)).toBeVisible();
});
