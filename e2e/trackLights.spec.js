// The Track page's Lights tab: what the lights do at each moment of a race, drawn on the course, and the club's lights
// (docs/design/track-page.md, "Lights").
//
// Every route is answered here, so no light on this computer's network is asked for and nothing is saved.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { shoot } = require("./fixtures/shoot");
const { STARTER_LOOK } = require("../server/shared/looks.mjs");

const EVENT = { id: 7, name: "Example Open", isActive: 1 };
const CALM = { id: 2, name: "Calm", moments: Object.fromEntries(Object.keys(STARTER_LOOK.moments).map((moment) => [moment, { effect: "steady", colour: "#ffb070", to: "#000000", speed: 50 }])), leader: "lap" };
// Three gates and a flag, flown in order and then the first two again.
const GATES = [["g1", 0.2, 0.7], ["g2", 0.2, 0.2], ["g3", 0.8, 0.2], ["f4", 0.8, 0.7]].map(([id, x, y]) => ({ id, kind: id[0] === "g" ? "gate" : "flag", name: "", at: [x, y], orientation: 0, high: 1, raised: 0 }));
const COURSE = { id: 3, name: "Club field", events: [], course: ["g1", "g2", "g3", "f4", "g2"].map((obstacle) => ({ obstacle, level: 1, flown: "through" })), obstacles: GATES, loneTimingPoints: [], points: [], timedPoints: [], aspect: 1.6, size: null, layout: false };
const at = (obstacle) => ({ obstacle, level: 1 });
const light = (id, over = {}) => ({ id, name: `Gate ${id.slice(-1)}`, address: `192.168.1.${id.slice(-1)}`, leds: 74, place: "course", at: null, answering: true, heardAtMs: 0, ...over });

// Opens the tab of an event with nothing on its course, or `track`, with `lights` in the club's list and `near` what
// a search finds, and the picture still unless `moving`. Returns what was sent: `looks` saved, and `asked`, each other request as [what, body].
async function openLights(page, { lights = [], near = [], track, moving = false } = {}) {
  const sent = { looks: [], asked: [] };
  const state = { lights, look: STARTER_LOOK };
  const answer = (route, data) => route.fulfill({ json: { data, error: null } });
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => answer(route, [EVENT]));
  if (track) await page.route("**/api/events/7/track", (route) => answer(route, track));
  await page.route("**/api/saved-looks", (route) => answer(route, [{ id: 1, ...STARTER_LOOK }, CALM]));
  await page.route("**/api/events/7/look", (route) => {
    if (route.request().method() === "PUT") {
      state.look = route.request().postDataJSON();
      sent.looks.push(state.look);
    }
    return answer(route, state.look);
  });
  await page.route(/\/api\/lights(\/.*)?\?event=7$/, (route) => {
    const request = route.request();
    const what = new URL(request.url()).pathname.replace(/^\/api\/lights\/?/, "");
    const body = request.postDataJSON();
    if (request.method() !== "GET") sent.asked.push([what || "add", body]);
    if (request.method() === "POST" && !what) state.lights = [...state.lights, near.find(({ address }) => address === body.address)];
    const [id, replacing] = what.split("/");
    if (replacing) {
      const was = state.lights.find((each) => each.id === id);
      const takes = { [id]: { place: null, at: null }, [body.by]: { place: was.place, at: was.at } };
      state.lights = state.lights.map((each) => ({ ...each, ...takes[each.id] }));
    }
    if (request.method() === "PUT" && what !== "preview") state.lights = state.lights.map((each) => (each.id === what ? { ...each, ...body } : each));
    if (request.method() === "DELETE") state.lights = state.lights.filter(({ id }) => id !== what);
    return answer(route, { lights: state.lights, moment: "idle", ...(what === "search" && { found: near }) });
  });
  // Every frame of an effect is drawn without a graphics card here, which leaves little time for the page.
  if (!moving) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/track/lights");
  await expect(page.locator("canvas")).toBeVisible({ timeout: 20_000 });
  return sent;
}

const heading = (page, name) => page.getByRole("button", { name });

test("opening a moment shows it on the course, and a change to it is saved and kept from tab to tab", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const errors = trackConsoleErrors(page);
  const sent = await openLights(page, { track: COURSE });

  await expect(heading(page, /^Between races/), "what the course shows is open from the start").toHaveAttribute("aria-expanded", "true");
  await heading(page, /^Racing/).click();
  await heading(page, /^Racing/).click();
  await expect(heading(page, /^Racing/), "and one always is").toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("Showing: Racing")).toBeVisible();
  await page.getByLabel("Effect").selectOption("Chase");
  await page.getByLabel("Colour", { exact: true }).fill("#ff0000");
  await expect.poll(() => sent.looks.at(-1)?.moments.racing).toMatchObject({ effect: "chase", colour: "#ff0000" });
  expect(sent.looks.at(-1).moments.idle).toEqual(STARTER_LOOK.moments.idle);
  await expect(page.getByLabel("Look", { exact: true })).toContainText("Club night, changed");
  await shoot(page, "track-lights/look");
  // On a laptop the page never scrolls.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);

  await page.getByRole("link", { name: "Layout", exact: true }).click();
  await expect(page.locator("svg.touch-none")).toBeVisible();
  await page.getByRole("link", { name: "Lights", exact: true }).click();
  await expect(heading(page, /^Racing/)).toContainText("Chase");
  expect(errors).toEqual([]);
});

test("choosing another look asks before it takes the place of changes nobody has saved", async ({ page }) => {
  const sent = await openLights(page);
  const looks = page.getByLabel("Look", { exact: true });
  await looks.selectOption("Calm");
  await expect.poll(() => sent.looks.at(-1)).toEqual({ name: CALM.name, moments: CALM.moments, leader: CALM.leader });

  await heading(page, /^Finish/).click();
  await page.getByLabel("Effect").selectOption("Rainbow");
  await expect.poll(() => sent.looks.length).toBe(2);
  page.once("dialog", (dialog) => dialog.dismiss());
  await looks.selectOption("Club night");
  await expect(heading(page, /^Finish/)).toContainText("Rainbow");
  expect(sent.looks).toHaveLength(2);
});

test("a sample race goes through the moments, and stops when it is asked to", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  await openLights(page, { moving: true });
  await heading(page, "Play a sample race").click();
  await expect(page.getByText("The race is staged.", { exact: true }), "with no lights there is nothing to follow it").toBeVisible();
  await expect(page.getByText("Counting down.")).toBeVisible({ timeout: 10_000 });
  await heading(page, "Stop the sample race").click();
  await expect(page.getByText("Showing: Between races")).toBeVisible();
});

test("lights that a search finds are flashed and added, and one is taken out of use", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const errors = trackConsoleErrors(page);
  const near = [light("a1"), light("a2", { name: "WLED" })];
  const sent = await openLights(page, { near });
  await expect(heading(page, "Show on your lights")).toHaveCount(0);

  await heading(page, /^Your lights/).click();
  await heading(page, "Find lights").click();
  await heading(page, "Flash Gate 1").click();
  await heading(page, "Add them all").click();
  await expect(heading(page, /^Your lights/)).toContainText("2");
  await expect(page.getByText(/new lights? (were )?found/)).toHaveCount(0);
  expect(sent.asked).toEqual([["search", {}], ["flash", { address: "192.168.1.1" }], ["add", { address: "192.168.1.1" }], ["add", { address: "192.168.1.2" }]]);

  // One still called what WLED calls them all goes by its hardware address.
  await heading(page, "Light A2").click();
  await shoot(page, "track-lights/lights");
  await page.getByLabel("Where it is").selectOption("Not in use");
  await expect(page.getByRole("heading", { name: "Not in use" })).toBeVisible();
  expect(sent.asked.at(-1)).toEqual(["a2", { place: null, at: null }]);

  expect(errors).toEqual([]);
});

test("the real lights show what the page does once asked to, a sample race too, until it is turned off or a race starts", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const sent = await openLights(page, { lights: [light("a1")], track: COURSE, moving: true });
  const real = heading(page, "Show on your lights");
  const last = () => sent.asked.at(-1);
  await heading(page, /^Finish/).click();
  expect(sent.asked, "nothing is changed by looking").toEqual([]);
  await real.click();
  await expect.poll(last).toEqual(["preview", { moment: "finish", sampleMs: null }]);
  await expect(page.getByText("Showing: Finish, on your lights too")).toBeVisible();
  await heading(page, /^Racing/).click();
  await expect.poll(last).toEqual(["preview", { moment: "racing", sampleMs: null }]);

  await heading(page, "Play a sample race").click();
  await expect.poll(() => last()[1]?.sampleMs).toBeGreaterThanOrEqual(0);
  await expect(page.getByText("Your lights are following it.")).toBeVisible();
  await expect(page.locator("li button[aria-expanded=true]"), "no moment's settings are open under another's lights").toHaveCount(0);
  await shoot(page, "track-lights/sample-race");
  await heading(page, "Stop the sample race").click();
  await expect.poll(last).toEqual(["preview", { moment: "racing", sampleMs: null }]);
  await expect(heading(page, /^Racing/), "what was open is again").toHaveAttribute("aria-expanded", "true");

  await real.click();
  await expect.poll(last).toEqual(["preview", null]);
  await heading(page, "Play a sample race").click();
  await expect(page.getByText("Your lights aren't following: click Show on your lights.")).toBeVisible();
  await shoot(page, "track-lights/sample-race-not-followed");
  await heading(page, "Stop the sample race").click();
  await real.click();
  await expect(real).toHaveAttribute("aria-pressed", "true");
  await page.route("**/api/lights/preview?event=7", (route) => route.fulfill({ status: 409, json: { data: null, error: { message: "A race is on, so the lights are following that.", code: "RACE_ON" } } }));
  await heading(page, /^Finish/).click();
  await expect(page.getByText("A race is on, so the lights are following that.")).toBeVisible();
  await expect(real).toHaveAttribute("aria-pressed", "false");
});

test("a light in use that isn't answering is counted on the folded heading", async ({ page }) => {
  await openLights(page, { lights: [light("a1"), light("a2", { answering: false }), light("a3", { answering: false, place: null })] });
  await expect(heading(page, /^Your lights/)).toContainText("3, 1 not answering");
});

test("lights are matched to gates as each flashes, and Layout shows which gates have one", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const errors = trackConsoleErrors(page);
  const lights = [light("a1"), light("a2"), light("a3", { answering: false }), light("a4", { place: "stands" }), light("a5")];
  const sent = await openLights(page, { lights, track: COURSE });
  const matching = page.getByRole("region", { name: "Matching lights to gates" });
  const placed = () => sent.asked.filter(([what]) => /^a\d$/.test(what));

  await heading(page, /^Your lights/).click();
  await heading(page, "Match lights to gates").click();
  await expect(matching).toContainText("Gate 1 is flashing.");
  await expect.poll(() => sent.asked.at(-1)).toEqual(["flash", { id: "a1" }]);
  await expect(page.locator('[data-obstacle="g2"]')).toHaveText("2, 5");
  await page.locator('[data-obstacle="g2"]').click();
  await expect(matching).toContainText("Gate 2 is flashing.");
  await shoot(page, "track-lights/matching");
  await matching.getByLabel("Or choose its gate from a list").selectOption("4. Flag");
  // Neither the one that isn't answering nor the one at the launch stands is asked about.
  await expect(matching).toContainText("Gate 5 is flashing.");
  await matching.getByRole("button", { name: "Skip this light" }).click();
  await expect(matching).toHaveCount(0);
  expect(placed()).toEqual([["a1", { place: "course", at: at("g2") }], ["a2", { place: "course", at: at("f4") }]]);

  await expect(heading(page, "Gate 1 2, 5. Gate")).toBeVisible();
  await page.getByRole("link", { name: "Layout", exact: true }).click();
  await expect(page.getByRole("img", { name: "Has an LED light" })).toHaveCount(3);
  expect(errors).toEqual([]);
});

test("a spare takes the place of a light that has stopped answering", async ({ page }) => {
  const lights = [light("a1", { at: at("g3"), answering: false }), light("a2", { at: at("g1") }), light("a3", { place: null })];
  const sent = await openLights(page, { lights, track: COURSE });
  await heading(page, /^Your lights/).click();
  await heading(page, "Gate 1 3. Gate · Not answering").click();
  await heading(page, "Replace it").click();
  await page.getByRole("dialog").getByRole("button", { name: "Use Gate 3" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent.asked).toEqual([["a1/replace", { by: "a3" }]]);
  await expect(heading(page, "Gate 3 3. Gate")).toBeVisible();
  await expect(heading(page, /^Your lights/)).toContainText("3");
});

test("what happens when a pilot leads is part of the look, and says when no light is on a gate", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const sent = await openLights(page, { lights: [light("a1")], track: COURSE, moving: true });
  await heading(page, /^When a pilot leads/).click();
  await expect(page.getByText("Showing: Racing")).toBeVisible();
  await expect(page.getByText(/None of your lights is matched to a gate/)).toBeVisible();
  await heading(page, "Play a sample race").click();
  await expect(page.getByText("The red pilot is leading.")).toBeVisible({ timeout: 25_000 });
  await shoot(page, "track-lights/leader");
  await page.getByLabel(/leader's video channel/).selectOption("All of them, at the end of each lap");
  await expect.poll(() => sent.looks.at(-1)?.leader).toBe("lap");
  await expect(page.getByText(/None of your lights is matched to a gate/)).toHaveCount(0);
});
