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
const CALM = { id: 2, name: "Calm", moments: Object.fromEntries(Object.keys(STARTER_LOOK.moments).map((moment) => [moment, { effect: "steady", colour: "#ffb070", to: "#000000", speed: 50 }])) };
const light = (id, over = {}) => ({ id, name: `Gate ${id.slice(-1)}`, address: `192.168.1.${id.slice(-1)}`, leds: 74, place: "course", answering: true, heardAtMs: 0, ...over });

// Opens the tab with `lights` in the club's list and `near` what a search finds, and the lights still unless
// `moving`. Returns what was sent: `looks` saved, and `asked`, each other request as [what, body].
async function openLights(page, { lights = [], near = [], moving = false } = {}) {
  const sent = { looks: [], asked: [] };
  const state = { lights, look: STARTER_LOOK };
  const answer = (route, data) => route.fulfill({ json: { data, error: null } });
  await signInAsAdmin(page);
  await page.route("**/api/events", (route) => answer(route, [EVENT]));
  await page.route("**/api/saved-looks", (route) => answer(route, [{ id: 1, ...STARTER_LOOK }, CALM]));
  await page.route("**/api/events/7/look", (route) => {
    if (route.request().method() === "PUT") {
      state.look = route.request().postDataJSON();
      sent.looks.push(state.look);
    }
    return answer(route, state.look);
  });
  await page.route(/\/api\/lights(\/.*)?$/, (route) => {
    const request = route.request();
    const what = new URL(request.url()).pathname.replace(/^\/api\/lights\/?/, "");
    const body = request.postDataJSON();
    if (request.method() !== "GET") sent.asked.push([what || "add", body]);
    if (request.method() === "POST" && !what) state.lights = [...state.lights, near.find(({ address }) => address === body.address)];
    if (request.method() === "PUT") state.lights = state.lights.map((each) => (each.id === what ? { ...each, ...body } : each));
    if (request.method() === "DELETE") state.lights = state.lights.filter(({ id }) => id !== what);
    return answer(route, { lights: state.lights, moment: "idle", shown: null, ...(what === "search" && { found: near }) });
  });
  // Every frame of an effect is drawn without a graphics card here, which leaves little time for the page.
  if (!moving) await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/track/7/lights");
  await expect(page.locator("canvas")).toBeVisible({ timeout: 20_000 });
  return sent;
}

const heading = (page, name) => page.getByRole("button", { name });

test("opening a moment shows it on the course, and a change to it is saved and kept from tab to tab", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const errors = trackConsoleErrors(page);
  const sent = await openLights(page);

  await heading(page, /^Racing/).click();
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
  await expect.poll(() => sent.looks.at(-1)).toEqual({ name: CALM.name, moments: CALM.moments });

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
  await expect(page.getByText("The race is staged.")).toBeVisible();
  await expect(page.getByText("Counting down.")).toBeVisible({ timeout: 10_000 });
  await heading(page, "Stop the sample race").click();
  await expect(page.getByText("Showing: Between races")).toBeVisible();
});

test("lights that a search finds are flashed and added, and one is taken out of use", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  const errors = trackConsoleErrors(page);
  const near = [light("a1"), light("a2", { name: "WLED" })];
  const sent = await openLights(page, { near });
  await expect(heading(page, "Show this on your lights")).toHaveCount(0);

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
  expect(sent.asked.at(-1)).toEqual(["a2", { place: null }]);

  await heading(page, "Show this on your lights").click();
  await expect.poll(() => sent.asked.at(-1)).toEqual(["show", { eventId: 7, moment: "idle" }]);
  expect(errors).toEqual([]);
});

test("a light in use that isn't answering is counted on the folded heading", async ({ page }) => {
  await openLights(page, { lights: [light("a1"), light("a2", { answering: false }), light("a3", { answering: false, place: null })] });
  await expect(heading(page, /^Your lights/)).toContainText("3, 1 not answering");
});
