// Swapping a timer slot on the Race control page (docs/design/race-control.md, "Swapping a
// timer slot"): while racing, a pilot's timer slot offers the race's spares, and picking one sends
// the move to race control, answered here; a lane swapped mid-race draws each timer slot in turn
// with the swap marked; with no spare the menu says so; and once the race is over the timer slot is
// only shown.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

test("while racing, a pilot's timer slot offers the spares, and picking one moves them onto it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { sent } = await openRaceControl(page);
  const timerSlot = page.getByLabel("Vortex's timer slot");
  await expect(timerSlot).toHaveValue("2");
  await expect(timerSlot).toHaveAttribute("title", /^Timer slot 2:/);
  await expect(timerSlot.locator("option")).toHaveText(["TS 2", "Move to timer slot 6", "Move to timer slot 7", "Move to timer slot 8"]);
  await timerSlot.selectOption("7");
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "move", pilotId: 101, to: 7 }] }]);
  expect(errors).toEqual([]);
});

test("a lane swapped mid-race draws each timer slot in turn, marks the swap, and lists the change", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openRaceControl(page, { swapped: { seat: 1, to: 7, afterMs: 40_000 } });
  const lane = page.locator("[data-lane='7']");
  await expect(lane.locator("[data-swap='7']")).toContainText("Timer slot 7");
  await expect(page.getByLabel("Vortex's timer slot")).toHaveValue("7");
  await expect(page.getByText("Moved Vortex from timer slot 2 to timer slot 7 at 0:40.00")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveAttribute("title", "End the move of Vortex to timer slot 7 (Ctrl+Z)");
  await expect(page.getByLabel("Vortex's timer slot").locator("option")).toHaveText(["TS 7", "Move to timer slot 6", "Move to timer slot 8"]);
  await shoot(page, "race-control/swapped-lane");
  expect(errors).toEqual([]);
});

test("with every timer slot in use taken, the timer slot's menu says there's no spare", async ({ page }) => {
  await openRaceControl(page, { spares: [] });
  await expect(page.getByLabel("Vortex's timer slot").locator("option")).toHaveText(["TS 2", "No spare timer slot"]);
});

test("once the race is over, the timer slot isn't offered, and is shown only for a pilot who was moved", async ({ page }) => {
  await openRaceControl(page, { state: "ended", swapped: { seat: 1, to: 7, afterMs: 40_000 } });
  await expect(page.getByLabel("Vortex's timer slot")).toHaveCount(0);
  await expect(page.locator("[data-lane='7']").getByTitle("Moved to timer slot 7")).toHaveText("TS 7");
  await expect(page.locator("[data-lane='1']")).not.toContainText("TS 1");
});

test("in a re-run, a pilot moved before it is shown staying on the spare, and the move can still be undone", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openRaceControl(page, { swapped: { seat: 1, to: 7, afterMs: -300_000 } });
  await expect(page.getByLabel("Vortex's timer slot")).toHaveValue("7");
  await expect(page.getByText("Vortex stays on timer slot 7, where they were moved before the re-run")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveAttribute("title", "End the move of Vortex to timer slot 7 (Ctrl+Z)");
  await shoot(page, "race-control/swap-kept");
  expect(errors).toEqual([]);
});
