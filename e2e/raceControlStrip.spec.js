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

// The format view, `slotRaces` R1 H1's races and `checks` the checks.
function viewOf({ races = [race(20, "Heat 1/2 (2)", true), race(19, "Heat 1/2", false)], checks = [RERUN] } = {}) {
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
    slotRaces: { "q:1:0": races },
    leftovers: [],
    notRaces: [],
    evaluation: {
      checks,
      nodes: { q: { lineups: [lineup([1, 2]), lineup([3, 4])] } },
      runningOrder: { slots: KEYS.map(slot), next: "q:1:1", repeats: [] },
    },
  };
}

// A race of R1 H1's results as the timing system recorded them, Heat 1/2 (2)'s by default.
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
// format answered with `view`, and each write with `onWrite`'s view, the writes kept in order.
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
  await page.route("**/api/heats/20/results", reply(resultsOf()));
  await page.route("**/api/heats/19/results", reply(resultsOf(19, "Heat 1/2")));
  await page.route(
    (url) => url.pathname.startsWith("/api/events/1/format/"),
    (route) => {
      writes.push({ path: decodeURIComponent(new URL(route.request().url()).pathname), body: route.request().postDataJSON() });
      return reply(onWrite())(route);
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
  expect(writes).toEqual([{ path: "/api/events/1/format/slots/q:1:0/counting", body: { heatId: 19 } }]);
  expect(errors).toEqual([]);
});

test("Dismiss sends what the check is about", async ({ page }) => {
  const writes = await openUnderFeed(page, viewOf(), () => viewOf({ checks: [] }));
  await page.goto("/race-control?slot=q:1:0");
  await side(page).getByRole("button", { name: "Dismiss" }).click();
  await expect(side(page).getByText(RERUN.text)).toHaveCount(0);
  expect(writes).toEqual([{ path: "/api/events/1/format/checks/dismiss", body: { code: "rerun", subject: "q:1:0" } }]);
});
