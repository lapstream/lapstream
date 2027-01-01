// The strip of races on the Race control page under another timing system (docs/design/
// race-control.md, "The strip of races"): it opens on the race on the feed, live; a race that
// ran shows its results and a race to run its line-up; the arrow keys and Jump to now; and what
// the side panel sends: Count this, Dismiss, Take out, Not a race, a race typed in, and Move…
// with its preview and Undo; and running the event: Run this next, a session's controls opened
// from its name in the strip, and a locked line-up's change taken or kept. The race under our own timing, with the strip over it, is
// raceControlPage.spec.js's. The format and the race are answered here; which race counts, the
// checks, a race's places and what a move changes are the server's (http.formatFinish.test.js,
// formatPlaces.test.js).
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
// the races in no slot, `leftovers` and `notRaces`, `session` what differs in the session (active,
// stoppable, where it stopped, its results' lock, the race moved up), and `change` heat 2's line-up's since it was
// locked.
function viewOf({ races = [race(20, "Heat 1/2 (2)", true), race(19, "Heat 1/2", false)], checks = [RERUN], slotRaces = {}, leftovers = [], notRaces = [], session = {}, change = null } = {}) {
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
    sessions: [{ frame: "f1", sessionId: 1, name: "Qualifying", active: true, stoppable: true, stop: null, pinned: null, ...session }],
    slotRaces: { "q:1:0": races, ...slotRaces },
    leftovers,
    notRaces,
    evaluation: {
      checks,
      nodes: { q: { lineups: [lineup([1, 2]), { ...lineup([3, 4]), ...change }] } },
      runningOrder: { slots: KEYS.map(slot), next: "q:1:1", repeats: [] },
    },
  };
}

// The races' names, by id: R1 H1's two, and one typed in.
const NAMES = { 19: "Heat 1/2", 20: "Heat 1/2 (2)", 21: "Race 1" };

// A race's results as the timing system recorded them, Heat 1/2 (2)'s by default.
const resultsOf = (id = 20, name = "Heat 1/2 (2)") => ({
  heat: { id, name, source: id === 21 ? "manual" : "feed", ranOnRaceControl: 0, finishedAt: null, startedAt: null },
  format: { rankingMode: "consecutive", scoringLaps: 3, raceDistance: 3 },
  results: [
    { pilotId: 2, position: 1, name: "Bex", nickname: null, laps: 3, totalTimeMs: 93400, bestLapMs: 30900, avgLapMs: 31100, bestConsecMs: 93400, lapList: [] },
    { pilotId: 1, position: 2, name: "Ash", nickname: null, laps: 3, totalTimeMs: 95100, bestLapMs: 31500, avgLapMs: 31700, bestConsecMs: 95100, lapList: [] },
  ],
  history: [],
  penalties: [],
});

// Where Heat 1/2, in R1 H1 and not counting, can go, as GET /api/heats/19/places ranks them.
const PLACES = {
  heatId: 19,
  slotKey: "q:1:0",
  places: [
    { slotKey: "q:2:0", name: "R2 H1", state: "ready", lineup: [1, 2], common: [1, 2], exact: true, holds: "empty", typedInRace: null, distance: 2 },
    { slotKey: "q:2:1", name: "R2 H2", state: "ready", lineup: [3, 4], common: [], exact: false, holds: "empty", typedInRace: null, distance: 3 },
  ],
};

// What moving Heat 1/2 to R2 H1 would change, as the server previews it.
const MOVE_PREVIEW = {
  moves: [{ race: { heatId: 19, name: "Heat 1/2" }, from: { slotKey: "q:1:0", name: "R1 H1" }, to: { slotKey: "q:2:0", name: "R2 H1" } }],
  slots: [
    { slot: { slotKey: "q:1:0", name: "R1 H1" }, before: { heatId: 20, name: "Heat 1/2 (2)" }, after: { heatId: 20, name: "Heat 1/2 (2)" } },
    { slot: { slotKey: "q:2:0", name: "R2 H1" }, before: null, after: { heatId: 19, name: "Heat 1/2" } },
  ],
  next: { before: { slotKey: "q:1:1", name: "R1 H2" }, after: { slotKey: "q:1:1", name: "R1 H2" } },
  picksDropped: [],
};

// The page opened under another timing system with heat 2 of round 1 racing on its feed: the
// format answered with `view`, each race's results with `resultsOf`, and each write with what
// `onWrite(write)` gives, the writes kept in order as `{ method, path, body }`. A view a write
// answers with is the format from then on, as the page reloads it while open.
async function openUnderFeed(page, view, onWrite = () => view) {
  await signInAsAdmin(page);
  const frame = buildFeedFrame();
  frame.normalized.source = { id: "race-frame-url", type: "race-frame-url" };
  frame.normalized.session = { ...frame.normalized.session, name: "FPV", information: "Heat 2/2", slotKey: "q:1:1", heatDbId: 30 };
  frame.normalized.pilots = [{ id: "3", name: "Cal" }, { id: "4", name: "Dee" }];
  // The feed places Dee first, as its own ranking can; on track Cal is ahead, a lap up.
  frame.normalized.totalsByPilot = { 3: { laps: 2, position: 2, bestLapMs: 32100 }, 4: { laps: 1, position: 1, bestLapMs: 30800 } };
  frame.normalized.derived = { ...frame.normalized.derived, positionByPilot: { 3: { trackPosition: 1 }, 4: { trackPosition: 2 } } };
  frame.normalized.lastLapsByPilot = { 3: { lapTimeMs: 32100 }, 4: { lapTimeMs: 30800 } };
  await page.routeWebSocket(/^ws:\/\//, (ws) => ws.send(JSON.stringify(frame)));
  const writes = [];
  let current = view;
  const reply = (data) => (route) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", reply({ id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", reply(PILOTS));
  await page.route("**/api/events/1/format", (route) => reply(current)(route));
  // A race in no slot asks where it can go; a test that looks at the answer gives its own.
  await page.route(/\/api\/heats\/\d+\/places$/, (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/")[3]);
    return reply({ heatId: id, slotKey: null, places: [] })(route);
  });
  await page.route(/\/api\/heats\/\d+\/results$/, (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/")[3]);
    return reply(resultsOf(id, NAMES[id]))(route);
  });
  await page.route(
    (url) => url.pathname.startsWith("/api/events/1/format/") || /^\/api\/(heats\/\d+\/(slot|not-a-race)|sessions\/\d+\/activate)$/.test(url.pathname),
    (route) => {
      const request = route.request();
      const write = { method: request.method(), path: decodeURIComponent(new URL(request.url()).pathname), body: request.postDataJSON() };
      writes.push(write);
      const answer = onWrite(write);
      if (answer?.graph) current = answer;
      return reply(answer)(route);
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
  await expect(theRace(page).getByRole("row").nth(1), "by position on track, not the feed's place").toContainText("Cal");
  await expect(side(page)).toContainText("Being run now: the race joins this slot as it finishes.");
  await expect(side(page).getByRole("button", { name: "Enter results by hand" }), "nothing to type in for a race being run").toHaveCount(0);
  await shoot(page, "race-control/strip-feed-live");

  await strip(page).locator("[data-slot='q:1:0']").click();
  await expect(page).toHaveURL(/\?slot=q%3A1%3A0$/);
  await expect(theRace(page)).toContainText("Heat 1/2 (2)");
  await expect(theRace(page)).toContainText("Race control didn't run this race, so there is no signal to show.");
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
  const leftover = { heatId: 20, name: "Heat 1/2 (2)", session: "Qualifying", startedAt: null, finishedAt: null, typedIn: false };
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
    method === "POST" ? viewOf({ races: [race(20, "Heat 1/2 (2)", true)], notRaces: [listed] }) : viewOf({ races: [race(20, "Heat 1/2 (2)", true)], leftovers: [listed] });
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
  await expect(theRace(page), "a typed-in race never had a signal").not.toContainText("no signal to show");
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

test("Move… lists where the race can go, previews the move chosen, and its Undo puts the race back", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const placements = [{ heatId: 19, slotKey: "q:1:0", seq: 2, countsByHand: false }];
  const movedView = viewOf({ races: [race(20, "Heat 1/2 (2)", true)], slotRaces: { "q:2:0": [race(19, "Heat 1/2", true)] } });
  const answer = ({ path, body }) => {
    if (path === "/api/heats/19/slot") return body.preview ? MOVE_PREVIEW : { ...movedView, undo: { placements } };
    return viewOf();
  };
  const writes = await openUnderFeed(page, viewOf(), answer);
  await page.route("**/api/heats/19/places", (route) => route.fulfill({ json: { data: PLACES, error: null } }));
  await page.goto("/race-control?heat=19");
  await side(page).getByRole("button", { name: "Move…" }).click();

  const dialog = page.getByRole("dialog");
  const places = dialog.getByRole("list", { name: "Where it can go" }).getByRole("button");
  await expect(places).toHaveCount(2);
  await expect(places.first()).toContainText("Same pilots");
  await dialog.getByLabel("Search by race or pilot").fill("dee");
  await expect(places).toHaveCount(1);
  await expect(places.first()).toContainText("R2 H2");
  await dialog.getByLabel("Search by race or pilot").fill("");

  await places.filter({ hasText: "R2 H1" }).click();
  const changes = dialog.getByRole("list", { name: "What the move changes" });
  await expect(changes).toContainText("R2 H1: Heat 1/2 will count.");
  await expect(changes).toContainText("R1 H1: Heat 1/2 (2) still counts.");
  await dialog.getByLabel("Bring the races after it too").check();
  await expect.poll(() => writes.length).toBe(2);
  await shoot(page, "race-control/move-dialog");
  await dialog.getByRole("button", { name: "Put here" }).click();

  await expect(dialog).toBeHidden();
  await expect(lit(page)).toHaveAttribute("data-slot", "q:2:0");
  await expect(side(page)).toContainText("Heat 1/2 moved to R2 H1.");
  await side(page).getByRole("button", { name: "Undo" }).click();
  await expect(lit(page)).toHaveAttribute("data-slot", "q:1:0");
  await expect(side(page)).not.toContainText("moved to");
  expect(writes).toEqual([
    { method: "PUT", path: "/api/heats/19/slot", body: { slotKey: "q:2:0", bringAfter: false, preview: true } },
    { method: "PUT", path: "/api/heats/19/slot", body: { slotKey: "q:2:0", bringAfter: true, preview: true } },
    { method: "PUT", path: "/api/heats/19/slot", body: { slotKey: "q:2:0", bringAfter: true } },
    { method: "PUT", path: "/api/events/1/format/placements", body: { placements } },
  ]);
  expect(errors).toEqual([]);
});

test("a leftover's Move… can't bring races after it, as it has none", async ({ page }) => {
  const leftover = { heatId: 19, name: "Heat 1/2", session: "Qualifying", startedAt: null, finishedAt: null, typedIn: false };
  await openUnderFeed(page, viewOf({ races: [race(20, "Heat 1/2 (2)", true)], leftovers: [leftover] }));
  await page.route("**/api/heats/19/places", (route) => route.fulfill({ json: { data: { ...PLACES, slotKey: null }, error: null } }));
  await page.goto("/race-control?heat=19");
  await side(page).getByRole("button", { name: "Move…" }).click();

  await expect(page.getByRole("dialog")).toContainText("It is in no slot");
  await expect(page.getByRole("dialog").getByLabel("Bring the races after it too")).toBeDisabled();
});

test("a race that counts nowhere is listed, and Match puts it in its best guess, with Undo", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const leftover = { heatId: 19, name: "Heat 1/2", session: "Qualifying", startedAt: null, finishedAt: null, typedIn: false };
  const leftoverView = viewOf({ races: [race(20, "Heat 1/2 (2)", true)], leftovers: [leftover] });
  const movedView = viewOf({ races: [race(20, "Heat 1/2 (2)", true)], slotRaces: { "q:2:0": [race(19, "Heat 1/2", true)] } });
  const placements = [{ heatId: 19, slotKey: null, seq: null, countsByHand: false }];
  // R2 H1 holds a race typed in during an outage, Ash's time in it 0.3 s out.
  const typedInRace = {
    heatId: 22,
    agrees: false,
    places: [
      { timed: { pilotId: 2, laps: 3, timeMs: 93400 }, typedIn: { pilotId: 2, laps: 3, timeMs: 93450 }, samePilot: true, sameLaps: true, sameTime: true },
      { timed: { pilotId: 1, laps: 3, timeMs: 95100 }, typedIn: { pilotId: 1, laps: 3, timeMs: 95400 }, samePilot: true, sameLaps: true, sameTime: false },
    ],
  };
  const places = { ...PLACES, slotKey: null, places: [{ ...PLACES.places[0], holds: "typedIn", typedInRace }, PLACES.places[1]] };
  const writes = await openUnderFeed(page, leftoverView, ({ path }) => (path === "/api/heats/19/slot" ? { ...movedView, undo: { placements } } : leftoverView));
  await page.route("**/api/heats/19/places", (route) => route.fulfill({ json: { data: places, error: null } }));

  await side(page).getByRole("link", { name: "Heat 1/2", exact: true }).click({ timeout: 15_000 });
  await expect(page).toHaveURL(/\?heat=19$/);
  const guesses = side(page).getByRole("list", { name: "Best guesses" }).getByRole("listitem").filter({ has: page.getByRole("button", { name: "Match" }) });
  await expect(guesses).toHaveCount(2);
  await expect(guesses.first()).toContainText("Differs from the race typed in there.");
  await expect(guesses.first().getByText("95.400s")).toHaveClass(/text-warn/);
  await expect(guesses.first().getByText("93.450s")).not.toHaveClass(/text-warn/);
  await shoot(page, "race-control/leftover-best-guesses");

  await guesses.first().getByRole("button", { name: "Match" }).click();
  await expect(lit(page)).toHaveAttribute("data-slot", "q:2:0");
  await expect(side(page)).toContainText("Heat 1/2 moved to R2 H1.");
  await expect(side(page)).not.toContainText("Races that count nowhere");
  await side(page).getByRole("button", { name: "Undo" }).click();
  await expect(side(page)).toContainText("Races that count nowhere");
  await expect(lit(page)).toHaveCount(0);
  expect(writes).toEqual([
    { method: "PUT", path: "/api/heats/19/slot", body: { slotKey: "q:2:0", bringAfter: false } },
    { method: "PUT", path: "/api/events/1/format/placements", body: { placements } },
  ]);
  expect(errors).toEqual([]);
});

test("the races marked Not a race are folded away in the side panel, each with Undo", async ({ page }) => {
  const listed = { heatId: 19, name: "Heat 1/2", session: "Qualifying", startedAt: null, finishedAt: null, typedIn: false };
  const writes = await openUnderFeed(page, viewOf({ races: [race(20, "Heat 1/2 (2)", true)], notRaces: [listed] }), () => viewOf({ races: [race(20, "Heat 1/2 (2)", true)], leftovers: [listed] }));
  await page.goto("/race-control?slot=q:1:0");

  const folded = side(page).locator("details");
  await expect(folded.getByRole("button", { name: "Undo" })).toBeHidden({ timeout: 15_000 });
  await folded.getByText("Not races (1)").click();
  await folded.getByRole("button", { name: "Undo" }).click();
  await expect(side(page)).toContainText("Races that count nowhere");
  await expect(folded).toHaveCount(0);
  expect(writes).toEqual([{ method: "DELETE", path: "/api/heats/19/not-a-race", body: null }]);
});

test("a race still to run has Run this next, and the race moved up is pinned in the strip with Put it back in order", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  let pinned = null;
  const writes = await openUnderFeed(page, viewOf(), ({ method, body }) => {
    pinned = method === "PUT" ? body.slot : null;
    return viewOf({ session: { pinned } });
  });
  await page.goto("/race-control?slot=q:2:1");
  await side(page).getByRole("button", { name: "Run this next" }).click();

  await expect(strip(page).locator("[data-slot='q:2:1']").getByLabel("moved up")).toBeVisible();
  await expect(side(page)).toContainText("It was moved up to run next.");
  await side(page).getByRole("button", { name: "Put it back in order" }).click();
  await expect(strip(page).getByLabel("moved up")).toHaveCount(0);
  await expect(side(page).getByRole("button", { name: "Run this next" })).toBeVisible();
  expect(writes).toEqual([
    { method: "PUT", path: "/api/events/1/format/next", body: { slot: "q:2:1" } },
    { method: "DELETE", path: "/api/events/1/format/next", body: null },
  ]);
  expect(errors).toEqual([]);
});

test("only a race in an active session can be moved up", async ({ page }) => {
  await openUnderFeed(page, viewOf({ session: { active: false } }));
  await page.goto("/race-control?slot=q:2:1");
  await expect(side(page)).toContainText("Only races in an active session can be moved up.");
  await expect(side(page).getByRole("button", { name: "Run this next" })).toHaveCount(0);
});

// The view with heat 2's races in a second session, Sport, which takes turns with the first, Pro: `sessions` is what
// differs in each, by frame.
function takingTurns(sessions) {
  const view = viewOf();
  const turns = { by: "round", sessions: ["f1", "f2"], example: { steps: [], goesOn: false } };
  const [first] = view.sessions;
  view.sessions = [
    { ...first, name: "Pro", turns, ...sessions.f1 },
    { ...first, frame: "f2", sessionId: 2, name: "Sport", turns, ...sessions.f2 },
  ];
  view.evaluation.runningOrder.slots.forEach((slot) => {
    const isPro = slot.lineup === 0;
    slot.frame = isPro ? "f1" : "f2";
    slot.inTurns = { turn: slot.round, row: `${isPro ? "Pro" : "Sport"} R${slot.round}`, label: slot.code };
  });
  return view;
}

test("sessions taking turns are together in the strip, go active together, and stop one at a time", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const sessions = { f1: { active: false }, f2: { active: false } };
  const writes = await openUnderFeed(page, takingTurns(sessions), ({ path }) => {
    if (path.endsWith("/activate")) Object.values(sessions).forEach((session) => (session.active = true));
    else sessions.f1 = { ...sessions.f1, stop: { round: 1, mode: "now" }, resultsLockable: true };
    return takingTurns(sessions);
  });
  await page.route("**/api/events/1/format", (route) => route.fulfill({ json: { data: takingTurns(sessions), error: null } }));
  await expect(strip(page)).toContainText(/Pro\s*Sport\s*Pro R1\s*H1\s*Sport R1\s*H2\s*Pro R2/);

  await strip(page).getByRole("button", { name: "Pro", exact: true }).click();
  await expect(side(page)).toContainText("It takes turns with Sport, so they are set active together.");
  await side(page).getByRole("button", { name: "Set both active" }).click();
  await expect(side(page).getByText("Active", { exact: true })).toBeVisible();
  await expect(side(page)).toContainText("Stopping it doesn't stop Sport.");
  await shoot(page, "race-control/strip-taking-turns");

  await side(page).getByRole("button", { name: "Stop now" }).click();
  await expect(side(page)).toContainText("Sport carries on without it.");
  await expect(side(page).getByText("Active", { exact: true })).toHaveCount(0);
  await strip(page).getByRole("button", { name: "Sport", exact: true }).click();
  await expect(side(page).getByText("Active", { exact: true }), "the other is still racing").toBeVisible();
  await expect(side(page).getByRole("button", { name: "Stop now" })).toBeVisible();
  expect(writes.map(({ path }) => path)).toEqual(["/api/sessions/1/activate", "/api/events/1/format/frames/f1/stop"]);
  expect(errors).toEqual([]);
});

test("a session's name in the strip opens it in the side panel, to stop it, carry on or make it active", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  // Set active answers with the session, not the format, which the page then reloads.
  const session = { active: false, stop: null };
  const view = () => viewOf({ session });
  const writes = await openUnderFeed(page, view(), ({ method, path, body }) => {
    if (path.endsWith("/activate")) {
      session.active = true;
      return { id: 1, name: "Qualifying", isActive: 1 };
    }
    session.stop = method === "POST" ? { round: 2, mode: body.mode } : null;
    return view();
  });
  await page.route("**/api/events/1/format", (route) => route.fulfill({ json: { data: view(), error: null } }));
  const name = strip(page).getByRole("button", { name: "Qualifying" });
  await name.click();
  await expect(name).toHaveAttribute("aria-pressed", "true");
  await side(page).getByRole("button", { name: "Set active" }).click();
  await expect(side(page).getByText("Active", { exact: true })).toBeVisible();

  await side(page).getByRole("button", { name: "Stop after this round" }).click();
  await expect(side(page)).toContainText("Ends after round 2.");
  await expect(side(page).getByRole("button", { name: /^Stop/ })).toHaveCount(0);
  await side(page).getByRole("button", { name: "Carry on" }).click();
  await expect(side(page).getByRole("button", { name: "Stop now" })).toBeVisible();
  expect(writes.map(({ method, path, body }) => [method, path, body])).toEqual([
    ["POST", "/api/sessions/1/activate", {}],
    ["POST", "/api/events/1/format/frames/f1/stop", { mode: "round" }],
    ["DELETE", "/api/events/1/format/frames/f1/stop", null],
  ]);

  // A race chosen in the strip takes the side panel back to its slot.
  await strip(page).locator("[data-slot='q:2:0']").click();
  await expect(side(page).getByRole("button", { name: "Carry on" })).toHaveCount(0);
  await expect(name).toHaveAttribute("aria-pressed", "false");
  expect(errors).toEqual([]);
});

test("a session's results are locked in the side panel, and its races can't be changed until they are unlocked", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const session = { stop: { round: 1, mode: "round" }, resultsLockable: true, resultsLocked: null };
  const view = () => viewOf({ session });
  const writes = await openUnderFeed(page, view(), ({ method }) => {
    session.resultsLocked = method === "POST" ? { by: "Robin", at: new Date().toISOString() } : null;
    session.resultsLockable = method !== "POST";
    return { ...view(), lockResult: { session: "Qualifying", lineups: 2 } };
  });
  await page.route("**/api/events/1/format", (route) => route.fulfill({ json: { data: view(), error: null } }));
  const [name, race] = [strip(page).getByRole("button", { name: /^Qualifying/ }), strip(page).locator("[data-slot='q:1:0']")];
  const main = page.getByRole("region", { name: "The race shown" });
  await race.click();
  await expect(main.getByRole("button", { name: "Edit results" })).toBeVisible();
  await expect(side(page).getByRole("button", { name: "Take out" })).toBeVisible();

  await name.click();
  await shoot(page, "race-control/lock-results");
  await side(page).getByRole("button", { name: "Lock results" }).click();
  await expect(page.getByText("Qualifying's results are locked, and the 2 line-ups they fill")).toBeVisible();
  await expect(side(page)).toContainText("Results locked by Robin");
  await expect(side(page).getByRole("button", { name: "Carry on" })).toHaveCount(0);
  await expect(name.getByLabel("Results locked")).toBeVisible();
  await race.click();
  await expect(side(page)).toContainText("Qualifying's results are locked.");
  await expect(main.getByRole("button")).toHaveCount(0);
  await expect(side(page).getByRole("button", { name: /Move|Take out|Not a race|Count this|Enter results/ })).toHaveCount(0);
  await shoot(page, "race-control/locked-race");

  await name.click();
  await side(page).getByRole("button", { name: "Unlock results" }).click();
  await race.click();
  await expect(main.getByRole("button", { name: "Edit results" })).toBeVisible();
  const lock = "/api/events/1/format/frames/f1/lock";
  expect(writes.map(({ method, path }) => [method, path])).toEqual([["POST", lock], ["DELETE", lock]]);
  expect(errors).toEqual([]);
});

const CHANGED = { level: "warn", code: "conflict", node: "q", slot: "q:2:1", text: "Qualifying H2: the pilots arriving here changed after the line-up was locked." };

test("a locked line-up whose pilots changed is settled at its race still to run, which the strip marks", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const change = { conflict: { added: [1], removed: [4], slot: "q:2:1" }, raced: false };
  const writes = await openUnderFeed(page, viewOf({ checks: [CHANGED], change }), () => viewOf({ checks: [] }));
  await expect(strip(page).locator("[data-slot='q:2:1']").getByLabel("needs a look")).toBeVisible({ timeout: 15_000 });
  await page.goto("/race-control?slot=q:2:1");
  const check = side(page).getByRole("listitem").filter({ hasText: CHANGED.text });
  await expect(check).toContainText("Now in: Ash.");
  await expect(check).toContainText("Now out: Dee.");
  await check.getByRole("button", { name: "Use the new line-up" }).click();

  await expect(side(page).getByText(CHANGED.text)).toHaveCount(0);
  expect(writes).toEqual([{ method: "POST", path: "/api/events/1/format/nodes/q/lineups/1/use-new", body: {} }]);
  expect(errors).toEqual([]);
});

test("once it has raced, a changed line-up can only be kept, and says why", async ({ page }) => {
  const change = { conflict: { added: [1], removed: [4], slot: "q:2:1" }, raced: true };
  const writes = await openUnderFeed(page, viewOf({ checks: [CHANGED], change }), () => viewOf({ checks: [] }));
  await page.goto("/race-control?slot=q:2:1");
  const check = side(page).getByRole("listitem").filter({ hasText: CHANGED.text });
  await expect(check).toContainText("Races have run with it, so it stays as it is.");
  await expect(check.getByRole("button", { name: "Use the new line-up" })).toHaveCount(0);
  await check.getByRole("button", { name: "Keep this one" }).click();
  await expect(side(page).getByText(CHANGED.text)).toHaveCount(0);
  expect(writes).toEqual([{ method: "POST", path: "/api/events/1/format/nodes/q/lineups/1/keep", body: {} }]);
});
