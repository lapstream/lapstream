// Trying a format at two turnouts on the Format page: where it is offered, changing a number, and a dry run of one. The
// comparison is given here, as the server's own tests cover working it out (http.turnouts.test.js).
const { test, expect } = require("@playwright/test");
const { enteredWith, formatView } = require("./fixtures/formatView");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const EVENT = { id: 1, name: "Winter Open", isActive: 1 };

const turnout = (field, rest) => ({ field, races: field * 2, done: true, empty: 0, emptyLineups: [], checks: [], ...rest });

// The page on an event with these pilots, and the queries it sends for comparisons and dry runs.
async function openWith(page, pilotIds) {
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  const asked = { turnouts: [], dryRuns: [] };
  const queryOf = (route) => Object.fromEntries(new URL(route.request().url()).searchParams);
  await signInAsAdmin(page);
  await page.route("**/api/pilots", (route) => reply(route, []));
  await page.route("**/api/events/active", (route) => reply(route, EVENT));
  await page.route("**/api/events/1/format", (route) => reply(route, formatView({ entered: enteredWith(pilotIds) })));
  await page.route("**/api/events/1/format/turnouts*", (route) => {
    const query = queryOf(route);
    asked.turnouts.push(query);
    if (Number(query.largest) > 256) return route.fulfill({ status: 400, json: { data: null, error: { code: "BAD_DRY_RUN", message: "Too many pilots." } } });
    return reply(route, {
      smallest: turnout(Number(query.smallest ?? 8), { empty: 2, emptyLineups: [{ node: "bracket", count: 2, text: "Bracket: nobody flies in Race 5 and Race 7." }] }),
      largest: turnout(Number(query.largest ?? 24), { checks: [{ code: "leak", level: "bad", node: null, text: "Three pilots go nowhere.", more: 0 }] }),
      both: { emptyLineups: [], checks: [] },
      openRounds: 3,
    });
  });
  await page.route("**/api/events/1/format/dry-run*", (route) => {
    asked.dryRuns.push(queryOf(route));
    return reply(route, { ...formatView({ entered: enteredWith([-1]) }), dryRun: { races: 0, lastRace: null, nextRound: null, done: false, rounds: 3, field: 10, results: {} } });
  });
  await page.goto("/format/preview");
  return asked;
}

test("two turnouts are tried where nobody is entered, and either can be dry run", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const asked = await openWith(page, []);
  await page.getByRole("button", { name: "Try two turnouts" }).click();
  await expect(page.getByText("Bracket: nobody flies in Race 5 and Race 7.")).toBeVisible();
  await expect(page.getByText("Three pilots go nowhere.")).toBeVisible();
  await shoot(page, "format-turnouts");

  const smallest = page.getByRole("spinbutton", { name: "Smallest turnout" });
  await smallest.fill("10");
  await smallest.press("Enter");
  await expect(page.getByRole("heading", { name: "Only with 10 pilots" })).toBeVisible();
  expect(asked.turnouts.at(-1)).toEqual({ smallest: "10", largest: "24" });

  // A number the server refuses goes back to what it was.
  const largest = page.getByRole("spinbutton", { name: "Largest turnout" });
  await largest.fill("300");
  await largest.press("Enter");
  await expect(page.getByText("Too many pilots.")).toBeVisible();
  await expect(largest).toHaveValue("24");

  await page.getByRole("button", { name: "Dry run with 10 pilots" }).click();
  await expect(page.getByRole("button", { name: "End dry run" })).toBeVisible();
  expect(asked.dryRuns).toEqual([{ races: "0", rounds: "3", field: "10" }]);
  await expect(smallest).toHaveValue("10");
  expect(errors.filter((text) => !/400/.test(text))).toEqual([]);
});

test("an event with pilots entered is checked with them, and isn't offered two turnouts", async ({ page }) => {
  await openWith(page, [1, 2]);
  await expect(page.getByText("Checks pass")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try two turnouts" })).toBeHidden();
});
