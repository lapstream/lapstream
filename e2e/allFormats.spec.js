// All formats: finding one by name, event or month, choosing one for an event, and what can be done with the user's
// own, the built-in ones and past events' (docs/design/format-graph.md, "All formats"). Its answers are given here, as
// the server's own tests cover what each change makes.
const fs = require("node:fs/promises");
const { test, expect } = require("@playwright/test");
const { EVENTS, answerRaces, enteredBy, reply, signInWithEvents } = require("./fixtures/formatEvents");
const { formatView } = require("./fixtures/formatView");
const { shoot } = require("./fixtures/shoot");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");

const used = (id, lastRaceAt = null) => ({ ...EVENTS.find((event) => event.id === id), lastRaceAt });

// A format as the server lists it.
const listed = (over) => ({ savedFormatId: null, preset: null, name: null, description: null, disciplines: 1, startedFrom: null, events: [], ...over });
const clubNight = (over) => listed({ savedFormatId: 7, name: "Club night", events: [used(3, "2026-03-11T12:00:00.000Z")], ...over });
const LIST = () => [
  clubNight(),
  listed({ preset: "one-final", name: "One final", description: "Everyone qualifies for one final.", events: [used(1)] }),
  listed({ preset: "practice", name: "Practice", description: "For a quiet evening." }),
  listed({ startedFrom: "Club night", events: [used(4, "2026-10-10T12:00:00.000Z")] }),
];

// A format of one session, which says which it is, with `parts` of its own.
const viewOf = (name, parts) =>
  formatView({ graph: { nodes: {}, frames: [{ id: "f1", nodes: [] }] }, sessions: [{ frame: "f1", name: `${name} session`, sessionId: 1, raceType: null }], ...parts });
const QUIET = { questions: [], notes: [], replaces: null };

// Answers the page's events and formats. `held.formats` is the list, which the changes made here change as the server
// would; `held.asks` is what building from each built-in format answers, by its key; and `held.sent` collects every
// write as [method, path, body]. Spring Series has no format until one is built.
async function answer(page, { formats = LIST(), asks = {} } = {}) {
  const held = { formats, asks, sent: [], built: false };
  const refuse = (route, status, code, message = code) => route.fulfill({ status, json: { data: null, error: { code, message } } });
  const savedOne = (id) => held.formats.find(({ savedFormatId }) => savedFormatId === Number(id));
  await signInWithEvents(page);
  await page.route("**/api/formats", (route) => reply(route, held.formats));
  await page.route(/\/api\/(events|saved-formats|format-presets)\/[^/]+\/format(\/dry-run)?(\?.*)?$/, (route) => {
    const [, , kind, id] = new URL(route.request().url()).pathname.split("/");
    if (kind === "format-presets") return reply(route, viewOf(id, { eventId: null, version: null, about: { id: null, preset: id, name: held.formats.find(({ preset }) => preset === id).name } }));
    if (kind === "saved-formats") return reply(route, viewOf(savedOne(id).name, { eventId: null, about: { id: Number(id), preset: null, name: savedOne(id).name } }));
    return Number(id) === 2 && !held.built ? reply(route, null) : reply(route, viewOf(EVENTS[id - 1].name, { eventId: Number(id) }));
  });
  await page.route(/\/api\/events\/\d+\/format\/build/, (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "GET") return reply(route, held.asks[url.searchParams.get("preset")] ?? QUIET);
    held.sent.push(["POST", url.pathname, route.request().postDataJSON()]);
    held.built = true;
    return reply(route, { ...viewOf("Spring Series"), edit: { version: 1 } });
  });
  await page.route(/\/api\/saved-formats(\/(\d+|file))?$/, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    if (path.endsWith("/file")) {
      if (body.file === "newer") return refuse(route, 400, "NEWER_FILE", "This file is newer than yours.");
      return reply(route, { name: "Club night", description: "Theirs.", madeWith: "0.6.1", disciplines: 1, isTaken: true, view: viewOf("Club night") });
    }
    held.sent.push([request.method(), path, body]);
    const id = Number(path.split("/")[3]);
    if (request.method() === "DELETE") {
      const { events } = savedOne(id);
      held.formats = [...held.formats.filter((format) => format !== savedOne(id)), ...(events.length ? [listed({ events })] : [])];
      return reply(route, { id });
    }
    if (request.method() === "PUT") {
      Object.assign(savedOne(id), body);
      return reply(route, { id });
    }
    if (body.eventId && !body.replace && held.formats.some(({ name }) => name === body.name)) return refuse(route, 400, "DUPLICATE");
    if (body.replace) return reply(route, { id: 7, name: body.name });
    const name = body.name ?? (body.preset ? "Practice (copy)" : "Club night (2)");
    const from = held.formats.filter((format) => !format.name && format.events.some((event) => event.id === body.eventId));
    held.formats = [...held.formats.filter((format) => !from.includes(format)), listed({ savedFormatId: 8, name, events: from.flatMap(({ events }) => events) })];
    return reply(route, { id: 8, name });
  });
  await page.route("**/api/saved-formats/7/file", (route) => reply(route, { lapstreamFormat: 1, name: "Club night", graph: {} }));
  return held;
}

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const rows = (page) => page.locator("[data-format]");
const row = (page, name) => rows(page).filter({ has: page.getByText(name, { exact: true }) });
const chosen = (page) => page.getByRole("complementary", { name: "The format chosen" });
const LOADED = { timeout: 15_000 };

test("a format is found by the month an event used it, and Back from opening it comes back to the same search", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page);
  await page.goto("/format/all");
  await expect(page.getByRole("heading", { name: "All formats" })).toBeVisible(LOADED);
  await expect(rows(page)).toHaveText([/^Club night.*Last used/, /^One final.*This event's format now/, /^Practice.*For a quiet evening/, /^Autumn Cup.*Started from Club night/]);
  await expect(row(page, "One final"), "the event's own is the one shown first").toHaveAttribute("aria-pressed", "true");
  await expect(chosen(page).getByRole("link", { name: "Open this event's format" })).toHaveAttribute("href", "/format/canvas");
  await expect(chosen(page).getByRole("img", { name: "The format One final" })).toBeVisible();
  await shoot(page, "all-formats/list");

  await page.getByLabel("Find a format").fill("whoop march");
  await expect(rows(page)).toHaveText([/^Club night.*Whoop night/]);
  await expect(page.getByText("1 of 4 formats")).toBeVisible();
  await expect(chosen(page).getByRole("listitem").filter({ hasText: "Whoop night" }).getByRole("link"), "the events are only to read").toHaveCount(0);
  await chosen(page).getByRole("link", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(/\/format\/canvas\?saved=\d+$/);
  await page.goBack();
  await expect(page.getByLabel("Find a format")).toHaveValue("whoop march");
  await expect(rows(page)).toHaveCount(1);

  await page.getByLabel("Find a format").fill("nowhere");
  await button(page, "Show every format").click();
  await expect(rows(page)).toHaveCount(4);
  expect(errors).toEqual([]);
});

test("each format says what it comes to for the pilots entered, or for a number typed in", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page);
  await page.route("**/api/events/1/entrants", (route) => reply(route, enteredBy(20)));
  await answerRaces(page, ({ savedFormatId, preset, eventId }, pilots) => {
    if (savedFormatId) return { races: pilots * 2, openRounds: 3, openSessions: ["Saturday", "Sunday"] };
    if (preset === "one-final") return pilots < 9 ? { needs: 9 } : {};
    if (preset === "practice") return pilots > 8 ? { room: 8 } : { isOneRace: true };
    return eventId === "4" ? { races: 1 } : {};
  });
  await page.goto("/format/all?format=saved-7");
  const pilots = page.getByLabel("Pilots", { exact: true });
  await expect(pilots).toHaveValue("20", LOADED);
  await expect(rows(page)).toHaveText([/^Club night40 races/, /^One final12 races/, /^PracticeUp to 8 pilots/, /^Autumn Cup1 race(?!s)/]);
  await expect(chosen(page).getByText("With 20 pilots, it has 40 races, counting 3 rounds of Saturday and Sunday.")).toBeVisible();
  await row(page, "Practice").click();
  await expect(chosen(page).getByText("It has room for 8 pilots, so 12 of your 20 wouldn't fly.")).toBeVisible();
  await shoot(page, "all-formats/pilots");

  await pilots.fill("6");
  await expect(rows(page)).toHaveText([/^Club night12 races/, /^One finalNeeds 9 pilots/, /^PracticeAny number/, /^Autumn Cup1 race/]);
  await expect(chosen(page).getByText("It is one race, which you can fly as many times as you like.")).toBeVisible();
  await row(page, "One final").click();
  await expect(chosen(page).getByText("With 6 pilots, some of its races would be empty. It needs at least 9.")).toBeVisible();

  await pilots.fill("");
  await pilots.blur();
  await expect(pilots, "a box left empty goes back to the number shown").toHaveValue("6");
  await page.reload();
  await expect(pilots).toHaveValue("6", LOADED);
  await expect(row(page, "Practice")).toContainText("Any number");
  expect(errors).toEqual([]);
});

test("formats are counted one at a time, and a count for a number since changed isn't shown", async ({ page }) => {
  await answer(page);
  await answerRaces(page, (source, pilots) => ({ races: pilots }));
  const waiting = [];
  await page.route("**/api/formats/races?*pilots=24", (route) => waiting.push(route));
  await page.goto("/format/all?format=builtin-practice");
  const pilots = page.getByLabel("Pilots", { exact: true });
  await expect(pilots, "with nobody entered").toHaveValue("24", LOADED);
  await expect.poll(() => waiting.length).toBeGreaterThan(0);

  await pilots.fill("30");
  await expect(rows(page)).toHaveText([/30 races/, /30 races/, /30 races/, /30 races/]);
  const asked = waiting.map((route) => new URL(route.request().url()).searchParams.get("preset"));
  expect(new Set(asked), "only the one being looked at, as the rest wait for it").toEqual(new Set(["practice"]));
  await Promise.all([page.waitForEvent("requestfinished", (request) => request.url().endsWith("pilots=24")), ...waiting.map((route) => route.fallback())]);
  await expect(rows(page)).toHaveText([/30 races/, /30 races/, /30 races/, /30 races/]);
});

test("the arrow keys go through the list, choosing each, and on a phone it fits the screen over the one chosen", async ({ page }) => {
  await answer(page);
  await page.setViewportSize({ width: 400, height: 800 });
  await page.goto("/format/all");
  await rows(page).first().click(LOADED);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Practice")).toBeFocused();
  await expect(chosen(page).getByRole("heading", { level: 2 })).toHaveText("Practice");
  await expect(chosen(page)).toBeInViewport({ ratio: 1 });
  await expect(chosen(page).getByRole("img")).toBeHidden();
  const isWider = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(isWider, "nothing runs off the side").toBe(false);
  await shoot(page, "all-formats/phone");
});

test("an event with no format opens on choosing one, which is built once what it asks is answered", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, {
    asks: {
      "one-final": {
        questions: [{ id: "class:Elite", text: "Who do Elite pilots race with?", options: [{ value: "Pro", label: "Pro" }, { value: "Sport", label: "Sport" }] }],
        notes: ["Tinywhoop will be added to the event's disciplines."],
      },
    },
  });
  await page.goto("/format/canvas?event=2");
  await expect(page.getByRole("heading", { name: "Choose a format for Spring Series" })).toBeVisible(LOADED);
  await expect(page).toHaveURL(/\/format\/all\?event=2$/);
  const use = button(chosen(page), "Use at Spring Series");
  await expect(use).toBeEnabled();

  await row(page, "One final").click();
  await expect(page.getByText("Tinywhoop will be added")).toBeVisible();
  await expect(use).toBeDisabled();
  await page.getByRole("group", { name: "Who do Elite pilots race with?" }).getByRole("button", { name: "Sport" }).click();
  await shoot(page, "all-formats/questions");
  await row(page, "Practice").click();
  await expect(page.getByText("Who do Elite pilots race with?")).toBeHidden();
  await expect(use).toBeEnabled();

  await row(page, "One final").click();
  await page.getByRole("group", { name: "Who do Elite pilots race with?" }).getByRole("button", { name: "Sport" }).click();
  await use.click();
  await expect(page).toHaveURL(/\/format\/canvas\?event=2$/);
  await expect(page.getByRole("heading", { name: "Spring Series" })).toBeVisible();
  expect(held.sent).toEqual([["POST", "/api/events/2/format/build", { preset: "one-final", answers: { "class:Elite": "Sport" } }]]);
  expect(errors).toEqual([]);
});

test("an event that has a format changes to another once it is agreed what goes", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const replaces = { version: 3, disciplines: ["5-inch", "Tinywhoop"], hasLineupChanges: true };
  const held = await answer(page, { asks: { practice: { ...QUIET, replaces } } });
  await page.goto("/format/all");
  await expect(chosen(page).getByRole("heading", { level: 2 })).toHaveText("One final", LOADED);
  await expect(button(chosen(page), "Use at Winter Open"), "it is the event's own").toHaveCount(0);

  await row(page, "Practice").click();
  const dialog = page.getByRole("dialog");
  await button(chosen(page), "Use at Winter Open").click();
  await expect(dialog.getByRole("heading")).toHaveText("Use Practice for Winter Open?");
  await expect(dialog).toContainText("with its races for 5-inch and Tinywhoop");
  await expect(dialog).toContainText("changed by hand");
  await shoot(page, "all-formats/another");
  await button(dialog, "Cancel").click();
  await expect(dialog).toBeHidden();
  expect(held.sent).toEqual([]);

  await button(chosen(page), "Use at Winter Open").click();
  await button(dialog, "Use it").click();
  await expect(page).toHaveURL(/\/format\/canvas$/);
  expect(held.sent).toEqual([["POST", "/api/events/1/format/build", { preset: "practice", answers: {}, baseVersion: 3 }]]);
  expect(errors).toEqual([]);
});

test("an event that has raced says it keeps its format", async ({ page }) => {
  await answer(page);
  await page.goto("/format/all?event=4");
  await row(page, "Practice").click(LOADED);
  await expect(chosen(page).getByText("Autumn Cup has raced, so it keeps the format it has.")).toBeVisible();
  await expect(chosen(page).getByRole("link", { name: "Open", exact: true })).toBeVisible();
  await expect(chosen(page).getByRole("button", { name: /^Use at/ })).toHaveCount(0);
});

test("a format nobody saved by name can be used at another event, and saved by name for the next", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await page.goto("/format/all?event=2");
  await row(page, "Autumn Cup").click(LOADED);
  await expect(chosen(page).getByText("It started from Club night and was changed for this event.")).toBeVisible();
  await button(chosen(page), "Save by name").click();
  const name = page.getByRole("textbox", { name: "Name to save it under" });
  await expect(name).toHaveValue("Autumn Cup");
  await name.fill("Cup day");
  await name.press("Enter");
  await expect(name).toBeHidden();
  await expect(row(page, "Cup day")).toHaveAttribute("aria-pressed", "true");
  await expect(chosen(page).getByRole("listitem").filter({ hasText: "Autumn Cup" })).toBeVisible();
  await row(page, "Practice").click();
  await row(page, "Cup day").click();
  await button(chosen(page), "Use at Spring Series").click();
  await expect(page).toHaveURL(/\/format\/canvas\?event=2$/);
  expect(held.sent).toEqual([
    ["POST", "/api/saved-formats", { eventId: 4, name: "Cup day", replace: false }],
    ["POST", "/api/events/2/format/build", { savedFormatId: 8, answers: {} }],
  ]);
  expect(errors).toEqual([]);
});

test("an event's format is saved by name on its own page, over one that has the name only once that is agreed", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await page.goto("/format");
  await button(page, "Save by name").click(LOADED);
  const name = page.getByRole("textbox", { name: "Name to save it under" });
  await expect(name).toHaveValue("Winter Open");
  await shoot(page, "all-formats/save");
  await name.fill("Club night");
  const answers = [false, true];
  page.on("dialog", (dialog) => {
    expect(dialog.message()).toContain("You already have a format called Club night.");
    return answers.shift() ? dialog.accept() : dialog.dismiss();
  });
  await name.press("Enter");
  await expect.poll(() => answers.length).toBe(1);
  await expect(name, "still there to give another name").toBeVisible();
  await name.press("Enter");
  await expect(page.getByText("This is now the newest version of Club night.")).toBeVisible();
  await expect(name).toBeHidden();
  const asked = { eventId: 1, name: "Club night" };
  expect(held.sent.map(([, , body]) => body)).toEqual([{ ...asked, replace: false }, { ...asked, replace: false }, { ...asked, replace: true }]);
  expect(errors.filter((text) => !/400/.test(text))).toEqual([]);
});

test("a built-in format opens to be looked at, and its copy to be edited", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await page.goto("/format/all");
  await page.getByLabel("Find a format").fill("quiet", LOADED);
  await expect(rows(page)).toHaveText([/^Practice/]);
  await chosen(page).getByRole("link", { name: "Open", exact: true }).click();
  await expect(page).toHaveURL(/\/format\/canvas\?builtin=practice$/);
  await expect(page.getByText("This comes with Lapstream, so it can't be changed.")).toBeVisible();
  await expect(button(page, "Edit")).toBeHidden();
  await expect(button(page, "Save by name"), "only an event's can be").toBeHidden();

  await page.goBack();
  await button(chosen(page), "Save a copy to edit").click();
  await expect(page).toHaveURL(/\/format\/canvas\?saved=8$/);
  await expect(button(page, "Editing")).toBeVisible();
  await expect(page.getByText("Events already built from this keep their own copy.")).toBeVisible();

  await page.goto("/format/preview?builtin=practice");
  await button(page, "Save a copy").click(LOADED);
  await expect(page, "on the view it was copied from").toHaveURL(/\/format\/preview\?saved=8$/);
  expect(held.sent.map(([, , body]) => body)).toEqual([{ preset: "practice" }, { preset: "practice" }]);
  expect(errors).toEqual([]);
});

test("a saved format is described and deleted, and the event that used it still has its own", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page);
  await page.goto("/format/all?format=saved-7");
  await expect(chosen(page).getByRole("heading", { name: "Club night" })).toBeVisible(LOADED);
  await button(chosen(page), "Rename or describe").click();
  await chosen(page).getByLabel("Name", { exact: true }).press("Escape");
  await button(chosen(page), "Rename or describe").click();
  await chosen(page).getByLabel("What it's for").fill("Fits an evening.");
  await button(chosen(page), "Save").click();
  await expect(chosen(page).getByText("Fits an evening.")).toBeVisible();

  await button(chosen(page), "Delete").click();
  await button(chosen(page), "Keep it").click();
  await button(chosen(page), "Delete").click();
  // The bin is still beside the name, over the question.
  await button(chosen(page), "Delete").last().click();
  await expect(page.getByText("Club night is deleted. The events that used it keep their own copy.")).toBeVisible();
  await expect(chosen(page).getByRole("heading", { name: "Whoop night" })).toBeVisible();
  await expect(row(page, "Club night")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a saved format is exported as a file, and a file is looked at before it is added", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await page.goto("/format/all?format=saved-7");
  const saving = page.waitForEvent("download");
  await button(chosen(page), "Export").click(LOADED);
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe("Club night.json");
  const text = await fs.readFile(await saved.path(), "utf8");
  // The page adds the version, as the server doesn't know it.
  expect(JSON.parse(text)).toMatchObject({ lapstreamFormat: 1, name: "Club night", madeWith: expect.stringMatching(/^\d+\.\d+\.\d+/) });

  const choose = (name, body) => page.getByLabel("Format file").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(body) });
  await choose("Nationals.json", "newer");
  await expect(chosen(page).getByRole("heading", { name: "Nationals.json" })).toBeVisible();
  await expect(chosen(page).getByText("This file is newer than yours.")).toBeVisible();
  // Choosing a format puts the file away.
  await row(page, "Practice").click();
  await expect(chosen(page).getByRole("heading", { name: "Practice" })).toBeVisible();

  await choose("Club night.json", text);
  await expect(chosen(page).getByText("You already have a format called Club night.")).toBeVisible();
  await expect(chosen(page).getByText("Made with Lapstream 0.6.1. It names no pilots.")).toBeVisible();
  await expect(chosen(page).getByText("With 24 pilots, it has 12 races.")).toBeVisible();
  await shoot(page, "all-formats/file");
  expect(held.sent).toEqual([]);
  await button(chosen(page), "Keep both").click();
  await expect(page.getByText("Added Club night (2).")).toBeVisible();
  await expect(row(page, "Club night (2)")).toHaveAttribute("aria-pressed", "true");
  expect(held.sent).toEqual([["POST", "/api/saved-formats", { file: text, keepBoth: true }]]);
  expect(errors.filter((message) => !/400/.test(message))).toEqual([]);
});
