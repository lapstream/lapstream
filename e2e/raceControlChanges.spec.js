// The race director's changes on the Race control page (docs/design/race-control.md, "The race
// director's changes"): taking a lap away, dragging one with and without the magnet, placing one
// by hand, counting a detection left out, nudging, and undo. Each is checked by the change the page
// sends race control, answered here; nothing reaches the server.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

// The middle of a flag's tab, where it is picked up.
async function tabOf(page, lane, label) {
  const box = await page.locator(`[data-lane='${lane}'] [data-flag='${label}'] rect`).first().boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Drags a flag `dx` px sideways in steps, as a hand would; `whileHeld` runs before letting go.
async function dragFlag(page, lane, label, dx, whileHeld = async () => {}) {
  const { x, y } = await tabOf(page, lane, label);
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) await page.mouse.move(x + (dx * step) / 8, y);
  await whileHeld();
  await page.mouse.up();
}

// The crossing the timer timed lap `n` on, from the race as the page was given it.
const crossingOf = (race, lane, n) => race.page.score.pilots[lane - 1].passes[n].crossingId;

test("Delete takes the selected lap away: its crossing stops counting", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { race, sent } = await openRaceControl(page);
  await page.locator("[data-lane='1'] [data-flag='L1']").click();
  await page.keyboard.press("Delete");
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "stop", crossingId: crossingOf(race, 1, 1) }] }]);
  expect(errors).toEqual([]);
});

test("a lap dragged with the magnet off is timed by hand where it is let go", async ({ page }) => {
  const { race, sent } = await openRaceControl(page);
  await page.keyboard.press("n");
  await expect(page.getByRole("button", { name: "Snapping" })).toHaveAttribute("aria-pressed", "false");
  const was = race.page.score.pilots[1].passes[1].atMs;
  await dragFlag(page, 2, "L1", -80, async () => {
    await expect(page.locator("[data-lane='2']")).toContainText("timed by hand");
    await shoot(page, "race-control/dragging-1280");
  });
  await expect.poll(() => sent.length).toBe(1);
  const [stop, add] = sent[0].ops;
  expect(stop).toEqual({ op: "stop", crossingId: crossingOf(race, 2, 1) });
  expect([add.op, add.pilotId, add.how]).toEqual(["add-lap", 101, "hand"]);
  expect(add.atMs).toBeLessThan(was - 5000);
  expect((add.atMs - race.page.toneAtMs) % 10).toBe(0);
});

test("with the magnet on, a lap dropped near a detection counts that detection", async ({ page }) => {
  const { race, sent } = await openRaceControl(page, { doubled: true });
  const double = race.page.crossings.at(-1);
  const ring = await page.locator(`[data-detection='crossing:${double.id}']`).boundingBox();
  const tab = await tabOf(page, 1, "L1");
  await dragFlag(page, 1, "L1", ring.x + ring.width / 2 - tab.x + 2);
  await expect.poll(() => sent).toEqual([
    {
      ops: [
        { op: "stop", crossingId: crossingOf(race, 1, 1) },
        { op: "count", crossingId: double.id },
      ],
    },
  ]);
});

test("a double-click places a lap, timed by hand, and the A key does the same with a click", async ({ page }) => {
  const { sent } = await openRaceControl(page);
  await page.keyboard.press("n");
  const plot = await page.locator("[data-lane='3'] [data-plot]").boundingBox();
  await page.mouse.dblclick(plot.x + plot.width * 0.55, plot.y + plot.height / 2);
  await page.keyboard.press("a");
  await expect(page.getByText("Click in a lane where the lap was.")).toBeVisible();
  // The hint above the lanes moves them down.
  const moved = await page.locator("[data-lane='3'] [data-plot]").boundingBox();
  await page.mouse.click(moved.x + moved.width * 0.62, moved.y + moved.height / 2);
  await expect.poll(() => sent.length).toBe(2);
  for (const { ops } of sent) expect(ops.map(({ op, pilotId, how }) => [op, pilotId, how])).toEqual([["add-lap", 102, "hand"]]);
  await expect(page.getByText("Click in a lane where the lap was.")).toHaveCount(0);
});

test("a detection left out can be counted from the side panel", async ({ page }) => {
  const { race, sent } = await openRaceControl(page, { doubled: true });
  const double = race.page.crossings.at(-1);
  await page.locator(`[data-detection='crossing:${double.id}']`).click();
  const panel = page.getByRole("complementary", { name: "The race's details" });
  await expect(panel).toContainText("Not counted: it came within the minimum lap of a lap that counts.");
  await panel.getByRole("button", { name: "Count it as a lap" }).click();
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "count", crossingId: double.id }] }]);
});

// Nudges are sent once the arrows have been left 0.7 seconds. The page's clock is stopped so that
// the tests decide when that is: on a slow machine two presses can be further apart.
const SETTLE_MS = 700;
async function stopClock(page) {
  await page.clock.install({ time: Date.now() });
  await page.clock.pauseAt(Date.now() + 1000);
}

// The change that moves `lane`'s lap `n`, straight from the timer, `ms` later, timed by hand.
const nudged = (race, lane, n, ms) => {
  const { pilotId, passes } = race.page.score.pilots[lane - 1];
  const { toneAtMs } = race.page;
  const atMs = toneAtMs + Math.round((passes[n].atMs + ms - toneAtMs) / 10) * 10;
  return { ops: [{ op: "stop", crossingId: passes[n].crossingId }, { op: "add-lap", pilotId, atMs, how: "hand" }] };
};

test("the arrows nudge the selected lap, sent as one change once they settle", async ({ page }) => {
  const { race, sent } = await openRaceControl(page);
  await stopClock(page);
  await page.locator("[data-lane='1'] [data-flag='L1']").click();
  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(SETTLE_MS - 100);
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("[data-lane='1']")).toContainText("timed by hand");
  await page.clock.runFor(SETTLE_MS - 100);
  expect(sent).toEqual([]);
  await page.clock.runFor(100);
  await expect.poll(() => sent).toEqual([nudged(race, 1, 1, 100)]);
});

test("a lap nudged and then deleted is gone: the nudge isn't sent after it", async ({ page }) => {
  const { race, sent } = await openRaceControl(page);
  await stopClock(page);
  await page.locator("[data-lane='1'] [data-flag='L1']").click();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Delete");
  await page.clock.runFor(SETTLE_MS);
  // Another change, sent after anything the nudge would have.
  await page.locator("[data-lane='2'] [data-flag='L1']").click();
  await page.keyboard.press("Delete");
  const stop = (lane) => ({ ops: [{ op: "stop", crossingId: crossingOf(race, lane, 1) }] });
  await expect.poll(() => sent).toEqual([stop(1), stop(2)]);
});

test("nudging a second lap straight after the first sends both", async ({ page }) => {
  const { race, sent } = await openRaceControl(page);
  await stopClock(page);
  await page.locator("[data-lane='1'] [data-flag='L1']").click();
  await page.keyboard.press("ArrowRight");
  await page.locator("[data-lane='2'] [data-flag='L1']").click();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => sent).toEqual([nudged(race, 1, 1, 50)]);
  await page.clock.runFor(SETTLE_MS);
  await expect.poll(() => sent).toEqual([nudged(race, 1, 1, 50), nudged(race, 2, 1, -50)]);
});

test("Ctrl+Z straight after a nudge takes the nudge back, and the change before it only the next time", async ({ page }) => {
  const changes = [{ kind: "change", attempt: 1, by: "Robin", ops: [{ op: "stop", crossingId: 2 }], atMs: Date.now() - 40_000 }];
  const { sent } = await openRaceControl(page, { changes });
  await stopClock(page);
  const lane = page.locator("[data-lane='2']");
  await lane.locator("[data-flag='L1']").click();
  await page.keyboard.press("ArrowRight");
  await expect(lane).toContainText("timed by hand");
  await page.keyboard.press("Control+z");
  await expect(lane).not.toContainText("timed by hand");
  await page.clock.runFor(SETTLE_MS);
  await page.keyboard.press("Control+z");
  await expect.poll(() => sent).toEqual([{ undo: true }]);
});

test("a lap nudged again while the first nudge saves is moved on from there, not made twice", async ({ page }) => {
  const { race, sent } = await openRaceControl(page);
  const first = nudged(race, 1, 1, 50);
  const { pilotId, atMs, how } = first.ops[1];
  // The race as the first nudge leaves it: the lap timed by hand.
  const after = structuredClone(race.page);
  after.score.pilots[0].passes[1] = { handLapId: "h1", atMs, how };
  let save;
  const saving = new Promise((resolve) => (save = resolve));
  await page.route("**/api/race-control/races/12/changes", async (route) => {
    sent.push(route.request().postDataJSON());
    await saving;
    await route.fulfill({ json: { data: after, error: null } });
  });
  await stopClock(page);
  await page.locator("[data-lane='1'] [data-flag='L1']").click();
  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(SETTLE_MS);
  await expect.poll(() => sent).toEqual([first]);
  await page.keyboard.press("ArrowRight");
  await page.clock.runFor(SETTLE_MS);
  save();
  await expect.poll(() => sent).toEqual([first, { ops: [{ op: "remove-lap", handLapId: "h1" }, { op: "add-lap", pilotId, atMs: atMs + 50, how }] }]);
});

test("the changes are listed with who made them, the next to undo marked, and Ctrl+Z undoes it", async ({ page }) => {
  const at = Date.now() - 40_000;
  const changes = [{ kind: "change", attempt: 1, by: "Robin", ops: [{ op: "stop", crossingId: 2 }], atMs: at }];
  const { sent } = await openRaceControl(page, { changes });
  const panel = page.getByRole("complementary", { name: "The race's details" });
  await expect(panel).toContainText("Stopped KPV's crossing at");
  await expect(panel).toContainText("Robin");
  await expect(panel.getByText("← Undo")).toBeVisible();
  await expect(panel.getByRole("button", { name: /Undo/ })).toHaveAttribute("title", /^Undo: stopped KPV's crossing at \d+:\d\d\.\d\d counting \(Ctrl\+Z\)$/);
  await page.keyboard.press("Control+z");
  await expect.poll(() => sent).toEqual([{ undo: true }]);
});

test("the keys leave the race alone while a dialog is open over it", async ({ page }) => {
  const changes = [{ kind: "change", attempt: 1, by: "Robin", ops: [{ op: "stop", crossingId: 2 }], atMs: Date.now() - 40_000 }];
  const { sent } = await openRaceControl(page, { heat: true, state: "ended", changes });
  await page.getByRole("button", { name: "Move…" }).click();
  await page.keyboard.press("Control+z");
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent).toEqual([]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => sent).toEqual([{ undo: true }]);
});

test("a race whose results are locked can be looked at but not changed", async ({ page }) => {
  const changes = [{ kind: "change", attempt: 1, by: "Robin", ops: [{ op: "stop", crossingId: 2 }], atMs: Date.now() - 40_000 }];
  const { sent } = await openRaceControl(page, { heat: true, state: "ended", changes, resultsLocked: { by: "Robin", at: "2026-11-16T10:00:00Z" } });
  await expect(page.getByRole("button", { name: "Add a lap" })).toHaveCount(0);
  await page.locator("[data-lane='2'] [data-flag='L1']").click();
  const panel = page.getByRole("complementary", { name: "The race's details" });
  await expect(panel).toContainText("Vortex");
  await expect(panel.getByRole("button", { name: /Don't count it|Undo|Move/ })).toHaveCount(0);
  await page.keyboard.press("Delete");
  await page.keyboard.press("Control+z");
  expect(sent).toEqual([]);
});

test("a race read back after Finalise can still be changed", async ({ page }) => {
  const { race, sent } = await openRaceControl(page, { heat: true, state: "ended" });
  await expect(page.getByRole("button", { name: "Add a lap" })).toBeVisible();
  await page.locator("[data-lane='2'] [data-flag='L1']").click();
  await page.getByRole("complementary", { name: "The race's details" }).getByRole("button", { name: /Don't count it/ }).click();
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "stop", crossingId: crossingOf(race, 2, 1) }] }]);
});
