// The Format canvas while editing: dropping nodes onto a session's box, and what an opened bracket
// says about why it can't be edited. The format's routes are answered here by the real engine, on a
// format held in the test, so the page behaves as it would against the server and nothing is saved.
const { test, expect } = require("@playwright/test");
const { answerRaces } = require("./fixtures/formatEvents");
const { settle } = require("./fixtures/openOverlay");
const { shoot } = require("./fixtures/shoot");
const { signInAsAdmin } = require("./fixtures/signInAsAdmin");
const { trackConsoleErrors } = require("./fixtures/trackConsoleErrors");
const { enteredOf, evaluateFormat, fitLineups } = require("../server/tests/formatFixture");
const { applyEdit } = require("../server/services/formatEngine/edits");
const { serializeEvaluation } = require("../server/services/formatEngine/serialize");
const { turnsView } = require("../server/services/formatEngine/turnViews");
const { BRACKET_NAMES, IRONMAN_BRACKETS, SINGLE_BRACKETS } = require("../server/services/formatEngine/brackets");

const PILOTS = [...Array(16).keys()].map((i) => ({ id: i + 1, name: `Pilot ${i + 1}`, nickname: null }));
const SESSIONS = [
  { frame: "quali", name: "Qualifying", sessionId: 1, active: false },
  { frame: "finals", name: "Finals", sessionId: 2, active: false },
];

// The sessions as the server sends them, each with those it could take turns with.
function sessionsOf(graph) {
  const state = { runs: {}, sessionNames: Object.fromEntries(SESSIONS.map((s) => [s.frame, s.name])) };
  const turns = turnsView(graph, evaluateFormat(graph, state).ev, state);
  return SESSIONS.map((s) => ({ ...s, ...turns.get(s.frame) }));
}

// Unfolds a section of the selected node's settings.
const unfold = (page, title) => page.locator("aside").getByRole("button", { name: title, expanded: false }).click();

// The setting called `name`, and not the mark beside it that explains it.
const setting = (page, name) => page.locator("aside").getByLabel(name, { exact: true });

// Qualifying with two groups far enough apart for a draw to sit between them, out of the session
// but inside its box; a bracket and a board in no session; and an empty Finals session.
function startingGraph() {
  const empty = {
    entered: enteredOf(PILOTS.map((p) => p.id)),
    nodes: { entrants: { id: "entrants", type: "entrants", title: "Entrants", x: 0, y: 0, ins: {} } },
    frames: SESSIONS.map((s) => ({ id: s.frame, sessionId: s.sessionId, nodes: [], running: { order: "linear", sequence: [] } })),
  };
  const edits = [
    { op: "addNode", type: "rankingGroup", x: 300, y: 0, session: "quali" },
    { op: "addNode", type: "rankingGroup", x: 1000, y: 0, session: "quali" },
    { op: "addNode", type: "draw", x: 650, y: 40 },
    { op: "addNode", type: "board", x: 1000, y: 400 },
    { op: "addNode", type: "nodeGroup", x: 300, y: 400 },
  ];
  return edits.reduce((graph, edit) => applyEdit(graph, edit).graph, empty);
}

// Answers the format's routes from a graph held here, with `extra` edits made to it first, and
// returns what it was sent.
async function answer(page, extra = [], also = {}) {
  const held = { graph: extra.reduce((graph, edit) => applyEdit(graph, edit).graph, startingGraph()), version: 1, edits: [], hold: false, answers: [] };
  const view = (extra = {}) => ({
    eventId: 1,
    version: held.version,
    note: "",
    savedAt: null,
    graph: held.graph,
    entered: held.graph.entered,
    evaluation: serializeEvaluation(held.graph, evaluateFormat(held.graph, { runs: {} })),
    sessions: sessionsOf(held.graph),
    brackets: Object.entries(BRACKET_NAMES),
    ironmanBrackets: IRONMAN_BRACKETS,
    singleBrackets: SINGLE_BRACKETS,
    categories: [],
    teams: [],
    ...extra,
  });
  held.view = view;
  const reply = (route, data) => route.fulfill({ json: { data, error: null } });
  await page.route("**/api/events/active", (route) => reply(route, { id: 1, name: "Test Event" }));
  await page.route("**/api/pilots", (route) => reply(route, PILOTS));
  await page.route("**/api/events/1/format", (route) => reply(route, view()));
  await page.route("**/api/events/1/format/layout", (route) => {
    const { positions } = route.request().postDataJSON();
    Object.entries(positions).forEach(([id, p]) => {
      held.graph.nodes[id].x = Math.round(p.x);
      held.graph.nodes[id].y = Math.round(p.y);
    });
    return reply(route, view());
  });
  await page.route("**/api/events/1/format/edits", async (route) => {
    const edit = route.request().postDataJSON();
    held.edits.push(edit);
    const { graph, note } = applyEdit(held.graph, edit, { sessionNames: { quali: "Qualifying", finals: "Finals" } });
    held.graph = fitLineups(graph).graph;
    held.version += 1;
    const answered = view({ note, edit: {}, ...also });
    if (held.hold) await new Promise((resolve) => held.answers.push(resolve));
    return reply(route, answered);
  });
  return held;
}

const openCanvas = async (page, { edit = true } = {}) => {
  await page.goto("/format");
  if (edit) await page.getByRole("button", { name: "Edit", exact: true }).click();
  else await page.getByRole("navigation", { name: "Format" }).getByRole("link", { name: "Canvas" }).click();
  await expect(page.locator('.react-flow__node[data-id="bracket"]')).toBeVisible();
};

const nodeOf = (page, id) => page.locator(`.react-flow__node[data-id="${id}"]`);
const centreOf = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
// Picks a node up by its header, which is its top edge, whatever its height.
const pickUp = async (page, id) => {
  const box = await nodeOf(page, id).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 8);
  await page.mouse.down();
  return { x: box.x + box.width / 2, y: box.y + 8 };
};
// Two painted frames: React's effects from the last render have run, and any render they set
// off is on screen. The barrier for "it stays that way" when an effect is what would undo it.
const afterEffects = (page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

test.beforeEach(({ page }) => signInAsAdmin(page));

test("a bracket dropped on an empty session joins it, and the box waits and lights up for it", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await openCanvas(page);
  const finals = nodeOf(page, "frame:finals");
  await expect(finals).toContainText("Drag a group or bracket here");
  const target = await centreOf(finals);

  await pickUp(page, "bracket");
  await page.mouse.move(target.x, target.y, { steps: 15 });
  // Lit, and so still under the pointer: measured from the dragged node, it would back away.
  await expect(finals.locator("div").first()).toHaveClass(/shadow-\[inset/);
  await shoot(page, "format/session-drop-target");
  await page.mouse.up();

  await expect.poll(() => held.edits).toEqual([expect.objectContaining({ op: "setSession", node: "bracket", session: "finals" })]);
  await expect(page.getByText("Put Bracket in Finals", { exact: true })).toBeVisible();
  await expect(finals).not.toContainText("Drag a group or bracket here");
  expect(errors).toEqual([]);
});

test("the wires of an only discipline are drawn where the event's first one has been removed", async ({ page }) => {
  const held = await answer(page, [{ op: "connect", from: { node: "entrants", out: "out" }, to: { node: "draw", in: "in" } }]);
  held.graph.entered.disciplines[0].key = "d2";
  held.graph.nodes.draw.ins.in[0].out = "d2";
  await openCanvas(page);
  await expect(page.locator('.react-flow__edge[data-id="entrants:d2->draw:in"] path').first()).toBeVisible();
});

test("a discipline with no races yet is started from a format of its own, from the Entrants node's panel", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  held.graph.entered.disciplines = [{ key: "out", name: "5-inch", pilotIds: [1, 2] }, { key: "d2", name: "Tinywhoop", pilotIds: [3] }];
  held.graph = applyEdit(held.graph, { op: "connect", from: { node: "entrants", out: "out" }, to: { node: "draw", in: "in" } }, { disciplines: held.graph.entered.disciplines }).graph;
  const flying = [["out"], ["out"], ["d2"]].map((disciplines, i) => ({ pilotId: i + 1, disciplines }));
  await answerRaces(page);
  const sent = [];
  const listed = { savedFormatId: null, preset: null, description: null, disciplines: 1, startedFrom: null, events: [] };
  const formats = [{ ...listed, savedFormatId: 7, name: "Both kinds", disciplines: 2 }, { ...listed, preset: "practice", name: "Practice" }];
  await page.route("**/api/events", (route) => route.fulfill({ json: { data: [{ id: 1, name: "Test Event", isActive: 1 }], error: null } }));
  await page.route("**/api/events/1/entrants", (route) => route.fulfill({ json: { data: { disciplines: held.graph.entered.disciplines, entrants: flying }, error: null } }));
  await page.route("**/api/formats", (route) => route.fulfill({ json: { data: formats, error: null } }));
  await page.route("**/api/format-presets/practice/format", (route) => route.fulfill({ json: { data: { ...held.view(), madeUpPilots: [] }, error: null } }));
  await page.route("**/api/events/1/format/build*", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { data: { questions: [], notes: [] }, error: null } });
    sent.push(route.request().postDataJSON());
    if (sent.length > 1) return route.fulfill({ json: { data: { ...held.view(), edit: { version: 2, nodeIds: ["draw"] } }, error: null } });
    return route.fulfill({ status: 400, json: { data: null, error: { code: "HAS_RACES", message: "The format already has races for Tinywhoop." } } });
  });
  await openCanvas(page);
  await nodeOf(page, "entrants").click();
  const panel = page.locator("aside");
  await expect(panel.getByRole("link", { name: /from a format/ })).toHaveText(["Start Tinywhoop from a format"]);
  await panel.getByRole("link", { name: "Start Tinywhoop from a format" }).click();
  await expect(page.getByRole("heading", { name: "Choose a format for Tinywhoop" })).toBeVisible();
  await expect(page.locator("[data-format]"), "one for several disciplines can't be for one of them").toHaveText([/^Practice/]);
  await expect(page.getByLabel("Pilots", { exact: true }), "those in this discipline").toHaveValue("1");
  const use = page.getByRole("button", { name: "Use for Tinywhoop" });
  await use.click();
  await expect(page.getByText("The format already has races for Tinywhoop.")).toBeVisible();
  await use.click();
  await expect(page).toHaveURL(/\/format\/canvas$/);
  await expect(nodeOf(page, "draw"), "opens on the first of its races").toHaveClass(/selected/);
  const asked = { preset: "practice", discipline: "d2", answers: {} };
  expect(sent).toEqual([asked, asked]);
  expect(errors.filter((text) => !/400/.test(text))).toEqual([]);
});

test("a nudge doesn't join the box a node sits in, but dragging out and back does", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await openCanvas(page);
  const start = await pickUp(page, "draw");
  await page.mouse.move(start.x + 6, start.y + 6, { steps: 3 });
  await page.mouse.up();

  // The drag out and back is also the nudge's barrier: an edit the nudge sent would arrive first.
  const box = await nodeOf(page, "frame:quali").boundingBox();
  const at = await pickUp(page, "draw");
  await page.mouse.move(at.x, box.y + box.height + 40, { steps: 12 });
  await page.mouse.move(at.x, at.y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => held.edits).toEqual([expect.objectContaining({ op: "setSession", node: "draw", session: "quali" })]);
  expect(errors).toEqual([]);
});

test("a board can't be put in a session: dropping one on a box does nothing, and it offers no Session setting", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await openCanvas(page);
  const finals = nodeOf(page, "frame:finals");
  const target = await centreOf(finals);

  await pickUp(page, "board");
  await page.mouse.move(target.x, target.y, { steps: 15 });
  await expect(finals.locator("div").first()).not.toHaveClass(/shadow-\[inset/);
  await page.mouse.up();
  // Still a pause, not a barrier: see TODO.md, "Build, packaging & tests".
  // eslint-disable-next-line no-restricted-syntax
  await page.waitForTimeout(200);
  expect(held.edits).toEqual([]);

  await nodeOf(page, "board").click();
  await expect(setting(page, "Name for overlays")).toBeVisible();
  await expect(page.getByLabel("Session", { exact: true })).toHaveCount(0);
  await nodeOf(page, "draw").click();
  await unfold(page, "Names");
  await page.getByRole("button", { name: "About Session" }).hover();
  await expect(page.getByRole("tooltip")).toHaveText("Only draws the session's box around it on the canvas.");
  expect(errors).toEqual([]);
});

test("a race's panel says why it can't be edited, and leads to the bracket's settings and to Ungroup", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await openCanvas(page);
  await nodeOf(page, "bracket").dblclick();
  const closeBracket = page.getByRole("button", { name: "Close Tab" });
  await expect(closeBracket).toBeVisible();

  await nodeOf(page, "bracket.R1").click();
  await expect(page.locator("aside").getByText("Locked by the bracket")).toBeVisible();
  await expect(page.locator("aside").getByText(/Built from the chart for .+ are set on the bracket/)).toBeVisible();
  await shoot(page, "format/inside-bracket");

  // Ungroup says what it costs first, and can be backed out of.
  await page.getByRole("button", { name: "Ungroup", exact: true }).click();
  await expect(page.getByText(/stops showing on the bracket overlay/)).toBeVisible();
  await shoot(page, "format/ungroup-warning");
  await page.getByRole("button", { name: "Keep the bracket" }).click();
  expect(held.edits).toEqual([]);

  // Leaves the bracket for its own panel, with its settings.
  await page.locator("main").getByRole("button", { name: "Bracket settings" }).click();
  await expect(closeBracket).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Bracket", exact: true })).toBeVisible();
  await unfold(page, /^Race \d/);
  await expect(setting(page, "Race distance")).toBeVisible();

  await nodeOf(page, "bracket").dblclick();
  await nodeOf(page, "bracket.R1").click();
  await page.getByRole("button", { name: "Ungroup", exact: true }).click();
  await page.getByRole("button", { name: "Ungroup it" }).click();
  await expect.poll(() => held.edits).toEqual([expect.objectContaining({ op: "ungroup", node: "bracket" })]);
  await expect(closeBracket).toHaveCount(0);
  await expect(nodeOf(page, "bracket.R1")).toBeVisible();
  expect(errors).toEqual([]);
});

test("a group's race control settings start as the event's, each is sent as it changes and can go back to the event's, and a bracket has its own", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await openCanvas(page);
  await nodeOf(page, "group-a").click();
  const aside = page.locator("aside");
  await unfold(page, "Race control 6 channels · no time limit");
  await expect(setting(page, "Time limit")).toHaveValue("");
  await expect(setting(page, "Time to finish a lap")).toBeDisabled();
  await expect(setting(page, "Minimum lap")).toHaveValue("");
  await expect(setting(page, "Minimum lap")).toHaveAttribute("placeholder", "Event's: 3");
  await expect(setting(page, "Countdown").locator("option:checked")).toHaveText("Event's: Random delay");
  // The event has none picked, so the group's six seats get IMD6, out of Raceband with F2 and F4.
  const channels = aside.getByRole("group", { name: "Channels" });
  const pressed = () => channels.locator('[aria-pressed="true"]').allTextContents();
  await expect(channels.getByRole("button")).toHaveText(["R1", "R2", "R3", "F2", "R4", "F4", "R5", "R6", "R7", "R8"]);
  expect(await pressed()).toEqual(["R1", "R2", "F2", "F4", "R7", "R8"]);

  // Each press is sent at once, the list always lowest first, as seat 1 takes the first.
  await channels.getByRole("button", { name: "R7" }).click();
  await expect
    .poll(() => held.edits.at(-1))
    .toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { channelsMhz: [5658, 5695, 5760, 5800, 5917] } }));
  await channels.getByRole("button", { name: "R3" }).click();
  await expect
    .poll(() => held.edits.at(-1))
    .toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { channelsMhz: [5658, 5695, 5732, 5760, 5800, 5917] } }));
  await expect.poll(pressed).toEqual(["R1", "R2", "R3", "F2", "F4", "R8"]);
  await aside.getByRole("button", { name: "Use the event's" }).click();
  await expect.poll(() => held.edits.at(-1)).toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { channelsMhz: null } }));
  await expect.poll(pressed).toEqual(["R1", "R2", "F2", "F4", "R7", "R8"]);
  await setting(page, "Time limit").fill("120");
  await setting(page, "Time limit").press("Enter");
  await expect.poll(() => held.edits.at(-1)).toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { timeLimitSeconds: 120 } }));
  await expect(setting(page, "Time to finish a lap")).toBeEnabled();
  await expect(setting(page, "Time to finish a lap")).toHaveValue("30");
  await setting(page, "Countdown").selectOption("beeps");
  await expect.poll(() => held.edits.at(-1)).toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { countdown: "beeps" } }));
  await setting(page, "Countdown").selectOption("");
  await expect.poll(() => held.edits.at(-1)).toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { countdown: null } }));
  await channels.scrollIntoViewIfNeeded();
  await shoot(page, "format/race-control");
  // Every toggle fits the panel's width.
  expect(await channels.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true);

  await nodeOf(page, "bracket").click();
  await unfold(page, "Race control 4 channels · no time limit");
  await expect(setting(page, "Countdown").locator("option:checked")).toHaveText("Event's: Random delay");
  expect(errors).toEqual([]);
});

test("a setting changed again before the first change is saved keeps the later one", async ({ page }) => {
  const held = await answer(page);
  await openCanvas(page);
  await nodeOf(page, "group-a").click();
  await unfold(page, "Race control 6 channels · no time limit");
  const countdown = setting(page, "Countdown");
  held.hold = true;
  await countdown.selectOption("beeps");
  await expect.poll(() => held.edits.map((edit) => edit.set)).toEqual([{ countdown: "beeps" }]);
  await countdown.selectOption("");
  held.answers.shift()();
  // The second is sent once the first is answered, and that answer doesn't put the first back.
  await expect.poll(() => held.edits.map((edit) => edit.set)).toEqual([{ countdown: "beeps" }, { countdown: null }]);
  await expect(countdown).toHaveValue("");
  held.answers.shift()();
  await expect(page.getByRole("button", { name: "Duplicate" })).toBeEnabled();
  await expect(countdown).toHaveValue("");
});

test("a group's new rules bring up its flown races that they would change", async ({ page }) => {
  await answer(page, [], { rulesChanged: ["group-a"] });
  const rules = { laps: 3, timeLimitMs: null, windowMs: 30_000, minLapMs: 3_000 };
  const pilots = [{ pilotId: 1, before: { laps: 2, position: 2 }, after: { laps: 3, position: 1 } }];
  const found = { races: [{ heatId: 5, name: "A", group: "group-a", rules, pilots }], same: 0, groups: [{ id: "group-a", title: "Group A", rules: { ...rules, minLapMs: 2_000 }, moves: [] }], names: { 1: "Vortex" } };
  await page.route("**/api/events/1/scoring-again?groups=group-a", (route) => route.fulfill({ json: { data: found, error: null } }));
  await openCanvas(page);
  await nodeOf(page, "group-a").click();
  await unfold(page, "Race control 6 channels · no time limit");
  await setting(page, "Minimum lap").fill("2");
  await setting(page, "Minimum lap").press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Minimum lap 3 s → 2 s");
});

test("a group has a race distance however it is scored, blank as no limit unless scored on race result", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await openCanvas(page);
  await nodeOf(page, "group-a").click();
  await unfold(page, /^Race Race result/);
  await setting(page, "Scored on").selectOption("consecutive");
  await expect(setting(page, "Laps counted")).toBeVisible();
  const distance = setting(page, "Race distance");
  await expect(distance).toHaveAttribute("placeholder", "No limit");
  await distance.fill("5");
  await distance.press("Enter");
  await expect.poll(() => held.edits.at(-1)).toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { raceDistance: 5 } }));
  expect(errors).toEqual([]);
});

test("outside Edit, a bracket's panels say how to change it and offer no Ungroup", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page);
  await openCanvas(page, { edit: false });
  await nodeOf(page, "bracket").click();
  await expect(page.getByText("Press Edit to change its settings or ungroup it.")).toBeVisible();
  await nodeOf(page, "bracket").dblclick();
  await nodeOf(page, "bracket.R1").click();
  await expect(page.getByRole("button", { name: "Bracket settings" })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Ungroup", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a Standings node shows its Qualifying ranking socket once a rule and a tier read it, and takes a wire there", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, [{ op: "addNode", type: "standings", x: 650, y: 200 }]);
  await openCanvas(page);
  const standings = nodeOf(page, "standings");
  await expect(standings).not.toContainText("Qualifying ranking");

  await standings.click();
  await setting(page, "Knockout places").selectOption({ label: "By qualifying ranking" });
  await expect.poll(() => held.graph.nodes.standings.rule).toBe("seed");
  await expect(standings).not.toContainText("Qualifying ranking");
  await page.getByLabel("Knocked out together").check();
  await expect(standings).toContainText("Qualifying ranking");
  await expect(page.getByText(/unless a ranking is wired into Qualifying ranking/)).toBeVisible();

  const group = Object.values(held.graph.nodes).find((n) => n.type === "rankingGroup");
  const output = await centreOf(nodeOf(page, group.id).locator(`.react-flow__handle[data-handleid="${group.outs[0].key}"]`));
  const socket = await centreOf(standings.locator('.react-flow__handle[data-handleid="qualifying"]'));
  await page.mouse.move(output.x, output.y);
  await page.mouse.down();
  await page.mouse.move(socket.x, socket.y, { steps: 12 });
  await page.mouse.up();
  await expect.poll(() => held.edits.at(-1)).toEqual(expect.objectContaining({ op: "connect", to: { node: "standings", in: "qualifying" } }));
  await expect(page.locator(`.react-flow__edge[data-id="${group.id}:${group.outs[0].key}->standings:qualifying"]`)).toHaveCount(1);
  await shoot(page, "format/qualifying-socket");

  // A wire already there keeps its socket, even under a rule that doesn't read it.
  await setting(page, "Knockout places").selectOption({ label: "Tie: share the place" });
  await expect.poll(() => held.graph.nodes.standings.rule).toBe("tie");
  await expect(standings).toContainText("Qualifying ranking");

  // A bracket wires its own, from what it was seeded with.
  await nodeOf(page, "bracket").dblclick();
  await expect(nodeOf(page, "bracket.places")).toContainText("Qualifying ranking");
  await settle(page, ".react-flow__node");
  await shoot(page, "format/qualifying-socket-in-bracket");
  expect(errors).toEqual([]);
});

test("several Standings nodes can be ticked as event results, and one unticked again", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, [
    { op: "addNode", type: "standings", x: 650, y: 200 },
    { op: "addNode", type: "standings", x: 650, y: 500 },
  ]);
  await openCanvas(page);
  for (const id of ["standings", "standings-2"]) {
    await nodeOf(page, id).click();
    await setting(page, "Event result").check();
    await expect.poll(() => held.graph.results).toContain(id);
  }

  await nodeOf(page, "standings").click();
  await expect(setting(page, "Event result")).toBeChecked();
  await setting(page, "Event result").uncheck();
  await expect.poll(() => held.graph.results).toEqual(["standings-2"]);
  await expect(setting(page, "Event result")).not.toBeChecked();
  expect(errors).toEqual([]);
});

test("a bracket a check opened closes and stays closed", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page);
  await openCanvas(page);
  await page.getByRole("button", { name: /Race 1 isn't in a session/ }).click();
  const close = page.getByRole("button", { name: "Close Tab" });
  await expect(close).toBeVisible();
  await close.click();
  await expect(nodeOf(page, "bracket")).toBeVisible();
  await afterEffects(page);
  await expect(close).toHaveCount(0);
  expect(errors).toEqual([]);
});

// Canvas and Preview are two views of one format, so a session's side panel must not depend on
// which one it was opened from.
test("a session opens the same side panel from either view, with a bracket listed once", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  await answer(page, [{ op: "setSession", node: "bracket", session: "finals" }]);
  await page.goto("/format/preview");
  const panel = page.locator("main + aside");
  const finals = page.locator("main").getByRole("button", { name: "Finals", exact: true });

  await finals.click();
  await expect(panel).toContainText("In this session");
  await expect(panel.getByRole("button").filter({ hasText: "raced" })).toHaveCount(1);
  const fromPreview = await panel.innerText();
  await finals.click();
  await expect(panel).not.toContainText("In this session");

  // The tabs switch the main column only.
  const views = page.getByRole("navigation", { name: "Format" });
  await expect(views.getByRole("link")).toHaveText(["Canvas", "Preview"]);
  await views.getByRole("link", { name: "Canvas" }).click();
  await nodeOf(page, "frame:finals").locator(".frame-handle").click();
  await expect(panel).toContainText("In this session");
  expect(await panel.innerText()).toBe(fromPreview);

  await panel.getByRole("button").filter({ hasText: "raced" }).click();
  await expect(panel).toContainText("Open the bracket");
  expect(errors).toEqual([]);
});

// A bracket's races run in its own order, so the session's running order lists it once and moves
// it whole.
test("a session's running order moves a bracket as one entry, keeping its races in order", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, [{ op: "setSession", node: "bracket", session: "quali" }]);
  await openCanvas(page);
  const before = held.graph.frames.find((f) => f.id === "quali").running.sequence;
  const races = before.filter((id) => held.graph.nodes[id].parent === "bracket");
  const groups = before.filter((id) => !races.includes(id));

  await nodeOf(page, "frame:quali").locator(".frame-handle").click();
  const panel = page.locator("main + aside");
  // Every session is listed, so a move shows what it passes; only this one has arrows.
  const sessions = panel.locator("section", { hasText: "Sessions, in running order" });
  await expect(sessions.locator("li li")).toHaveText([/Qualifying/, /Finals/]);
  await expect(sessions.getByRole("button")).toHaveCount(2);
  await expect(sessions.getByRole("button", { name: "Run Qualifying later" })).toBeEnabled();
  const order = panel.locator("section", { hasText: "Groups, in running order" }).locator("li");
  await expect(order).toHaveCount(3);
  await expect(order.nth(2)).toContainText("Bracket");
  await order.nth(2).getByRole("button", { name: "Run Bracket earlier" }).click();

  await expect.poll(() => held.edits.at(-1)?.set?.sequence).toEqual([groups[0], ...races, groups[1]]);
  await expect(order.nth(1)).toContainText("Bracket");
  expect(errors).toEqual([]);
});

test("a draw's line-ups say how many pilots each has and how many are left over, as the seats change", async ({ page }) => {
  await answer(page, [
    { op: "addItem", node: "draw", list: "lineups" },
    { op: "connect", from: { node: "entrants", out: "out" }, to: { node: "draw", in: "in" } },
  ]);
  await openCanvas(page);
  await nodeOf(page, "draw").click({ position: { x: 20, y: 8 } });
  await unfold(page, "Line-ups");
  // A line of the table: its name and its count, the other cells being inputs.
  const line = (text) => page.locator("aside").getByText(text, { exact: true }).locator("../..");
  await expect(line("All line-ups")).toHaveText("All line-ups12");
  await expect(line("Not in a line-up")).toHaveText("Not in a line-up4");
  await shoot(page, "format-draw-pilot-counts");

  await page.getByLabel("Seats for every line-up").fill("8");
  await page.getByLabel("Seats for every line-up").press("Enter");
  await expect(line("All line-ups")).toHaveText("All line-ups16");
  await expect(line("Not in a line-up")).toHaveText("Not in a line-up0");
});

test("a draw that makes enough line-ups for everyone does so in its group too, and offers no adding by hand", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, [
    { op: "connect", from: { node: "entrants", out: "out" }, to: { node: "draw", in: "in" } },
    { op: "connect", from: { node: "draw", out: "H1" }, to: { node: "group-a", in: "lu0" } },
  ]);
  await openCanvas(page);
  await nodeOf(page, "draw").click({ position: { x: 20, y: 8 } });
  await unfold(page, "Line-ups");
  const aside = page.locator("aside");
  const add = aside.getByRole("button", { name: "Add a line-up" });
  const pilots = () => aside.getByLabel("Line-up name", { exact: true });
  await expect(add).toBeVisible();
  await aside.getByLabel("Line-ups", { exact: true }).selectOption("everyone");
  await expect(pilots()).toHaveCount(3);
  await expect(add).toHaveCount(0);
  await expect(aside.getByRole("button", { name: /^Remove Heat/ })).toHaveCount(0);

  await aside.getByLabel("Fill", { exact: true }).selectOption("even");
  await expect.poll(() => held.edits.at(-1).set).toEqual({ fill: "even" });
  await shoot(page, "format/draw-enough-for-everyone");

  await nodeOf(page, "group-a").click();
  await unfold(page, "Line-ups");
  await expect(pilots()).toHaveCount(3);
  await expect(add).toHaveCount(0);
  await expect(aside.getByText("Draw makes these, enough for everyone")).toBeVisible();
  await shoot(page, "format/group-made-by-draw");
  expect(errors).toEqual([]);
});

test("a group with several line-ups can rank them one after another and fly the last first", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page);
  await openCanvas(page);
  await nodeOf(page, "group-a").click();
  const aside = page.locator("aside");
  const rankPilots = setting(page, "Rank pilots");
  await unfold(page, "Rounds");
  await unfold(page, "Line-ups");
  await expect(setting(page, "Rounds combine by")).toBeVisible();
  await expect(rankPilots).toHaveCount(0);

  await aside.getByRole("button", { name: "Add a line-up" }).click();
  await expect(rankPilots).toHaveValue("together");
  await rankPilots.selectOption("byLineup");
  await expect.poll(() => held.edits.at(-1)).toEqual(expect.objectContaining({ op: "updateNode", node: "group-a", set: { rankByLineup: true } }));
  await rankPilots.scrollIntoViewIfNeeded();
  await shoot(page, "format/line-up-choices");

  const races = aside.getByRole("button", { name: /A\/H\d/ });
  const inOrder = await races.allTextContents();
  await aside.getByLabel("Fly", { exact: true }).selectOption("last");
  await expect(races).toHaveText([...inOrder].reverse());
  expect(errors).toEqual([]);
});

test("a node's settings fold to lines that say what they are set to, and stay as they were left for the next node", async ({ page }) => {
  const errors = trackConsoleErrors(page);
  const held = await answer(page, [{ op: "connect", from: { node: "entrants", out: "out" }, to: { node: "group-a", in: "lu0" } }]);
  const [first, second] = Object.values(held.graph.nodes).filter((n) => n.type === "rankingGroup" && !n.parent);
  await openCanvas(page);
  await nodeOf(page, first.id).click();
  const aside = page.locator("main + aside");
  const section = (title) => aside.getByRole("button", { name: new RegExp(`^${title}`) });
  await expect(section("Names")).toContainText(`${first.code} · Qualifying session`);
  await expect(setting(page, "Name")).toHaveCount(0);
  await shoot(page, "format/settings-folded");

  await section("Rounds").click();
  await setting(page, "Rounds combine by").selectOption("wins");
  await expect(setting(page, "Repeats")).toBeDisabled();
  await page.getByRole("button", { name: "About Winner must finish" }).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toBeVisible();
  const [bubble, panel] = await Promise.all([tip.boundingBox(), aside.boundingBox()]);
  expect(bubble.x).toBeGreaterThanOrEqual(panel.x);
  expect(bubble.x + bubble.width).toBeLessThanOrEqual(panel.x + panel.width);
  await shoot(page, "format/settings-tip");
  await section("Rounds").click();
  await expect(section("Rounds")).toContainText("First to 2 wins");

  // Too few seats for the pilots wired in shows without unfolding anything.
  await expect(section("Line-ups")).toContainText("1 line-up has more pilots than seats");
  await section("Line-ups").click();
  await setting(page, "Seats for every line-up").fill("16");
  await setting(page, "Seats for every line-up").press("Enter");
  await expect.poll(() => held.graph.nodes[first.id].lineups[0].seats).toBe(16);
  await section("Line-ups").click();
  await expect(section("Line-ups")).toContainText("1 with 16 seats");
  await section("Line-ups").click();

  await nodeOf(page, second.id).click();
  await expect(aside.getByRole("button", { expanded: true })).toHaveText(["Line-ups"]);
  expect(errors).toEqual([]);
});

test("a link to a node's section, as the race bar's countdown has, unfolds it", async ({ page }) => {
  await answer(page);
  await page.goto("/format?node=group-a&section=Race%20control");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(setting(page, "Countdown")).toBeVisible();
  await expect(setting(page, "Race distance")).toHaveCount(0);
});

test("a ranking can be read for one category, with each pilot's place in it all, and the choice stays for the next node", async ({ page }) => {
  const held = await answer(page);
  const place = (pilotId, at, overall) => ({ pilotId, place: at, tied: false, overall });
  const categories = [{ id: 7, name: "Club Members", places: { board: [place(4, 1, 2), place(9, 2, 5)] } }];
  await page.route("**/api/events/1/format", (route) => route.fulfill({ json: { data: held.view({ categories }), error: null } }));
  await openCanvas(page, { edit: false });
  await nodeOf(page, "board").click();
  const pilots = page.getByRole("combobox", { name: "Pilots", exact: true });
  await pilots.selectOption("Club Members");
  await expect(page.getByRole("table", { name: "Club Members" }).locator("tbody tr")).toHaveText([/1.*Pilot 4.*2/, /2.*Pilot 9.*5/]);
  await shoot(page, "format-category");
  await nodeOf(page, "group-a").click();
  await expect(pilots).toHaveValue("7");
  await expect(page.getByText("Nobody in Club Members is in it.")).toBeVisible();
});
