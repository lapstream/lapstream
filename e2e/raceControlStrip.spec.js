// The strip of races on the Race control page under another timing system (docs/design/
// race-control.md, "The strip of races"): it opens on the race on the feed, live; a race that
// ran shows its results and a race to run its line-up; the arrow keys and Jump to now; and the
// slot's panel sending Count this and Dismiss. The race under our own timing, with the strip over
// it, is raceControlPage.spec.js's. The format and the race are answered here; which race counts
// and the checks are the server's (http.formatFinish.test.js).
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { buildFeedFrame } = require("./fixtures/buildFeedFrame");
const { shoot } = require("./fixtures/shoot");

const PILOTS = ["Ash", "Bex", "Cal", "Dee"].map((name, i) => ({ id: i + 1, name, nickname: null }));
// Qualifying, two rounds of two heats: R1 H1 has run twice, the second counting; R1 H2 is on the
// feed.
const KEYS = ["q:1:0", "q:1:1", "q:2:0", "q:2:1"];
const RERUN = { level: "warn", code: "rerun", text: "R1 H1 was flown again: check it was a re-run and not the next race.", node: "q", slot: "q:1:0", subject: "q:1:0" };

const race = (heatId, name, counts) => ({ heatId, name, typedIn: false, counts, countsByHand: false, winner: 2 });

// The format view: `races` R1 H1's races, `checks` the checks, `slotRaces` other slots' races,
// and the races in no slot, `leftovers` and `notRaces`.
function viewOf({ races = [race(20, "Heat 1/2 (2)", true), race(19, "Heat 1/2", false)], checks = [RERUN], slotRaces = {}, leftovers = [], notRaces = [] } = {}) {
  const slot = (key, idx) => {
    const [, round, li] = key.split(":").map(Number);
    const state = ["done", "next", "ready", "ready"][idx];
    return { id: key, frame: "f1", group: "q", lineup: li, code: `H${li + 1}`, round, label: `R${round}`, name: `R${round} H${li + 1}`, fullName: `Round ${round}, Heat ${li + 1}`, state, runnable: true, heatId: null, checks: checks.filter((c) => c.slot === key).map((c) => c.code) };
  };
  const lineup = (ids) => ({ seats: ids.map((pilotId) => ({ pilotId, state: "final" })), locked: true, runnable: true, waitingOn: [] });
  return {
    eventId: 1,
    version: 1,
    ownTiming: false,
    graph: { nodes: { q: { id: "q", type: "rankingGroup", title: "Qualifying", lineups: [{ key: "H1" }, { key: "H2" }] } }, frames: [{ id: "f1", nodes: ["q"] }] },
    sessions: [{ frame: "f1", sessionId: 1, name: "Qualifying", active: true }],
    slotRaces: { "q:1:0": races, ...slotRaces },
    leftovers,
    notRaces,
    evaluation: {
      checks,
      nodes: { q: { lineups: [lineup([1, 2]), lineup([3, 4])] } },
      runningOrder: { slots: KEYS.map(slot), next: "q:1:1", repeats: [] },
    },
  };
}

// The races' names, by id: R1 H1's two, and one typed in.
const NAMES = { 19: "Heat 1/2", 20: "Heat 1/2 (2)", 21: "Race 1" };

// A race's results as the timing system recorded them, Heat 1/2 (2)'s by default.
const resultsOf = (id = 20, name = "Heat 1/2 (2)") => ({
  heat: { id, name, source: "feed", ranOnRaceControl: 0, finishedAt: null, startedAt: null },
  format: { rankingMode: "consecutive", scoringLaps: 3, raceDistance: 3 },
  results: [
    { pilotId: 2, position: 1, name: "Bex", nickname: null, laps: 3, totalTimeMs: 93400, bestLapMs: 30900, avgLapMs: 31100, bestConsecMs: 93400, lapList: [] },
    { pilotId: 1, position: 2, name: "Ash", nickname: null, laps: 3, totalTimeMs: 95100, bestLapMs: 31500, avgLapMs: 31700, bestConsecMs: 95100, lapList: [] },
  ],
  history: [],
  penalties: [],
});

// The page opened under another timing system with heat 2 of round 1 racing on its feed: the
// format answered with `view`, each race's results with `resultsOf`, and each write with the view
// `onWrite(write)` gives, the writes kept in order as `{ method, path, body }`.
async function openUnderFeed(page, view, onWrite = () => view) {
  await signInAsAdmin(page);
  const frame = buildFeedFrame();
  frame.normalized.source = { id: "race-frame-url", type: "race-frame-url" };
  frame.normalized.session = { ...frame.normalized.session, name: "FPV", information: "Heat 2/2", slotKey: "q:1:1", heatDbId: 30 };
  frame.normalized.pilots = [{ id: "3", name: "Cal" }, { id: "4", name: "Dee" }];
  frame.normalized.totalsByPilot = { 3: { laps: 1, position: 2, bestLapMs: 32100 }, 4: { laps: 2, position: 1, bestLapMs: 30800 } };
  frame.normalized.lastLapsByPilot = { 3: { lapTimeMs: 32100 }, 4: { lapTimeMs: 31200 } };
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  const writes = [];
  const reply = (data) => (route) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", reply({ id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", reply(PILOTS));
  await page.route("**/api/events/1/format", reply(view));
  await page.route(/\/api\/heats\/\d+\/results$/, (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/")[3]);
    return reply(resultsOf(id, NAMES[id]))(route);
  });
  await page.route(
    (url) => url.pathname.startsWith("/api/events/1/format/") || /^\/api\/heats\/\d+\/(slot|not-a-race)$/.test(url.pathname),
    (route) => {
      const request = route.request();
      const write = { method: request.method(), path: decodeURIComponent(new URL(request.url()).pathname), body: request.postDataJSON() };
      writes.push(write);
      return reply(onWrite(write))(route);
    }
  );
  await page.goto("/race-control");
  return writes;
}

const strip = (page) => page.getByRole("navigation", { name: "Races" });
const lit = (page) => strip(page).locator("[data-slot][aria-pressed=true]");
const theRace = (page) => page.getByRole("region", { name: "The race shown" });
const side = (page) => page.getByRole("complementary", { name: "The race's details" });

test("it opens on the race on the feed, live, and the strip goes to a race that ran and one to run", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openUnderFeed(page, viewOf());
  await expect(lit(page)).toHaveAttribute("data-slot", "q:1:1", { timeout: 15_000 });
  await expect(theRace(page)).toContainText("Heat 2/2");
  await expect(theRace(page).getByRole("row").nth(1)).toContainText("Dee");
  await expect(side(page)).toContainText("Being run now");
  await shoot(page, "race-control/strip-feed-live");

  await strip(page).locator("[data-slot='q:1:0']").click();
  await expect(page).toHaveURL(/\?slot=q%3A1%3A0$/);
  await expect(theRace(page)).toContainText("Heat 1/2 (2)");
  await expect(theRace(page).getByRole("row").nth(1)).toContainText("Bex");
  const races = side(page).getByRole("listitem");
  await expect(races.filter({ hasText: "Heat 1/2 (2)" })).toContainText("Counts");
  await expect(races.filter({ hasText: /^Heat 1\/2 ·/ }).getByRole("button", { name: "Count this" })).toBeVisible();
  await shoot(page, "race-control/strip-feed-results");

  // The chip clicked has focus, so the arrow keys step on: back to the race on the feed, then on
  // to one still to run.
  await page.keyboard.press("ArrowRight");
  await expect(lit(page)).toHaveAttribute("data-slot", "q:1:1");
  await expect(theRace(page)).toContainText("Heat 2/2");
  await page.keyboard.press("ArrowRight");
  await expect(lit(page)).toHaveAttribute("data-slot", "q:2:0");
  await expect(theRace(page)).toContainText("Round 2, Heat 1");
  await expect(theRace(page)).toContainText("Ash");

  await strip(page).getByRole("button", { name: "Jump to now" }).click();
  await expect(page).toHaveURL(/\/race-control$/);
  await expect(lit(page)).toHaveAttribute("data-slot", "q:1:1");
  expect(errors).toEqual([]);
});

test("the slot's panel sends Count this for the race chosen, and shows it counting", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const picked = [race(19, "Heat 1/2", true), race(20, "Heat 1/2 (2)", false)];
  const writes = await openUnderFeed(page, viewOf(), () => viewOf({ races: picked, checks: [] }));
  await page.goto("/race-control?slot=q:1:0");
  await expect(side(page).getByText(RERUN.text)).toBeVisible({ timeout: 15_000 });

  await side(page).getByRole("listitem").filter({ hasText: /^Heat 1\/2 ·/ }).getByRole("button", { name: "Count this" }).click();
  await expect(side(page).getByRole("listitem").filter({ hasText: "Heat 1/2 (2)" }).getByRole("button", { name: "Count this" })).toBeVisible();
  expect(writes).toEqual([{ method: "PUT", path: "/api/events/1/format/slots/q:1:0/counting", body: { heatId: 19 } }]);
  expect(errors).toEqual([]);
});

test("Dismiss sends what the check is about", async ({ page }) => {
  const writes = await openUnderFeed(page, viewOf(), () => viewOf({ checks: [] }));
  await page.goto("/race-control?slot=q:1:0");
  await side(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(side(page).getByText(RERUN.text)).toHaveCount(0);
  expect(writes).toEqual([{ method: "POST", path: "/api/events/1/format/checks/dismiss", body: { code: "rerun", subject: "q:1:0" } }]);
});

test("Take out makes the race open a leftover, which says it counts nowhere", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const leftover = { heatId: 20, name: "Heat 1/2 (2)", session: "Qualifying", startedAt: null, finishedAt: null, typedIn: false, winner: 2 };
  const writes = await openUnderFeed(page, viewOf(), () => viewOf({ races: [race(19, "Heat 1/2", true)], leftovers: [leftover] }));
  await page.goto("/race-control?heat=20");
  await side(page).getByRole("button", { name: "Take out" }).click();

  await expect(side(page)).toContainText("Counts nowhere");
  await expect(lit(page)).toHaveCount(0);
  expect(writes).toEqual([{ method: "DELETE", path: "/api/heats/20/slot", body: null }]);
  expect(errors).toEqual([]);
});

test("Not a race takes the race out of its slot, and its Undo makes it a leftover", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const listed = { heatId: 19, name: "Heat 1/2", session: "Qualifying", startedAt: null, finishedAt: null, typedIn: false };
  const after = ({ method }) =>
    method === "POST" ? viewOf({ races: [race(20, "Heat 1/2 (2)", true)], notRaces: [listed] }) : viewOf({ races: [race(20, "Heat 1/2 (2)", true)], leftovers: [{ ...listed, winner: 2 }] });
  const writes = await openUnderFeed(page, viewOf(), after);
  await page.goto("/race-control?heat=19");
  await side(page).getByRole("button", { name: "Not a race" }).click();

  await expect(side(page)).toContainText("Kept on record");
  await side(page).getByRole("button", { name: "Undo" }).click();
  await expect(side(page)).toContainText("Counts nowhere");
  expect(writes.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /api/heats/19/not-a-race", "DELETE /api/heats/19/not-a-race"]);
  expect(errors).toEqual([]);
});

test("Enter results by hand starts from the race's pilots, sends the rows in the order typed, and shows the race it made", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const typedIn = { heatId: 21, name: "Race 1", typedIn: true, counts: true, countsByHand: false, winner: 2 };
  const writes = await openUnderFeed(page, viewOf(), () => ({ ...viewOf({ slotRaces: { "q:2:0": [typedIn] } }), heatId: 21 }));
  await page.goto("/race-control?slot=q:2:0");

  await side(page).getByRole("button", { name: "Enter results by hand" }).click();
  await expect(page.getByLabel("Pilot for row 1")).toHaveValue("1");
  await expect(page.getByLabel("Pilot for row 2")).toHaveValue("2");
  // Bex won: the rows are the finishing order.
  await page.getByLabel("Pilot for row 1").selectOption("2");
  await page.getByLabel("Pilot for row 2").selectOption("1");
  await page.getByLabel("Lap times for row 1").fill("31.2 30.9");
  await page.getByLabel("Lap times for row 2").fill("32.5");
  await page.getByRole("button", { name: "Save typed-in race" }).click();

  await expect(page.getByRole("button", { name: "Save typed-in race" })).toBeHidden();
  await expect(side(page).getByRole("listitem").filter({ hasText: "Race 1" })).toContainText("typed in · won by Bex");
  await expect(theRace(page)).toContainText("Race 1");
  expect(writes).toEqual([
    {
      method: "POST",
      path: "/api/events/1/format/slots/q:2:0/races",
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
