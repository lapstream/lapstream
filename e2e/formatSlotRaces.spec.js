// A race's Races that ran on the Format page, and Dismiss and Count it as on a check: what the
// buttons send and how the panel shows what comes back. Which race counts, typing a race in,
// dismissing and the re-run checks are the server's (http.formatFinish.test.js,
// feedReruns.test.js), so the format is answered here.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const PILOTS = ["Ash", "Bex", "Cal"].map((name, i) => ({ id: i + 1, name, nickname: null }));
const SLOT = "quali:1:0";

const timed = (heatId, name, winner) => ({ heatId, name, typedIn: false, counts: false, countsByHand: false, winner });

// The format view for one qualifying heat of Ash and Bex, `races` its races (the counting one
// first, as the server lists them), `checks` the checks and `repeats` the repeat items.
function viewOf({ races = [], checks = [], repeats = [] } = {}) {
  const seats = [1, 2].map((pilotId) => ({ pilotId, state: "final" }));
  return {
    eventId: 1,
    version: 1,
    note: "",
    savedAt: null,
    ownTiming: false,
    graph: {
      nodes: { quali: { id: "quali", type: "rankingGroup", title: "Qualifying", lineups: [{ key: "H1", label: "Heat 1", seats: 2 }] } },
      frames: [{ id: "f1", nodes: ["quali"], running: { order: "linear", sequence: [] } }],
    },
    sessions: [{ frame: "f1", name: "Qualifying", sessionId: 1, active: true }],
    slotRaces: races.length ? { [SLOT]: races } : {},
    evaluation: {
      checks,
      runningOrder: {
        slots: [
          {
            id: SLOT,
            frame: "f1",
            group: "quali",
            lineup: 0,
            code: "H1",
            round: 1,
            label: "R1",
            name: "R1 H1",
            state: races.length ? "done" : "next",
            runnable: true,
            checks: checks.filter((check) => check.slot === SLOT).map((check) => check.code),
          },
        ],
        next: races.length ? null : SLOT,
        repeats,
      },
      nodes: { quali: { lineups: [{ seats, locked: true, runnable: true, waitingOn: [], raced: races.length > 0 }] } },
    },
  };
}

// Answers the page's reads with `view`, and each write with `onWrite(body)`'s view, recording the
// writes' methods and bodies by the path they went to.
async function answer(page, view, onWrite) {
  const writes = [];
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", (route) => reply(route, { id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", (route) => reply(route, PILOTS));
  await page.route("**/api/heats?*", (route) => reply(route, []));
  await page.route("**/api/events/1/format", (route) => reply(route, view));
  await page.route(
    (url) => (url.pathname.startsWith("/api/events/1/format/") && !url.pathname.endsWith("/dry-run")) || /^\/api\/heats\/\d+\/slot$/.test(url.pathname),
    (route) => {
      const body = route.request().postDataJSON();
      const method = route.request().method();
      writes.push({ path: decodeURIComponent(new URL(route.request().url()).pathname), ...(method === "DELETE" ? { method } : { body }) });
      return reply(route, onWrite(body));
    }
  );
  return writes;
}

const openRace = async (page) => {
  await page.goto("/format/sessions");
  await page.locator(`[data-slot="${SLOT}"]`).click();
  await expect(page.getByRole("heading", { name: "Races that ran" })).toBeVisible();
};
const raceRow = (page, name) => page.getByRole("listitem").filter({ hasText: name });

test.beforeEach(({ page }) => signInAsAdmin(page));

test("Count this sends the race chosen, and the panel shows it counting, picked by hand", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const before = [{ ...timed(12, "Race 2", 1), counts: true }, timed(11, "Race 1", 2)];
  const after = [{ ...timed(11, "Race 1", 2), counts: true, countsByHand: true }, timed(12, "Race 2", 1)];
  const writes = await answer(page, viewOf({ races: before }), () => viewOf({ races: after }));
  await openRace(page);

  await expect(raceRow(page, "Race 2")).toContainText("Counts");
  await raceRow(page, "Race 1").getByRole("button", { name: "Count this" }).click();

  await expect(raceRow(page, "Race 1")).toContainText("Counts · Picked by hand");
  await expect(raceRow(page, "Race 2").getByRole("button", { name: "Count this" })).toBeVisible();
  expect(writes).toEqual([{ path: `/api/events/1/format/slots/${SLOT}/counting`, body: { heatId: 11 } }]);
  expect(errors).toEqual([]);
});

test("Take it out takes the counting race out of its slot", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const before = [{ ...timed(12, "Race 2", 1), counts: true }, timed(11, "Race 1", 2)];
  const writes = await answer(page, viewOf({ races: before }), () => viewOf({ races: [{ ...timed(11, "Race 1", 2), counts: true }] }));
  await openRace(page);

  await page.getByRole("button", { name: "Take it out of R1 H1" }).click();
  await expect(raceRow(page, "Race 1")).toContainText("Counts");
  expect(writes).toEqual([{ path: "/api/heats/12/slot", method: "DELETE" }]);
  expect(errors).toEqual([]);
});

test("Enter results by hand starts from the race's pilots, sends the rows in the order typed, and closes on the race it made", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const typedIn = { heatId: 20, name: "Race 1", typedIn: true, counts: true, countsByHand: false, winner: 2 };
  const writes = await answer(page, viewOf(), () => ({ ...viewOf({ races: [typedIn] }), heatId: 20 }));
  await openRace(page);

  await page.getByRole("button", { name: "Enter results by hand" }).click();
  await expect(page.getByLabel("Pilot for row 1")).toHaveValue("1");
  await expect(page.getByLabel("Pilot for row 2")).toHaveValue("2");
  // Bex won: the rows are the finishing order.
  await page.getByLabel("Pilot for row 1").selectOption("2");
  await page.getByLabel("Pilot for row 2").selectOption("1");
  await page.getByLabel("Lap times for row 1").fill("31.2 30.9");
  await page.getByLabel("Lap times for row 2").fill("32.5");
  await page.getByRole("button", { name: "Save typed-in race" }).click();

  await expect(page.getByRole("button", { name: "Save typed-in race" })).toBeHidden();
  await expect(raceRow(page, "Race 1")).toContainText("typed in · won by Bex");
  expect(writes).toEqual([
    {
      path: `/api/events/1/format/slots/${SLOT}/races`,
      body: {
        results: [
          { pilotId: 2, laps: [31.2, 30.9], didNotStart: false },
          { pilotId: 1, laps: [32.5], didNotStart: false },
        ],
      },
    },
  ]);
  expect(errors).toEqual([]);
});

test("a check that can be dismissed has Dismiss, which sends what it is about; one that can't has none", async ({ page }) => {
  const newer = { level: "warn", code: "newer-race", text: "A newer race arrived for R1 H1. The race picked by hand still counts.", node: "quali", slot: SLOT, subject: SLOT };
  const fixable = { level: "warn", code: "different-pilots", text: "R1 H1 was flown by different pilots.", node: "quali", slot: SLOT };
  const writes = await answer(page, viewOf({ checks: [newer, fixable] }), () => viewOf({ checks: [fixable] }));
  await page.goto("/format/sessions");

  const checkRow = (text) => page.getByRole("listitem").filter({ hasText: text });
  await expect(checkRow("different pilots").getByRole("button", { name: "Dismiss" })).toHaveCount(0);
  await checkRow("A newer race arrived").getByRole("button", { name: "Dismiss" }).click();

  await expect(checkRow("A newer race arrived")).toHaveCount(0);
  expect(writes).toEqual([{ path: "/api/events/1/format/checks/dismiss", body: { code: "newer-race", subject: SLOT } }]);
});

test("a race numbered like another has Count it as, which moves it to that race's slot and picks it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const text = "Heat 1/2 is numbered like R1 H1, which has run. Count it as a re-run of R1 H1?";
  const like = { level: "warn", code: "numbered-like", text, node: "quali", slot: "quali:2:0", subject: "quali:2:0", heatId: 12, countAs: { slot: SLOT, name: "R1 H1", heatId: 12 } };
  const writes = await answer(page, viewOf({ checks: [like] }), () => viewOf());
  await page.goto("/format/sessions");

  const checkRow = page.getByRole("listitem").filter({ hasText: "numbered like" });
  await expect(checkRow.getByRole("button", { name: "Dismiss" })).toBeVisible();
  await checkRow.getByRole("button", { name: "Count it as R1 H1" }).click();

  await expect(checkRow).toHaveCount(0);
  expect(writes).toEqual([
    { path: "/api/heats/12/slot", body: { slotKey: SLOT } },
    { path: `/api/events/1/format/slots/${SLOT}/counting`, body: { heatId: 12 } },
  ]);
  expect(errors).toEqual([]);
});

test("a check about a race marks its chip, and a session of open rounds ends in its repeat item", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const rerun = { level: "warn", code: "rerun", text: "R1 H1 was flown again: check it was a re-run and not the next race.", node: "quali", slot: SLOT, subject: SLOT };
  const more = { after: SLOT, frame: "f1", group: null, repeats: "open", text: "More rounds until the session is stopped" };
  await answer(page, viewOf({ races: [{ ...timed(12, "Race 2", 1), counts: true }], checks: [rerun], repeats: [more] }), () => viewOf());
  await page.goto("/format/sessions");

  const chip = page.locator(`[data-slot="${SLOT}"]`);
  await expect(chip.getByLabel("needs a look")).toBeVisible();
  await expect(chip).toHaveAttribute("title", /flown again/);
  const item = page.getByRole("img", { name: more.text });
  await expect(item).toBeVisible();
  expect((await item.boundingBox()).x).toBeGreaterThan((await chip.boundingBox()).x);
  expect(errors).toEqual([]);
});
