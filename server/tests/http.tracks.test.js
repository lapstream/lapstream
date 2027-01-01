const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const request = require("supertest");
const { bootServer } = require("./testHarness");
const { tracedTrack } = require("./tracedTrack");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { run } = require("../db/db");

// The tracks: what one holds, the layout image it is drawn over, the events that use it, and the active event's line on
// the feed (docs/design/track-page.md).

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const LOOP = [
  [0.1, 0.8],
  [0.1, 0.2],
  [0.9, 0.2],
  [0.9, 0.8],
];
const GATE = { id: "g", kind: "gate", name: "Top gate", at: [0.5, 0.2], orientation: 0, high: 2, raised: 1.25 };
const FLAG_PASS = { level: 1, flown: "clockwise" };
const GRID = { id: "s", kind: "grid", name: "", at: [0.3, 0.9], orientation: 0, high: 1, raised: 0 };
const FLAG = { id: "f", kind: "flag", name: "", at: [0.1, 0.1], orientation: 0, high: 1, raised: 0 };
const SIZE = { width: 80, gate: 1.5 };
// The loop with a gate in its top side, flown at the upper level, where a timer can stand.
const withGate = (gate = {}, pass = {}) =>
  tracedTrack([], [], {
    course: tracedTrack(LOOP).course.toSpliced(2, 0, { obstacle: "g", level: 2, flown: "through", timingPoint: "a", ...pass }),
    obstacles: [{ ...GATE, ...gate }],
  });

async function createEvent(name, isActive = false) {
  const res = await request(server).post("/api/events").send({ name, isActive });
  return res.body.data.id;
}

const feedTrack = async () => (await request(server).get("/api/feed")).body.data.event.track;

const layoutFile = (id) => path.join(path.dirname(process.env.DB_PATH), "layout-images", `${id}.png`);

const get = async (at) => (await request(server).get(at)).body.data;
const create = (body) => request(server).post("/api/tracks").send(body);
const save = (id, body) => request(server).put(`/api/tracks/${id}`).send(body);
const use = (eventId, trackId) => request(server).put(`/api/events/${eventId}/track`).send({ trackId });
const trackOf = (eventId) => get(`/api/events/${eventId}/track`);
// A new track of this name, drawn as `drawing`, and its id.
async function made(name, drawing = tracedTrack(LOOP), over = {}) {
  const res = await create({ name, ...drawing, ...over });
  assert.strictEqual(res.status, 200, res.body.error?.message);
  return res.body.data.id;
}

// A race at the event that finished then, or was marked Not a race.
function finishRace(eventId, finishedAt, notARace = 0) {
  const { id } = raceStore.createHeat({ eventId, source: "feed", label: `Race at ${finishedAt}` });
  run("UPDATE heats SET finishedAt = @finishedAt, notARace = @notARace WHERE id = @id", { id, finishedAt, notARace });
  return id;
}

// A race at the event with a lap whose sector between the two timing points `ids` was timed.
function timeSplitsAt(eventId, ids) {
  const pilotId = raceStore.createPilot({ name: "Split Pilot", code: "SPLIT" }).id;
  const heatId = run("INSERT INTO heats (eventId, heatNumber, timingPointsJson) VALUES (@eventId, 1, @ids)", { eventId, ids: JSON.stringify(ids) }).lastInsertRowid;
  const lapId = run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, 30, 1)", { pilotId, heatId }).lastInsertRowid;
  run("INSERT INTO lap_sectors (lapId, sectorIndex, timeMs) VALUES (@lapId, 2, 9000)", { lapId });
}

test("a track keeps the course, the aspect and the size it is saved with", async () => {
  const drawn = withGate({ name: "  Top gate " });
  const id = await made("Round Trip", {
    ...drawn,
    obstacles: [...drawn.obstacles, { ...FLAG, tall: 3.504 }],
    course: [...drawn.course, { ...FLAG_PASS, obstacle: "f", round: true, reach: 0.05 }, { controlPoint: [0.123456789, 0.5], height: 4.004 }],
    loneTimingPoints: [{ id: "b", at: [0.9, 0.5] }],
    aspect: 16 / 9,
    size: { width: 80.004, gate: 1.5 },
  });
  const { course, obstacles, loneTimingPoints, points, aspect, size, ...rest } = await get(`/api/tracks/${id}`);
  assert.deepStrictEqual(course.at(-1), { controlPoint: [0.12346, 0.5], height: 4 }, "kept to five places, and to the centimetre");
  assert.deepStrictEqual(course.at(-2), { obstacle: "f", level: 1, flown: "clockwise", round: true, reach: 0.05 });
  assert.deepStrictEqual(course[2], { obstacle: "g", level: 2, flown: "through", timingPoint: "a" });
  assert.deepStrictEqual(obstacles, [GATE, { ...FLAG, tall: 3.5 }]);
  assert.deepStrictEqual(loneTimingPoints, [{ id: "b", at: [0.9, 0.5] }]);
  assert.strictEqual(aspect, 16 / 9);
  assert.deepStrictEqual(size, SIZE, "to the centimetre");
  assert.ok(points.length > course.length, "the line has points of its own at the gate");
  assert.deepStrictEqual(rest, { id, name: "Round Trip", layout: false, timedPoints: [], events: [], nextName: "Round Trip (2)" });
});

test("a track refuses what no course can have", async () => {
  const id = await made("Refusals");
  const refused = {
    "a control point off the drawing area": tracedTrack([[1.2, 0.5]]),
    "a control point that isn't a place": tracedTrack([[0.5]]),
    "a course that isn't a list": tracedTrack([], [], { course: "nope" }),
    "too many control points": tracedTrack(Array.from({ length: 501 }, () => [0.5, 0.5])),
    "a timing point off the drawing area": tracedTrack(LOOP, [], { loneTimingPoints: [{ id: "a", at: [0.5, -0.1] }] }),
    "a timing point's id with a space": tracedTrack(LOOP, [], { loneTimingPoints: [{ id: "a > b", at: [0.5, 0.2] }] }),
    "a gate's timing point and a lone one with one id": { ...withGate(), loneTimingPoints: [{ id: "a", at: [0.1, 0.5] }] },
    "no timing points list": tracedTrack(LOOP, [], { loneTimingPoints: undefined }),
    "a nonsense aspect": tracedTrack(LOOP, [], { aspect: 0 }),
    "no aspect": tracedTrack(LOOP, [], { aspect: undefined }),
    "an obstacle of no kind": withGate({ kind: "moat" }),
    "a gate four high": withGate({ high: 4 }),
    "a stacked flag": withGate({ kind: "flag", raised: 0 }, FLAG_PASS),
    "a starting grid in the air": { ...withGate(), obstacles: [...withGate().obstacles, { ...GRID, raised: 1 }] },
    "a flag hung up": withGate({ kind: "flag", high: 1, stand: "hung" }, FLAG_PASS),
    "a gate stood on nothing there is": withGate({ stand: "crane" }),
    "a gate with a sloped top": withGate({ rise: 1 }),
    "a stacked dive gate": withGate({ kind: "dive", raised: 0 }, { flown: "down", level: 1 }),
    "a dive gate in the air": withGate({ kind: "dive", high: 1 }, { flown: "down", level: 1 }),
    "a dive gate's fifth side": withGate({ kind: "dive", high: 1, raised: 0, side: 4 }, { flown: "down", level: 1 }),
    "a dive gate flown straight through": withGate({ kind: "dive", high: 1, raised: 0 }, { flown: "through", level: 1 }),
    "a flag of no height": withGate({ kind: "flag", high: 1, raised: 0, tall: 0 }, FLAG_PASS),
    "a gate entered some way there isn't": withGate({}, { entered: "sideways" }),
    "a flag with a split-S exit": withGate({ kind: "flag", high: 1, raised: 0 }, { ...FLAG_PASS, exited: "over" }),
    "a tunnel flown over": withGate({ kind: "tunnel", high: 1, raised: 0 }, { level: 1, entered: "over" }),
    "a gate gone round": withGate({}, { round: true }),
    "a gate gone round at a distance": withGate({}, { reach: 0.05 }),
    "a flag gone round from nowhere near it": withGate({ kind: "flag", high: 1, raised: 0 }, { ...FLAG_PASS, reach: 0.9 }),
    "a flag flown through": withGate({ kind: "flag", high: 1, raised: 0 }, { level: 1 }),
    "a control point under the ground": { ...withGate(), course: [...withGate().course, { controlPoint: [0.5, 0.5], height: -1 }] },
    "a gate with a flag's height": withGate({ tall: 3 }),
    "a gate under the ground": withGate({ raised: -1 }),
    "a track of no width": { ...withGate(), size: { ...SIZE, width: 0 } },
    "a size with no gate": { ...withGate(), size: { width: 80 } },
    "a level the gate hasn't got": withGate({ high: 1 }),
    "a gate flown over": withGate({}, { flown: "over" }),
    "the starting grid in the lap": withGate({ kind: "grid", high: 1, raised: 0 }),
    "two starting grids": { ...withGate(), obstacles: [...withGate().obstacles, GRID, { ...GRID, id: "s2" }] },
    "a pass through nothing": { ...withGate(), obstacles: [] },
    "a timing point on the start/finish line": { ...withGate(), course: withGate().course.slice(2) },
  };
  for (const [what, body] of Object.entries(refused)) assert.strictEqual((await save(id, body)).status, 400, what);
  assert.strictEqual((await create({ name: "Refused", ...refused["a nonsense aspect"] })).status, 400);
  assert.strictEqual((await save(id, withGate())).status, 200, "the course they are all one step from");
  assert.strictEqual((await save(999999, tracedTrack(LOOP))).status, 404);
  assert.strictEqual((await request(server).get("/api/tracks/999999")).status, 404);
});

test("a gate's entry and exit are kept, and the line goes by them", async () => {
  const id = await made("Turns");
  const put = async (over) => (await save(id, withGate({}, over))).body.data;
  const plain = await put({});
  const turning = await put({ entered: "over", exited: "left" });
  const pass = turning.course.find(({ obstacle }) => obstacle);
  assert.deepStrictEqual([pass.entered, pass.exited], ["over", "left"]);
  assert.notDeepStrictEqual(turning.points, plain.points);
});

test("a dive gate, and what is off the ground, are kept as they are set", async () => {
  const dive = { id: "d", kind: "dive", name: "", at: [0.8, 0.5], orientation: 90, high: 1, raised: 0, tall: 2, rise: 0.5, side: 0 };
  const obstacles = [{ ...GATE, stand: "block" }, dive, { ...FLAG, raised: 1 }];
  const id = await made("Heights", tracedTrack(LOOP, [], { obstacles }));
  assert.deepStrictEqual((await get(`/api/tracks/${id}`)).obstacles, obstacles);
});

test("an obstacle that isn't part of the lap is kept, and leaves the line as it was", async () => {
  const id = await made("Standing");
  const { points } = await get(`/api/tracks/${id}`);
  const res = await save(id, tracedTrack(LOOP, [], { obstacles: [GATE, GRID] }));
  assert.deepStrictEqual([res.body.data.obstacles, res.body.data.points], [[GATE, GRID], points]);
});

test("a layout image is saved with its track, and a save that is refused leaves the stored one alone", async () => {
  const id = await made("Layout", tracedTrack([]), { imageData: TINY_PNG_DATA_URL, aspect: 1.5 });
  const image = await request(server).get(`/api/tracks/${id}/layout`);
  assert.deepStrictEqual([image.status, image.headers["content-type"]], [200, "image/png"]);

  const before = fs.statSync(layoutFile(id)).mtimeMs;
  assert.strictEqual((await save(id, { ...tracedTrack([]), imageData: TINY_PNG_DATA_URL, aspect: "wide" })).status, 400);
  assert.strictEqual((await save(id, { ...tracedTrack(LOOP), imageData: "data:image/gif;base64,AAAA" })).status, 400);
  assert.strictEqual(fs.statSync(layoutFile(id)).mtimeMs, before);
  const { aspect, course, layout } = await get(`/api/tracks/${id}`);
  assert.deepStrictEqual([aspect, course, layout], [1.5, [], true]);

  assert.strictEqual((await save(id, tracedTrack(LOOP))).body.data.layout, true, "a save without an image keeps the one it has");
});

test("the active event's line reaches the feed once it is a loop, and follows the track's edits", async () => {
  const event = await createEvent("On Air", true);
  assert.deepStrictEqual([await trackOf(event), await feedTrack()], [null, null]);

  const id = await made("On Air", tracedTrack(LOOP.slice(0, 2)));
  await use(event, id);
  assert.strictEqual(await feedTrack(), null, "two points are not a loop");

  await save(id, withGate());
  const { points, timingPoints, aspect, ...rest } = await feedTrack();
  assert.deepStrictEqual([points[0], aspect, rest], [LOOP[0], 1, {}], "the line alone: the overlays know nothing of gates");
  assert.deepStrictEqual(timingPoints.map((point) => point.id), ["a"]);
  assert.ok(timingPoints[0].along > 0.25 && timingPoints[0].along < 0.75, "in the side opposite the start");

  // Another event's track stays off the feed.
  const other = await createEvent("Off Air");
  await use(other, await made("Off Air", tracedTrack(LOOP.slice(1))));
  assert.deepStrictEqual((await feedTrack()).points, points);

  await request(server).post(`/api/events/${other}/activate`);
  const { points: others, ...noTimers } = await feedTrack();
  assert.deepStrictEqual(noTimers, { timingPoints: [], aspect: 1 });
  assert.ok(LOOP.slice(1).every(([x, y]) => others.some((point) => point[0] === x && point[1] === y)), "through each of its own points");
  await use(other, id);
  assert.deepStrictEqual((await feedTrack()).points, points, "and follows the event to another track");
});

test("saving as a new track leaves the old one alone, and only the events asked for use the new one", async () => {
  const [moving, staying] = [await createEvent("Moving"), await createEvent("Staying")];
  const old = await made("Hall eight", { ...withGate(), size: SIZE }, { imageData: TINY_PNG_DATA_URL });
  const before = await get(`/api/tracks/${old}`);
  await use(moving, old);
  await use(staying, old);

  const res = await create({ name: before.nextName, ...tracedTrack(LOOP), from: old, useAt: [moving] });
  const made2 = res.body.data;
  assert.deepStrictEqual([made2.name, made2.obstacles, made2.layout, made2.nextName], ["Hall eight (2)", [], true, "Hall eight (3)"]);
  assert.ok(fs.existsSync(layoutFile(made2.id)), "with a copy of the layout image");
  assert.deepStrictEqual([(await trackOf(moving)).id, (await trackOf(staying)).id], [made2.id, old]);
  const { events: _, nextName: __, ...now } = await get(`/api/tracks/${old}`);
  const { events: ___, nextName: ____, ...was } = before;
  assert.deepStrictEqual(now, was);

  // One that can't be used where it was asked for isn't made at all.
  assert.strictEqual((await create({ name: "Nowhere", ...tracedTrack(LOOP), useAt: [999999] })).status, 404);
  assert.ok(!(await get("/api/tracks")).some(({ name }) => name === "Nowhere"));
  assert.strictEqual((await create({ name: "From nowhere", ...tracedTrack(LOOP), from: 999999 })).status, 404);
});

test("no two tracks have one name, whatever its capitals", async () => {
  const id = await made("Village");
  const taken = await create({ name: " village ", ...tracedTrack(LOOP) });
  assert.deepStrictEqual([taken.status, taken.body.error.code], [400, "DUPLICATE"]);
  assert.strictEqual((await create({ name: "  ", ...tracedTrack(LOOP) })).body.error.code, "BAD_VALUE");

  const rename = (name) => request(server).put(`/api/tracks/${id}/name`).send({ name });
  await made("Green");
  assert.strictEqual((await rename("green")).status, 400);
  await rename("Village green");
  assert.strictEqual((await get(`/api/tracks/${id}`)).name, "Village green");
});

test("a track an event uses or has flown can't be deleted, and any other can, its layout image too", async () => {
  const id = await made("To delete", undefined, { imageData: TINY_PNG_DATA_URL });
  const event = await createEvent("Deleting");
  const remove = async () => (await request(server).delete(`/api/tracks/${id}`)).status;
  await use(event, id);
  assert.strictEqual(await remove(), 409, "used, and not flown yet");
  finishRace(event, "2026-02-01T10:00:00.000Z");
  await use(event, await made("Instead"));
  assert.strictEqual(await remove(), 409, "flown, and no longer used");

  const gone = await request(server).delete(`/api/events/${event}`);
  assert.strictEqual(gone.status, 200, gone.body.error?.message);
  assert.ok(fs.existsSync(layoutFile(id)), "the event goes without it");
  assert.strictEqual(await remove(), 200);
  assert.ok(!fs.existsSync(layoutFile(id)));
  assert.strictEqual(await remove(), 404);
});

test("a race stays with the track it was flown on when its event changes to another", async () => {
  const event = await createEvent("Changing");
  const [morning, afternoon] = [await made("Morning"), await made("Afternoon", tracedTrack(LOOP.toReversed()))];
  const flownAt = async (id) => (await get(`/api/tracks/${id}`)).events.map(({ usesIt, lastRaceAt }) => [usesIt, lastRaceAt]);
  await use(event, morning);
  finishRace(event, "2026-05-09T10:00:00.000Z");
  finishRace(event, "2026-05-09T11:00:00.000Z", 1);
  await use(event, afternoon);
  assert.deepStrictEqual([await flownAt(morning), await flownAt(afternoon)], [[[false, "2026-05-09T10:00:00.000Z"]], [[true, null]]]);
  const again = finishRace(event, "2026-05-09T15:00:00.000Z");
  assert.deepStrictEqual(await flownAt(afternoon), [[true, "2026-05-09T15:00:00.000Z"]]);

  // One run again after a change is flown on the event's track as it is then.
  await use(event, morning);
  raceStore.startControlledRun({ heatId: again, startedAtMs: Date.parse("2026-05-09T16:00:00.000Z") });
  assert.deepStrictEqual([await flownAt(morning), await flownAt(afternoon)], [[[true, "2026-05-09T15:00:00.000Z"]], []]);

  assert.strictEqual((await use(event, 999999)).status, 404);
  assert.strictEqual((await use(999999, morning)).status, 404);
  assert.strictEqual((await request(server).get("/api/events/999999/track")).status, 404);
});

test("a timing point is a new place where races at the event were timed at it elsewhere, and the same one where not", async () => {
  const event = await createEvent("Timed");
  const points = [{ id: "a", at: [0.1, 0.5] }, { id: "b", at: [0.5, 0.2] }, { id: "c", at: [0.9, 0.5] }];
  const first = await made("Timed", tracedTrack(LOOP, points));
  const second = await made("Timed elsewhere", tracedTrack(LOOP, [points[0], { id: "b", at: [0.6, 0.2] }, { id: "c", at: [0.9, 0.6] }]));
  await use(event, first);
  timeSplitsAt(event, ["a", "b"]);
  const idsOf = async (id) => (await get(`/api/tracks/${id}`)).loneTimingPoints.map((point) => point.id);

  await use(event, second);
  const [a, b, c] = await idsOf(second);
  assert.deepStrictEqual([a, c], ["a", "c"], "the one in the same place, and the one nothing was timed at");
  assert.match(b, /^b-.+/, "the timer at b goes with it, and its records don't");
  await use(event, first);
  assert.deepStrictEqual(await idsOf(first), ["a", "b", "c"], "going back brings its records back");
  assert.deepStrictEqual((await get(`/api/tracks/${second}`)).timedPoints, [], "nothing was timed on the other");
  assert.deepStrictEqual((await trackOf(event)).timedPoints.toSorted(), ["a", "b"]);

  // The Track page has asked about each one moved before it saves, so what it sends is kept.
  const moved = tracedTrack(LOOP, [{ id: "a", at: [0.1, 0.6] }, ...points.slice(1)]);
  const { id } = (await create({ name: "Timed, redrawn", ...moved, from: first, useAt: [event] })).body.data;
  assert.deepStrictEqual(await idsOf(id), ["a", "b", "c"]);
  assert.deepStrictEqual((await get(`/api/tracks/${id}`)).timedPoints.toSorted(), ["a", "b"], "the event's records go on from its earlier track");
});

test("every track is listed with its picture, its lap and the events that flew it, the latest first", async () => {
  const [earlier, later, unflown] = [await createEvent("In May"), await createEvent("In June"), await createEvent("To Come", true)];
  const id = await made("Listed", { ...withGate(), obstacles: [...withGate().obstacles, GRID], size: SIZE });
  for (const event of [earlier, later, unflown]) await use(event, id);
  finishRace(earlier, "2026-05-09T15:00:00.000Z");
  finishRace(earlier, "2026-08-01T15:00:00.000Z", 1);
  finishRace(later, "2026-06-13T15:00:00.000Z");
  const listed = async () => (await get("/api/tracks")).find((track) => track.id === id);

  const { line, lapMetres, ...rest } = await listed();
  const at = (event, name, lastRaceAt, isActive = false) => ({ id: event, name, location: null, isActive, usesIt: true, lastRaceAt });
  assert.deepStrictEqual(rest, {
    id,
    name: "Listed",
    obstacles: [{ kind: "gate", at: GATE.at, orientation: 0 }],
    aspect: 1,
    size: { width: 80, height: 80 },
    events: [at(later, "In June", "2026-06-13T15:00:00.000Z"), at(earlier, "In May", "2026-05-09T15:00:00.000Z"), at(unflown, "To Come", null, true)],
  });
  assert.deepStrictEqual(line[0], LOOP[0], "from the start/finish");
  assert.ok(line.length < 200, `${line.length} points is more than a small picture needs`);
  const round = line.reduce((sum, [x, y], i) => sum + Math.hypot(x - line.at(i - 1)[0], y - line.at(i - 1)[1]), 0);
  assert.ok(Math.abs(round * 80 - lapMetres) < 2, `${lapMetres} m is the way round the line`);

  await save(id, tracedTrack(LOOP));
  assert.deepStrictEqual((await listed()).obstacles, [], "its picture follows a save");
});
