// Scoring flown races again (docs/design/scoring-again.md): a save that changes the rules of races
// already flown lists those that would come out differently, to score again or leave. The server's
// answers are made up here; server/tests/scoringAgain.test.js works them out.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const EVENT = { id: 1, name: "BDRA Champs", isActive: 1, scoringLaps: 3, channelsMhz: null, minLapSeconds: 10, countdown: "random" };
const WAS = { laps: null, timeLimitMs: 120_000, windowMs: 30_000, minLapMs: 10_000 };
const NOW = { ...WAS, minLapMs: 7_000 };
const figures = (laps, position) => ({ laps, position, totalTimeMs: 100_000, bestLapMs: 12_000 });
const race = (heatId, name) => ({
  heatId,
  name,
  group: "quali",
  rules: WAS,
  pilots: [
    { pilotId: 7, before: figures(6, 3), after: figures(12, 1) },
    { pilotId: 8, before: figures(9, 1), after: figures(9, 2) },
    { pilotId: 9, before: figures(8, 2), after: figures(8, 3) },
  ],
});
const MOVES = [
  { pilotId: 7, from: 5, to: 1 },
  { pilotId: 8, from: 1, to: 2 },
];
const answerWith = (moves) => ({ races: [race(11, "R1 H1"), race(14, "R2 H1")], same: 3, groups: [{ id: "quali", title: "Qualifying", rules: NOW, moves }], names: { 7: "Vortex", 8: "Ghost", 9: "Blade" } });

// The Events page with every save answered as changing Qualifying's rules, and the list as `found`
// answers it for the races ticked (null for all). Answers what was asked to be scored again.
async function openEvent(page, found) {
  await signInAsAdmin(page);
  let event = { ...EVENT };
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [event], error: null } }));
  await page.route("**/api/events/1", (route) => {
    event = { ...event, ...route.request().postDataJSON() };
    return route.fulfill({ json: { data: { ...event, rulesChanged: ["quali"] }, error: null } });
  });
  const scored = [];
  await page.route("**/api/events/1/scoring-again**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { data: found(new URL(route.request().url()).searchParams.get("races")), error: null } });
    scored.push(route.request().postDataJSON());
    return route.fulfill({ json: { data: { scored: scored.at(-1).races.length }, error: null } });
  });
  await page.goto("/events/1");
  await page.getByLabel("Minimum lap").fill("7", { timeout: 15_000 });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Event updated")).toBeVisible();
  return scored;
}

test("saving a new minimum lap lists the flown races it would change, and scores those ticked again", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const scored = await openEvent(page, (races) => answerWith(races === "14" ? MOVES.slice(1) : MOVES));
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Races already flown" })).toBeVisible();
  const rows = dialog.getByRole("listitem").filter({ has: page.getByRole("checkbox") });
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Minimum lap 10 s → 7 s");
  await expect(rows.first()).toContainText("Vortex 6 → 12 laps, 3rd → 1st");
  await expect(dialog).toContainText("Places in Qualifying: Vortex 5th → 1st, Ghost 1st → 2nd");
  await expect(dialog).toContainText("3 other races were scored with the old settings");
  await shoot(page, "events/score-again");

  await dialog.getByRole("checkbox", { name: "R1 H1" }).uncheck();
  await expect(dialog).toContainText("Places in Qualifying: Ghost 1st → 2nd");
  await dialog.getByRole("button", { name: "Score these again" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Scored 1 race again")).toBeVisible();
  expect(scored).toEqual([{ races: [14] }]);
  expect(errors).toEqual([]);
});

test("leaving the races as they are scores none of them", async ({ page }) => {
  const scored = await openEvent(page, () => answerWith(MOVES));
  await page.getByRole("dialog").getByRole("button", { name: "Leave them as they are" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(scored).toEqual([]);
});
