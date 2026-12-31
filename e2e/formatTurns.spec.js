// Sessions taking turns on the Format page: ticking one in another's side panel, the order it makes there and on Preview,
// and the check on a pilot who flies twice in a row, which opens the draw. What the order is and what can be ticked are the
// server's (sessionTurns.test.js), so the format is answered here, following the edits sent.
const { test, expect } = require("@playwright/test");
const { enteredWith, formatView } = require("./fixtures/formatView");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const NAMES = { pro: "Pro", sport: "Sport" };
const IDS = Object.keys(NAMES);
const TWICE = "Ash flies Pro R1 H2 and then Sport R1 H1 straight away.";

// The view with Pro and Sport Qualifying, two heats each, in the order `ids`, taking turns `by` round or race, or not (null).
function viewOf({ ids, by }) {
  const heats = by === "race" ? [0, 1].flatMap((li) => ids.map((id) => [id, li])) : ids.flatMap((id) => [0, 1].map((li) => [id, li]));
  const slots = heats.map(([id, li], i) => ({
    id: `${id}:1:${li}`, frame: id, group: id, lineup: li, round: 1, code: `H${li + 1}`, label: "R1", name: `R1 H${li + 1}`, state: i ? "ready" : "next", checks: [],
    inTurns: by && { turn: 1, ...(by === "race" ? { row: "R1", label: `${NAMES[id]} H${li + 1}` } : { row: `${NAMES[id]} R1`, label: `H${li + 1}` }) },
  }));
  const steps = by === "race" ? slots.map((slot) => slot.inTurns.label) : ids.map((id) => `${NAMES[id]} R1`);
  const other = (id) => IDS.find((o) => o !== id);
  const draw = (id) => ({ id: `${id}-draw`, type: "draw", title: `${NAMES[id]} draw`, seeding: "random", lineups: [{ key: "H1", label: "Heat 1", seats: 2 }] });
  const lineup = { seats: [{ pilotId: 1, state: "final", frequencyMhz: 5658 }], locked: false, runnable: true, provisional: false, waitingOn: [], overflow: false, raced: false };
  const nodesOf = (make) => Object.fromEntries(ids.flatMap(make));
  return formatView({
    entered: enteredWith([1]),
    graph: {
      nodes: nodesOf((id) => [[id, { id, type: "rankingGroup", title: `${NAMES[id]} group`, lineups: [] }], [`${id}-draw`, draw(id)]]),
      frames: ids.map((id) => ({ id, nodes: [id, `${id}-draw`], running: { order: "linear", sequence: [id] } })),
    },
    sessions: ids.map((id, i) => ({
      frame: id, sessionId: i + 1, name: `${NAMES[id]} Qualifying`, raceType: "individual", active: Boolean(by) || i === 0, stop: null, pinned: null,
      turns: by && { by, sessions: ids, example: { steps, goesOn: true } },
      turnChoices: [{ session: other(id), name: `${NAMES[other(id)]} Qualifying`, isOn: Boolean(by), why: null }],
    })),
    evaluation: {
      checks: by ? [{ level: "warn", code: "twice-across-turns", node: "sport-draw", slot: "sport:1:0", text: TWICE }] : [],
      runningOrder: { slots, repeats: [], next: slots[0].id },
      nodes: nodesOf((id) => [
        [id, { lineups: [lineup] }],
        [`${id}-draw`, { edits: 0, feeds: [{ out: "H1", group: id, lineup: 0 }], outputs: { H1: { seats: lineup.seats }, rest: { seats: [] } } }],
      ]),
    },
  });
}

test("ticking a session sets the two taking turns, on Preview and in its panel, and a pilot flying twice opens the draw", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const sent = [];
  let now = { ids: IDS, by: null };
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await signInAsAdmin(page);
  await page.route("**/api/events/active", (route) => reply(route, { id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", (route) => reply(route, [{ id: 1, name: "Ash", nickname: null }]));
  await page.route("**/api/events/1/format", (route) => reply(route, viewOf(now)));
  await page.route("**/api/events/1/format/edits", (route) => {
    const { baseVersion, ...edit } = route.request().postDataJSON();
    sent.push(edit);
    now = edit.op === "setTurns" ? { ...now, by: edit.others.length ? edit.by : null } : { ...now, ids: [...now.ids].reverse() };
    return reply(route, { ...viewOf(now), edit: { version: 2 } });
  });

  await page.goto("/format/canvas");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("link", { name: "Preview" }).click();
  const preview = page.locator("main");
  await preview.getByRole("button", { name: "Pro Qualifying" }).click();
  const panel = page.getByRole("complementary");
  await panel.getByRole("checkbox", { name: "Sport Qualifying" }).click();
  await expect(preview.getByText("Take turns, round by round")).toBeVisible();
  await expect(preview.getByText("Active", { exact: true })).toHaveCount(2);
  await expect(preview.getByText("Sport R1")).toBeVisible();
  await shoot(page, "format/taking-turns");

  await panel.getByLabel("They swap").selectOption("race");
  await expect(preview.getByRole("button", { name: "Sport H1" })).toBeVisible();
  await expect(panel.getByText("Sport H1")).toBeVisible();
  await panel.getByRole("button", { name: "Run Pro Qualifying later" }).click();
  await expect(preview.getByRole("heading").first()).toHaveText("Sport Qualifying");
  expect(sent).toEqual([
    { op: "setTurns", session: "pro", others: ["sport"], by: "round" },
    { op: "setTurns", session: "pro", others: ["sport"], by: "race" },
    { op: "updateSession", session: "pro", set: { place: 2 } },
  ]);

  await page.getByRole("button", { name: "1 to look at" }).click();
  await panel.getByRole("button", { name: TWICE }).click();
  await expect(preview.getByRole("button", { name: /^Sport draw/ })).toHaveAttribute("aria-expanded", "true");
  await expect(preview.getByText("Ash")).toBeVisible();
  expect(errors).toEqual([]);
});
