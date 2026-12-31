// Choosing a format for an event without one: what a template asks about the event's disciplines and classes before it is
// built. The server's answers are given here, as its own tests cover how it pairs them.
const { test, expect } = require("@playwright/test");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const format = (key, name) => ({ key, name, description: `${name} for everyone.`, sessions: ["Finals"], disciplines: 1 });
// What a format's picture is drawn from: nothing in it here.
const EMPTY = { graph: { nodes: {}, frames: [] }, sessions: [], entered: { pilotIds: [] }, categories: [], madeUpPilots: [], brackets: [], evaluation: { checks: [], runningOrder: { slots: [], repeats: [] }, nodes: {} } };
const ELITE = {
  questions: [{ id: "class:Elite", text: "Who do Elite pilots race with?", options: [{ value: "Pro", label: "Pro" }, { value: "Sport", label: "Sport" }] }],
  notes: ["Tinywhoop will be added to the event's disciplines.", "Want separate races for Elite? Choose who they race with for now, then add their own races on the canvas once the format is built."],
};

test("a format can be built once what it asks is answered, and is sent the answers", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const sent = [];
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await signInAsAdmin(page);
  await page.route("**/api/events/active", (route) => reply(route, { id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", (route) => reply(route, []));
  await page.route("**/api/events/1/format", (route) => reply(route, null));
  await page.route("**/api/format-presets", (route) => reply(route, [format("plain", "One final"), format("split", "Split by class")]));
  await page.route("**/api/format-presets/*/format", (route) => reply(route, EMPTY));
  await page.route("**/api/format-templates", (route) => reply(route, []));
  await page.route("**/api/events/1/format/template*", (route) => {
    if (route.request().method() === "POST") {
      sent.push(route.request().postDataJSON());
      return reply(route, null);
    }
    return reply(route, route.request().url().includes("preset=split") ? ELITE : { questions: [], notes: [] });
  });
  await page.goto("/format");
  const build = page.getByRole("button", { name: "Use this format" });
  await expect(build).toBeEnabled();

  await page.getByRole("button", { name: "Split by class" }).click();
  await expect(page.getByText("Tinywhoop will be added")).toBeVisible();
  await expect(build).toBeDisabled();
  await page.getByRole("group", { name: "Who do Elite pilots race with?" }).getByRole("button", { name: "Sport" }).click();
  await shoot(page, "format-start-questions");
  await build.click();
  await expect.poll(() => sent).toEqual([{ preset: "split", answers: { "class:Elite": "Sport" } }]);

  await page.getByRole("button", { name: "One final" }).click();
  await expect(page.getByText("Who do Elite pilots race with?")).toBeHidden();
  await expect(build).toBeEnabled();
  expect(errors).toEqual([]);
});
