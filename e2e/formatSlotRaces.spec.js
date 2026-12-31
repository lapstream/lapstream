// A race's panel on the Format page leading to its races on Race control, the chips' marks and
// repeat items, Dismiss and Count it as on a check, and the check that races count nowhere
// leading to them there: what the buttons send and how the page shows what comes back.
// Counting, taking out and typing in a race are on Race control (raceControlStrip.spec.js);
// dismissing and the re-run checks are the server's (http.formatFinish.test.js,
// feedReruns.test.js), so the format is answered here.
const { test, expect } = require("@playwright/test");
const { enteredWith, formatView } = require("./fixtures/formatView");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const PILOTS = ["Ash", "Bex", "Cal"].map((name, i) => ({ id: i + 1, name, nickname: null }));
const SLOT = "quali:1:0";

const timed = (heatId, name, winner) => ({ heatId, name, typedIn: false, counts: false, countsByHand: false, winner });

// The format view for one qualifying heat of Ash and Bex, `races` its races (the counting one
// first, as the server lists them), `checks` the checks and `repeats` the repeat items.
function viewOf({ races = [], checks = [], repeats = [] } = {}) {
  const seats = [1, 2].map((pilotId) => ({ pilotId, state: "final" }));
  return formatView({
    entered: enteredWith(PILOTS.map((p) => p.id)),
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
  });
}

// Answers the page's reads with `view`, and each write with `onWrite(body)`'s view, recording the
// writes' methods and bodies by the path they went to.
async function answer(page, view, onWrite) {
  const writes = [];
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", (route) => reply(route, { id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", (route) => reply(route, PILOTS));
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

test.beforeEach(({ page }) => signInAsAdmin(page));

test("a race's panel says how many races ran in it, and opens them on Race control", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page, viewOf({ races: [{ ...timed(12, "Race 2", 1), counts: true }, timed(11, "Race 1", 2)] }), () => viewOf());
  await page.goto("/format/preview");
  await page.locator(`[data-slot="${SLOT}"]`).click();

  await expect(page.getByText("2 races ran in it.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open on Race control" })).toHaveAttribute("href", `/race-control?slot=${encodeURIComponent(SLOT)}`);
  await expect(page.getByRole("button", { name: "Count this" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a check that can be dismissed has Dismiss, which sends what it is about; one that can't has none", async ({ page }) => {
  const newer = { level: "warn", code: "newer-race", text: "A newer race arrived for R1 H1. The race picked by hand still counts.", node: "quali", slot: SLOT, subject: SLOT };
  const fixable = { level: "warn", code: "different-pilots", text: "R1 H1 was flown by different pilots.", node: "quali", slot: SLOT };
  const writes = await answer(page, viewOf({ checks: [newer, fixable] }), () => viewOf({ checks: [fixable] }));
  await page.goto("/format/preview");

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
  await page.goto("/format/preview");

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
  const more = { after: SLOT, frame: "f1", group: null, repeats: "open", text: "Round repeats until the session is stopped" };
  await answer(page, viewOf({ races: [{ ...timed(12, "Race 2", 1), counts: true }], checks: [rerun], repeats: [more] }), () => viewOf());
  await page.goto("/format/preview");

  const chip = page.locator(`[data-slot="${SLOT}"]`);
  await expect(chip.getByLabel("needs a look")).toBeVisible();
  await expect(chip).toHaveAttribute("title", /flown again/);
  const item = page.getByRole("img", { name: more.text });
  await expect(item).toBeVisible();
  await expect(item).toHaveAttribute("title", more.text);
  const [itemBox, chipBox] = [await item.boundingBox(), await chip.boundingBox()];
  expect(itemBox.x).toBeGreaterThan(chipBox.x);
  expect(itemBox.height).toBe(chipBox.height);
  expect(errors).toEqual([]);
});

test("the check that races count nowhere opens the oldest of them on Race control, where they are placed", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const nowhere = { level: "warn", code: "unassigned", heatId: 9, text: "2 races count nowhere: put each in the race it was, on Race control." };
  await answer(page, viewOf({ checks: [nowhere] }), () => viewOf());
  await page.goto("/format/preview");

  await expect(page.getByRole("link", { name: /2 races count nowhere/ })).toHaveAttribute("href", "/race-control?heat=9");
  expect(errors).toEqual([]);
});
