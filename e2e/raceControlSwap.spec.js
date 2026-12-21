// Swapping a receiver on the Race control page (docs/design/race-control.md, "Swapping a
// receiver"): while racing, a pilot's receiver offers the race's spares, and picking one sends the
// move to race control, answered here; a lane swapped mid-race draws each receiver in turn with the
// swap marked; with no spare the menu says so; and once the race is over the receiver is only
// shown.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

test("while racing, a pilot's receiver offers the spares, and picking one moves them onto it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { sent } = await openRaceControl(page);
  const timerSlot = page.getByLabel("Vortex's receiver");
  await expect(timerSlot).toHaveValue("2");
  await expect(timerSlot.locator("option")).toHaveText(["Rx 2", "Move to receiver 6", "Move to receiver 7", "Move to receiver 8"]);
  await timerSlot.selectOption("7");
  await expect.poll(() => sent).toEqual([{ ops: [{ op: "move", pilotId: 101, to: 7 }] }]);
  expect(errors).toEqual([]);
});

test("a lane swapped mid-race draws each receiver in turn, marks the swap, and lists the change", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await openRaceControl(page, { swapped: { seat: 1, to: 7, afterMs: 40_000 } });
  const lane = page.locator("[data-lane='7']");
  await expect(lane.locator("[data-swap='7']")).toContainText("Receiver 7");
  await expect(page.getByLabel("Vortex's receiver")).toHaveValue("7");
  await expect(page.getByText("Moved Vortex from receiver 2 to receiver 7 at 0:40.00")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveAttribute("title", "End the move of Vortex to receiver 7 (Ctrl+Z)");
  await expect(page.getByLabel("Vortex's receiver").locator("option")).toHaveText(["Rx 7", "Move to receiver 6", "Move to receiver 8"]);
  await shoot(page, "race-control/swapped-lane");
  expect(errors).toEqual([]);
});

test("with every receiver in use taken, the receiver's menu says there's no spare", async ({ page }) => {
  await openRaceControl(page, { spares: [] });
  await expect(page.getByLabel("Vortex's receiver").locator("option")).toHaveText(["Rx 2", "No spare receiver"]);
});

test("once the race is over, the receiver isn't offered, and is shown only for a pilot who was moved", async ({ page }) => {
  await openRaceControl(page, { state: "ended", swapped: { seat: 1, to: 7, afterMs: 40_000 } });
  await expect(page.getByLabel("Vortex's receiver")).toHaveCount(0);
  await expect(page.locator("[data-lane='7']")).toContainText("Rx 7");
  await expect(page.locator("[data-lane='1']")).not.toContainText("Rx 1");
});
