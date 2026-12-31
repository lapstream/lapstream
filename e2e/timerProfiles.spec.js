// The Timing page's profiles (docs/design/timing-page.md, "Profiles"): the active event's named and changed in the page's
// bar, made, renamed and deleted in its dialogs, and what a timer's settings say of where its levels are saved.
// The profiles are answered in the test: a change to them, sent, would change the levels of whatever server the
// tests run against.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");
const { feedSockets, controlFrame } = require("./fixtures/feedSockets");
const { controlStatus, timerStatus } = require("./fixtures/raceBarStatus");
const { RUNNING, STOPPED, YOURS, DEFAULT_PROFILE, answerProfiles, answerSettings, answerTimers, fpvgateTimer } = require("./fixtures/timingPage");

const SPORTS_HALL = { id: 2, name: "Sports hall", inUse: true, otherEvents: ["Winter Whoops", "Spring Cup"] };
const SPARE = { ...DEFAULT_PROFILE, inUse: false };
const using = (profiles, used) => profiles.map((profile) => ({ ...profile, inUse: profile.id === used }));

const picker = (page) => page.getByLabel("Profile", { exact: true });
// By its heading: the app's dialogs have no accessible name.
const dialogOf = (page, name) => page.getByRole("dialog").filter({ has: page.getByRole("heading", { name, exact: true }) });
const button = (page, name) => page.getByRole("button", { name, exact: true });

// The Timing page of an event with an FPVGate on the start/finish line, on one of `profiles`, `state` race control's
// settings and `onChange` as answerProfiles has it. `changes` keeps each change sent.
async function openTiming(page, { profiles = [DEFAULT_PROFILE], onChange, state = STOPPED, timers = [fpvgateTimer()] }) {
  await signInAsAdmin(page);
  const errors = trackConsoleErrors(page);
  const usedIn = (list) => list.find(({ inUse }) => inUse).id;
  const settings = { source: "race-control", ...state, raceControlTimers: [YOURS.fpvgate], raceControlProfile: usedIn(profiles) };
  await answerSettings(page, settings);
  await answerTimers(page, timers, null, () => settings.raceControlProfile);
  const changes = await answerProfiles(page, profiles, (change) => {
    const next = onChange(change);
    settings.raceControlProfile = usedIn(next);
    return next;
  });
  await page.goto("/timing");
  await expect(page.getByRole("tabpanel")).toBeVisible({ timeout: 15_000 });
  return { changes, errors };
}

test("the only profile is named, and a new one is a copy of it that the event uses straight away", async ({ page }) => {
  const { changes, errors } = await openTiming(page, {
    onChange: ([, , { name }]) => [SPARE, { id: 2, name, inUse: true, otherEvents: [] }],
  });
  await expect(page.getByText("Profile Default")).toBeVisible();
  await expect(picker(page)).toHaveCount(0);

  await button(page, "New profile").click();
  const dialog = dialogOf(page, "New profile");
  await expect(dialog).toContainText("It starts as a copy of Default");
  await expect(dialog.getByRole("button", { name: "Make the profile" })).toBeDisabled();
  await dialog.getByLabel("Name").fill("Sports hall");
  await dialog.getByLabel("Name").press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(picker(page).locator("option:checked")).toHaveText("Sports hall");
  expect(changes).toEqual([["POST", "", { name: "Sports hall" }]]);
  expect(errors).toEqual([]);
});

test("choosing another profile reads the timers again, with its levels and what they need", async ({ page }) => {
  const [before, after] = [fpvgateTimer(), { ...fpvgateTimer(), measureAgain: true }];
  after.setup.timerSlots = after.setup.timerSlots.map((timerSlot) => ({ ...timerSlot, threshold: 77 }));
  const listed = [before];
  await feedSockets(page, controlFrame(controlStatus({ timer: timerStatus({ key: "timer 3", name: "FPVGate 1" }) })));
  const { changes, errors } = await openTiming(page, {
    profiles: using([DEFAULT_PROFILE, SPORTS_HALL], 1),
    state: RUNNING,
    timers: listed,
    onChange: () => {
      listed[0] = after;
      return using([DEFAULT_PROFILE, SPORTS_HALL], 2);
    },
  });
  const enter = page.getByLabel("Timer slot 1's default enter");
  await expect(enter).toBeEnabled();
  await expect(enter).not.toHaveValue("77");
  await expect(page.getByText("measure them again")).toHaveCount(0);

  await picker(page).selectOption("Sports hall");
  await expect(enter).toHaveValue("77");
  await expect(page.getByRole("tabpanel")).toContainText("The gain has changed, which changes the backgrounds. Switch off every drone and measure them again.");
  await expect(page.getByRole("tab", { name: /FPVGate 1/ })).toContainText("Measure again");
  await expect(page.getByRole("tabpanel")).toContainText("saved in the Sports hall profile, which 2 other events also use. A change here changes them too.");
  expect(changes.map(([method, path]) => [method, path])).toEqual([["POST", "/2/use"]]);
  await shoot(page, "timing/profile-measure-again");
  expect(errors).toEqual([]);
});

test("the profile can't be changed over something typed and not saved, or while a race is on", async ({ page }) => {
  const sockets = await feedSockets(page, controlFrame(controlStatus()));
  const { errors } = await openTiming(page, { profiles: [SPARE, SPORTS_HALL], state: RUNNING });
  await expect(picker(page)).toBeEnabled();
  const enter = page.getByLabel("Timer slot 1's default enter");
  const saved = await enter.inputValue();
  await enter.fill("91");
  await expect(picker(page)).toBeDisabled();
  await expect(button(page, "New profile")).toBeDisabled();
  await expect(page.getByText("Save your changes below before you change the profile.")).toBeVisible();
  await enter.fill(saved);
  await expect(picker(page)).toBeEnabled();

  sockets.send(controlFrame(controlStatus({ state: "racing" })));
  await expect(picker(page)).toBeDisabled();
  await expect(page.getByText("You can change the profile when the race is over.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a profile is renamed in its place, and deleting one that other events use asks what they should use instead", async ({ page }) => {
  const outdoors = { id: 3, name: "Outdoors", inUse: false, otherEvents: ["Summer League"] };
  const { changes, errors } = await openTiming(page, {
    profiles: [SPARE, SPORTS_HALL, outdoors],
    onChange: ([method]) => (method === "PATCH" ? [{ ...SPARE, name: "Clubhouse" }, SPORTS_HALL, outdoors] : [{ ...SPARE, name: "Clubhouse", otherEvents: ["Summer League"] }, SPORTS_HALL]),
  });
  await button(page, "Manage profiles").click();
  const manage = dialogOf(page, "Manage profiles");
  await expect(manage.getByRole("listitem").nth(1)).toContainText("In use at this event, and by Winter Whoops and Spring Cup");
  await expect(manage.getByRole("button", { name: "Delete Sports hall" })).toBeDisabled();
  await shoot(page, "timing/manage-profiles");

  await manage.getByRole("button", { name: "Rename Default" }).click();
  await manage.getByLabel("New name for Default").fill("Clubhouse");
  await manage.getByRole("button", { name: "Save" }).click();
  await expect(manage.getByRole("listitem").first()).toContainText("Clubhouse");

  await manage.getByRole("button", { name: "Delete Outdoors" }).click();
  const asked = dialogOf(page, "Delete Outdoors?");
  const instead = asked.getByLabel("Summer League uses it. Which profile should it use instead?");
  await expect(instead.locator("option:checked")).toHaveText("Sports hall");
  await instead.selectOption("Clubhouse");
  await asked.getByRole("button", { name: "Delete the profile" }).click();
  await expect(manage.getByRole("listitem")).toHaveCount(2);
  expect(changes.map(([method, path]) => [method, path])).toEqual([["PATCH", "/1"], ["DELETE", "/3?instead=1"]]);
  expect(changes[0][2]).toEqual({ name: "Clubhouse" });
  expect(errors).toEqual([]);
});
