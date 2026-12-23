// Moving a pilot to a spare timer slot on the Race control page (docs/design/race-control.md,
// "Moving a pilot to a spare timer slot"): before the start the menu at a pilot's channel offers
// the race's spares, and picking one sends the move to race control, answered here; with no spare it
// says so; and from the start on the timer slot is only shown.
const { test, expect } = require("@playwright/test");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { openRaceControl } = require("./fixtures/raceControlPage");
const { shoot } = require("./fixtures/shoot");

// Opens Vortex's menu, and answers with its timer slots.
async function timerSlotsOf(page) {
  await page.getByLabel("Vortex's channel and timer slot").click();
  return page.getByRole("dialog").getByRole("region", { name: "Timer slot" });
}

test("before the start, a pilot's menu offers the spare timer slots, and picking one moves them onto it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const { sent } = await openRaceControl(page, { state: "staged" });
  await expect(page.locator("[data-lane='2']")).not.toContainText("TS 2");
  const timerSlots = await timerSlotsOf(page);
  await expect(timerSlots.getByRole("button")).toHaveText(["2", "6spare", "7spare", "8spare"]);
  await expect(timerSlots.getByRole("button", { pressed: true })).toHaveText("2");
  await shoot(page, "race-control/before-the-start");
  await timerSlots.getByRole("button", { name: "7 spare" }).click();
  await expect.poll(() => sent).toEqual([{ kind: "seat", pilotId: 101, timerSlot: 7 }]);
  await expect(page.getByText("Vortex moved to timer slot 7")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a pilot already moved says so in their lane, and can go back to the timer slot they were moved from", async ({ page }) => {
  await openRaceControl(page, { state: "staged", moved: { seat: 1, to: 7 } });
  await expect(page.locator("[data-lane='7']").getByTitle("Timer slot 7, moved from timer slot 2")).toHaveText("TS 7");
  const timerSlots = await timerSlotsOf(page);
  await expect(timerSlots.getByRole("button")).toHaveText(["2spare", "6spare", "7", "8spare"]);
  await shoot(page, "race-control/moved");
});

test("with every timer slot in use taken, the menu says there's no spare", async ({ page }) => {
  await openRaceControl(page, { state: "staged", spares: [] });
  const timerSlots = await timerSlotsOf(page);
  await expect(timerSlots.getByRole("button")).toHaveText(["2"]);
  await expect(timerSlots).toContainText("no spare timer slot");
});

for (const state of ["racing", "ended"]) {
  test(`once ${state}, the timer slot isn't offered, and is shown only for a pilot who was moved`, async ({ page }) => {
    await openRaceControl(page, { state, moved: { seat: 1, to: 7 } });
    await expect(page.getByLabel(/^Vortex's .*timer slot/)).toHaveCount(0);
    await expect(page.locator("[data-lane='7']").getByTitle("Timer slot 7, moved from timer slot 2")).toHaveText("TS 7");
    await expect(page.locator("[data-lane='1']")).not.toContainText("TS 1");
  });
}
