// The Events page's Entrants view: entering pilots through the Add pilots panel, ticking what they fly in, and taking one
// out. The entrants' route is answered here by a list held in the test, so nothing is saved.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const EVENT = { id: 1, name: "Club night", isActive: 0, createdAt: "2026-12-01" };
const NAMES = ["Kestrel", "Volt", "Hexed", "Mako", "Pixel", "Sprocket", "Rook", "Blink", "Tango", "Ozone", "Drift", "Comet"];

// Does what the server does with a change to the disciplines, for an event that has "out" and may have "d2".
function changeDisciplines(held, { rename = [], add = [], remove = [] }) {
  rename.forEach(({ key, name }) => (held.disciplines = held.disciplines.map((d) => (d.key === key ? { key, name } : d))));
  add.forEach(({ name, key = `d${held.disciplines.length + 1}`, place = held.disciplines.length, pilotIds = [] }) => {
    held.disciplines = held.disciplines.toSpliced(place, 0, { key, name });
    held.entrants = held.entrants.map((e) => (pilotIds.includes(e.pilotId) ? { ...e, disciplines: [...e.disciplines, key] } : e));
  });
  held.disciplines = held.disciplines.filter(({ key }) => !remove.includes(key));
  if (held.disciplines.length === 1) held.disciplines = [{ ...held.disciplines[0], name: null }];
  held.entrants = held.entrants.map((e) => ({ ...e, disciplines: e.disciplines.filter((key) => !remove.includes(key)) })).filter((e) => e.disciplines.length);
}

// The same for the classes.
function changeClasses(held, { rename = [], add = [], remove = [] }) {
  const inClass = (isIn, name) => (held.entrants = held.entrants.map((e) => (isIn(e) ? { ...e, class: name } : e)));
  rename.forEach(({ name, to }) => {
    held.classes = held.classes.map((other) => (other === name ? to : other));
    inClass((e) => e.class === name, to);
  });
  add.forEach(({ name, place = held.classes.length, pilotIds = [] }) => {
    held.classes = held.classes.toSpliced(place, 0, name);
    inClass((e) => pilotIds.includes(e.pilotId), name);
  });
  held.classes = held.classes.filter((name) => !remove.includes(name));
  inClass((e) => remove.includes(e.class), null);
}

// Opens the view on an event whose first `count` pilots are entered, everybody in the first discipline and the first
// having raced; `late` is whether the line-ups are fixed by now. Returns the list as it stands and the changes sent.
async function openEntrants(page, { count = 4, disciplines = [{ key: "out", name: null }], late = false, categories = [] } = {}) {
  const pilots = NAMES.map((name, idx) => ({ id: idx + 1, name, nickname: null, teamName: idx % 2 ? "Night Owls" : null }));
  const held = { pilots, sent: [], disciplines, classes: [], entrants: pilots.slice(0, count).map(({ id }, idx) => ({ pilotId: id, disciplines: ["out"], class: null, raced: idx === 0 })) };
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => reply(route, [EVENT]));
  await page.route("**/api/pilots", (route) => reply(route, held.pilots));
  await page.route("**/api/categories", (route) => reply(route, categories));
  await page.route("**/api/events/1/entrants", (route) => {
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      held.sent.push(body);
      changeDisciplines(held, body.disciplines ?? {});
      changeClasses(held, body.classes ?? {});
      held.entrants = held.entrants.filter(({ pilotId }) => !body.remove?.includes(pilotId));
      (body.enter ?? []).forEach(({ pilotId, name, disciplines: flown = ["out"], place }) => {
        if (name) held.pilots = [...held.pilots, { id: held.pilots.length + 1, name, nickname: null }];
        held.entrants.splice(place ?? held.entrants.length, 0, { pilotId: pilotId ?? held.pilots.length, disciplines: flown, class: null, raced: false, toPlace: late });
      });
      held.entrants = held.entrants.map((entrant) => ({ ...entrant, ...body.change?.find(({ pilotId }) => pilotId === entrant.pilotId) }));
    }
    return reply(route, { disciplines: held.disciplines, classes: held.classes, entrants: held.entrants });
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

test("a category is entered in one go, leaving out those of it who are entered already", async ({ page }) => {
  const held = await openEntrants(page, { categories: [{ id: 3, name: "Club Members", pilotIds: [2, 6, 9] }] });
  await page.getByRole("button", { name: "Add pilots" }).click();
  await panelOf(page).getByRole("combobox").selectOption({ label: "Club Members" });
  await expect(panelOf(page).getByRole("checkbox")).toHaveCount(3);
  await panelOf(page).getByRole("button", { name: "Tick all shown" }).click();
  await shoot(page, "events/entrants-category");
  await panelOf(page).getByRole("button", { name: "Add 2 pilots" }).click();
  await expect.poll(() => held.sent).toEqual([{ enter: [{ pilotId: 6 }, { pilotId: 9 }] }]);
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
  await page.getByLabel("Show").selectOption({ label: "5-inch (3)" });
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

test("a second discipline is added by naming both, renamed, and removed with a warning and an Undo", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await openEntrants(page);
  const column = page.getByRole("region", { name: "Disciplines" });
  await column.getByRole("button", { name: "Add a discipline" }).click();
  await expect(column.getByLabel("What everyone here is flying")).toBeFocused();
  await page.keyboard.type("Tinywhoop");
  await column.getByLabel("What else is being flown").fill("5-inch");
  await shoot(page, "events/entrants-add-discipline");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Everyone is in Tinywhoop. Tick who flies 5-inch.")).toBeVisible();
  expect(held.sent).toEqual([{ disciplines: { rename: [{ key: "out", name: "Tinywhoop" }], add: [{ name: "5-inch" }] } }]);

  await column.getByLabel("Name of 5-inch").fill("7-inch");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("columnheader", { name: "7-inch" })).toBeVisible();

  await page.getByLabel("Volt flies 7-inch").check();
  await page.getByLabel("Hexed flies 7-inch").check();
  await page.getByLabel("Hexed flies Tinywhoop").uncheck();
  await column.getByRole("button", { name: "Remove 7-inch" }).click();
  await expect(column.getByText("1 pilot is only in 7-inch, and would leave the event.")).toBeVisible();
  await shoot(page, "events/entrants-remove-discipline");
  await column.getByRole("button", { name: "Keep it" }).click();
  await column.getByRole("button", { name: "Remove 7-inch" }).click();
  await column.getByRole("button", { name: "Remove it" }).click();
  await expect.poll(() => namesIn(page)).toEqual(["Kestrel", "Volt", "Mako"]);
  await expect(column.getByText("Everyone is in the same competition.")).toBeVisible();

  await page.getByText("7-inch is removed.").locator("..").getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => namesIn(page)).toEqual(["Kestrel", "Volt", "Hexed", "Mako"]);
  await expect(page.getByLabel("Volt flies 7-inch")).toBeChecked();
  await expect(page.getByLabel("Volt flies Tinywhoop")).toBeChecked();
  await expect(page.getByLabel("Hexed flies Tinywhoop")).not.toBeChecked();

  await column.getByRole("button", { name: "Add a discipline" }).click();
  await expect(column.getByLabel("Name of New discipline")).toBeFocused();
  await page.keyboard.type("Wings");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("columnheader", { name: "Wings" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("an event is split into classes, its pilots given one, and put back to Open by removing them, with an Undo", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openEntrants(page, { count: 6 });
  const column = page.getByRole("region", { name: "Classes" });
  const classOf = (pilot, name) => page.getByRole("group", { name: `${pilot}'s class` }).getByRole("button", { name, exact: true });
  await column.getByRole("button", { name: "Split into classes" }).click();
  await expect(column.getByLabel("First class")).toHaveValue("Pro");
  await column.getByRole("button", { name: "Split" }).click();
  await expect(page.getByText("Now give each pilot a class.")).toBeVisible();

  await classOf("Kestrel", "Pro").click();
  await classOf("Volt", "Sport").dblclick();
  await expect(classOf("Volt", "Sport")).toHaveAttribute("aria-pressed", "true");
  await classOf("Hexed", "Pro").click();
  await expect(classOf("Hexed", "Pro")).toHaveAttribute("aria-pressed", "true");
  await classOf("Hexed", "Pro").click();
  await expect(classOf("Hexed", "Pro")).toHaveAttribute("aria-pressed", "false");
  await page.getByLabel("Show").selectOption({ label: "No class yet (4)" });
  await expect.poll(() => namesIn(page)).toEqual(["Hexed", "Mako", "Pixel", "Sprocket"]);
  await shoot(page, "events/entrants-unclassed");
  await column.getByRole("button", { name: "Put all 4 in Sport" }).click();
  await expect(page.getByText("Nobody here.")).toBeVisible();
  await page.getByLabel("Show").selectOption({ label: "Sport (5)" });

  await column.getByLabel("Name of Sport").fill("Clubman");
  await page.keyboard.press("Enter");
  await expect(classOf("Volt", "Clubman")).toHaveAttribute("aria-pressed", "true");

  await column.getByRole("button", { name: "Add a class" }).click();
  await expect(column.getByLabel("Name of New class")).toBeFocused();
  await page.keyboard.type("Elite");
  await page.keyboard.press("Enter");
  await shoot(page, "events/entrants-classes");
  await column.getByRole("button", { name: "Add a class" }).click();
  // Four are too many to have side by side.
  await expect(page.getByRole("combobox", { name: "Volt's class" })).toHaveValue("Clubman");

  await column.getByRole("button", { name: "Remove New class" }).click();
  await column.getByRole("button", { name: "Remove Elite" }).click();
  await expect(classOf("Volt", "Clubman")).toHaveAttribute("aria-pressed", "true");
  await column.getByRole("button", { name: "Remove Clubman" }).click();
  await expect(column.getByText("Open: everyone races together.")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Class" })).toHaveCount(0);
  await shoot(page, "events/entrants-back-to-open");
  await page.getByText("Clubman is removed. Everyone is back in Open.").locator("..").getByRole("button", { name: "Undo" }).click();
  await expect(classOf("Kestrel", "Pro")).toHaveAttribute("aria-pressed", "true");
  await expect(classOf("Volt", "Clubman")).toHaveAttribute("aria-pressed", "true");
  expect(errors).toEqual([]);
});
