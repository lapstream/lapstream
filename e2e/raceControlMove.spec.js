// Moving a pilot to a spare timer slot on the Race control page (docs/design/race-control.md,
// "Moving a pilot to a spare timer slot"): before the start a pilot's timer slot offers the race's
// spares, and picking one sends the move to race control, answered here; with no spare the menu
// says so; and from the start on the timer slot is only shown.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

test("before the start, a pilot's timer slot offers the spares, and picking one moves them onto it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { sent } = await openRaceControl(page, { state: "staged" });
  const timerSlot = page.getByLabel("Vortex's timer slot");
  await expect(timerSlot).toHaveValue("2");
  await expect(timerSlot.locator("option")).toHaveText(["TS 2", "Move to timer slot 6", "Move to timer slot 7", "Move to timer slot 8"]);
  await shoot(page, "race-control/before-the-start");
  await timerSlot.selectOption("7");
  await expect.poll(() => sent).toEqual([{ kind: "seat", pilotId: 101, timerSlot: 7 }]);
  expect(errors).toEqual([]);
});

test("a pilot already moved can go back to the timer slot they were moved from", async ({ page }) => {
  await openRaceControl(page, { state: "staged", moved: { seat: 1, to: 7 } });
  const timerSlot = page.getByLabel("Vortex's timer slot");
  await expect(timerSlot).toHaveAttribute("title", /moved from timer slot 2/);
  await expect(timerSlot.locator("option")).toHaveText(["TS 7", "Move to timer slot 2", "Move to timer slot 6", "Move to timer slot 8"]);
  await shoot(page, "race-control/moved");
});

test("with every timer slot in use taken, the timer slot's menu says there's no spare", async ({ page }) => {
  await openRaceControl(page, { state: "staged", spares: [] });
  await expect(page.getByLabel("Vortex's timer slot").locator("option")).toHaveText(["TS 2", "No spare timer slot"]);
});

for (const state of ["racing", "ended"]) {
  test(`once ${state}, the timer slot isn't offered, and is shown only for a pilot who was moved`, async ({ page }) => {
    await openRaceControl(page, { state, moved: { seat: 1, to: 7 } });
    await expect(page.getByLabel("Vortex's timer slot")).toHaveCount(0);
    await expect(page.locator("[data-lane='7']").getByTitle("Timer slot 7, moved from timer slot 2")).toHaveText("TS 7");
    await expect(page.locator("[data-lane='1']")).not.toContainText("TS 1");
  });
}
