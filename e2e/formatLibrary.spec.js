// The format library on the Format page: saving an event's format to it, opening what is in it, and what a template and a
// built-in format let you do. Its answers are given here, as the server's own tests cover what each change makes.
const fs = require("node:fs/promises");
const { test, expect } = require("@playwright/test");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const EVENT = { id: 1, name: "Winter Open", isActive: 1, hasFormat: true, createdAt: "2026-03-01 10:00:00" };
const PRESETS = [
  { key: "one-final", name: "One final", description: "Everyone qualifies for one final.", sessions: ["Finals"], disciplines: 1 },
  { key: "practice", name: "Practice", description: "For a quiet evening.", sessions: ["Practice"], disciplines: 1 },
];

// A format of one session, `kind` being what only one kind of format has.
const viewOf = (name, kind) => ({
  version: 1,
  undo: null,
  note: null,
  savedAt: null,
  graph: { nodes: {}, frames: [{ id: "f1", nodes: [] }] },
  sessions: [{ frame: "f1", name: `${name} session`, sessionId: 1, raceType: null }],
  entered: { pilotIds: [], disciplines: [{ key: "out", name: null, pilotIds: [] }], classes: [], classOf: {} },
  madeUpPilots: [],
  brackets: [],
  slotRaces: {},
  evaluation: { checks: [], runningOrder: { slots: [], repeats: [] }, nodes: {} },
  ...kind,
});

// A library holding `templates`, and the requests sent to change it.
async function answer(page, templates) {
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  const refuse = (route, status, code) => route.fulfill({ status, json: { data: null, error: { code, message: code } } });
  const held = { templates, sent: [] };
  await signInAsAdmin(page);
  await page.route("**/api/pilots", (route) => reply(route, []));
  await page.route("**/api/events", (route) => reply(route, [EVENT]));
  await page.route("**/api/events/active", (route) => reply(route, EVENT));
  await page.route("**/api/events/1/format", (route) => reply(route, viewOf("Winter Open", { eventId: 1 })));
  await page.route("**/api/format-presets", (route) => reply(route, PRESETS));
  await page.route("**/api/format-presets/*/format", (route) => {
    const { key, name } = PRESETS.find((p) => route.request().url().includes(p.key));
    return reply(route, viewOf(name, { eventId: null, version: null, template: { id: null, preset: key, name } }));
  });
  await page.route("**/api/format-templates", (route) => {
    if (route.request().method() === "GET") return reply(route, held.templates);
    const body = route.request().postDataJSON();
    held.sent.push(body);
    if (body.name && !body.replace && held.templates.some((t) => t.name === body.name)) return refuse(route, 400, "DUPLICATE");
    if (body.file) {
      held.templates = [...held.templates, { id: 9, name: "Club night (2)", description: "Theirs.", sessions: [], disciplines: 1 }];
      return reply(route, { id: 9, templates: held.templates });
    }
    if (!body.preset) return reply(route, { id: 7, templates: held.templates });
    held.templates = [...held.templates, { id: 8, name: "Practice (copy)", description: null, sessions: [], disciplines: 1 }];
    return reply(route, { id: 8, templates: held.templates });
  });
  await page.route("**/api/format-templates/7/file", (route) => reply(route, { lapstreamFormat: 1, name: "Club night", graph: {} }));
  await page.route("**/api/format-templates/*", (route) => {
    const id = Number(route.request().url().split("/").pop());
    if (route.request().method() === "DELETE") held.templates = held.templates.filter((t) => t.id !== id);
    else Object.assign(held.templates.find((t) => t.id === id), route.request().postDataJSON());
    return reply(route, { templates: held.templates });
  });
  await page.route("**/api/format-templates/file", (route) => {
    if (route.request().postDataJSON().file === "newer") return refuse(route, 400, "This file is newer than yours.");
    return reply(route, { name: "Club night", description: "Theirs.", madeWith: "0.6.1", sessions: [], disciplines: 1, isTaken: true, view: viewOf("Club night", {}) });
  });
  await page.route("**/api/format-templates/*/format", (route) => {
    const { id, name } = held.templates.find((t) => route.request().url().includes(`/${t.id}/`));
    return reply(route, viewOf(name, { eventId: null, template: { id, preset: null, name } }));
  });
  return held;
}

const clubNight = () => [{ id: 7, name: "Club night", description: null, sessions: ["Finals"], disciplines: 1 }];
const button = (scope, name) => scope.getByRole("button", { name, exact: true });

test("an event's format is saved to the library, over one that has the name only once that is agreed", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, clubNight());
  await page.goto("/format");
  await button(page, "Winter Open").click();
  await button(page, "Save this to the library").click();
  const name = page.getByRole("textbox", { name: "Name in the library" });
  await expect(name).toHaveValue("Winter Open");
  await name.fill("Club night");
  await name.press("Enter");
  await expect(page.getByText("You already have a format called Club night.")).toBeVisible();
  await button(page, "Replace it").click();
  await expect(page.getByText("Saved Club night to the library")).toBeVisible();
  await expect(name).toBeHidden();
  const asked = { eventId: 1, name: "Club night" };
  expect(held.sent).toEqual([{ ...asked, replace: false }, { ...asked, replace: true }]);
  expect(errors.filter((text) => !/400/.test(text))).toEqual([]);
});

test("a built-in format opens from the library to be looked at, and its copy to be edited", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, clubNight());
  await page.goto("/format/preview");
  await button(page, "Winter Open").click();
  await button(page, "Format library").click();
  const library = page.getByRole("dialog", { name: "Format library" });
  await library.getByRole("textbox", { name: "Find a format" }).fill("quiet");
  await expect(button(library, "Club night")).toBeHidden();
  await button(library, "Practice").click();
  await expect(library.getByText("Sessions: Practice.")).toBeVisible();
  await shoot(page, "format-library");
  await button(library, "Open").click();

  await expect(library).toBeHidden();
  await expect(page).toHaveURL(/\/format\/preview\?builtin=practice$/);
  await expect(page.getByRole("button", { name: "Practice session" })).toBeVisible();
  await expect(page.getByText("This comes with Lapstream, so it can't be changed.")).toBeVisible();
  await expect(button(page, "Edit")).toBeHidden();

  await button(page, "Save a copy").click();
  await expect(page).toHaveURL(/\/format\/preview\?template=8$/);
  await expect(button(page, "Editing")).toBeVisible();
  await expect(page.getByText("Events already built from this keep their own copy.")).toBeVisible();
  expect(held.sent).toEqual([{ preset: "practice" }]);
  expect(errors).toEqual([]);
});

test("a template is described and deleted in the library, which leaves the page on the active event's format", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page, clubNight());
  await page.goto("/format/canvas?template=7");
  await button(page, "Club night").click();
  // Only an event's format can be saved to the library.
  await expect(button(page, "Save this to the library")).toBeHidden();
  await button(page, "Format library").click();
  const library = page.getByRole("dialog", { name: "Format library" });
  await expect(library.getByRole("heading", { name: "Club night" })).toBeVisible();

  // Escape leaves the form before it closes the library.
  await button(library, "Rename or describe").click();
  await library.getByLabel("Name", { exact: true }).press("Escape");
  await button(library, "Rename or describe").click();
  await library.getByLabel("What it's for").fill("Fits an evening.");
  await button(library, "Save").click();
  await expect(library.getByText("Fits an evening.")).toBeVisible();

  await button(library, "Delete").click();
  await button(library, "Keep it").click();
  await button(library, "Delete").click();
  await button(library, "Delete").click();
  await expect(page).toHaveURL(/\/format\/canvas$/);
  await expect(button(page, "Winter Open")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a template is exported as a file, and a file is looked at before it is added", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, clubNight());
  await page.goto("/format/canvas?template=7");
  await button(page, "Club night").click();
  await button(page, "Format library").click();
  const library = page.getByRole("dialog", { name: "Format library" });
  const saving = page.waitForEvent("download");
  await button(library, "Export").click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe("Club night.json");
  const text = await fs.readFile(await saved.path(), "utf8");
  // The page adds the version, as the server doesn't know it.
  expect(JSON.parse(text)).toMatchObject({ lapstreamFormat: 1, name: "Club night", madeWith: expect.stringMatching(/^\d+\.\d+\.\d+/) });

  const choose = (name, body) => library.getByLabel("Format file").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(body) });
  await choose("Nationals.json", "newer");
  await expect(library.getByRole("heading", { name: "Nationals.json" })).toBeVisible();
  await expect(library.getByText("This file is newer than yours.")).toBeVisible();
  // Choosing a format puts the file away.
  await button(library, "Practice").click();
  await expect(library.getByRole("heading", { name: "Nationals.json" })).toBeHidden();

  await choose("Club night.json", text);
  await expect(library.getByText("You already have a format called Club night.")).toBeVisible();
  await expect(library.getByText("Made with Lapstream 0.6.1. It names no pilots.")).toBeVisible();
  expect(held.sent).toEqual([]);
  await button(library, "Keep both").click();
  await expect(page.getByText("Added Club night (2)")).toBeVisible();
  await expect(button(library, "Club night (2)")).toHaveAttribute("aria-pressed", "true");
  expect(held.sent).toEqual([{ file: text, keepBoth: true }]);
  expect(errors.filter((message) => !/400/.test(message))).toEqual([]);
});
