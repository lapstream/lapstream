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

// An event's track: its course, the layout image it is drawn over, and the active event's line on the feed
// (docs/design/track-page.md).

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

async function feedTrack() {
  const res = await request(server).get("/api/feed");
  return res.body.data.event.track;
}

const layoutFile = (id) => path.join(path.dirname(process.env.DB_PATH), "track-layouts", `${id}.png`);

// Puts a copy of `from`, `{ savedTrackId }` or `{ eventId }`, in place of an event's track.
const copyTo = (eventId, from) => request(server).post(`/api/events/${eventId}/track/copy`).send(from);
const hasEvent = (id) => ({ events }) => events.some((event) => event.id === id);
// The tracks there are, and the one of them that `matches`.
const allTracks = async () => (await request(server).get("/api/tracks")).body.data;
const listed = async (matches) => (await allTracks()).find(matches);
// A race at the event that finished then, or was marked Not a race.
const finishRace = (eventId, finishedAt, notARace = 0) =>
  run("INSERT INTO heats (eventId, heatNumber, finishedAt, notARace) VALUES (@eventId, 1, @finishedAt, @notARace)", { eventId, finishedAt, notARace });

// A race at the event with a lap whose sector between the two timing points `ids` was timed.
function timeSplitsAt(eventId, ids) {
  const pilotId = raceStore.createPilot({ name: "Split Pilot", code: "SPLIT" }).id;
  const heatId = run("INSERT INTO heats (eventId, heatNumber, timingPointsJson) VALUES (@eventId, 1, @ids)", { eventId, ids: JSON.stringify(ids) }).lastInsertRowid;
  const lapId = run("INSERT INTO laps (pilotId, heatId, lapTime, lapNumber) VALUES (@pilotId, @heatId, 30, 1)", { pilotId, heatId }).lastInsertRowid;
  run("INSERT INTO lap_sectors (lapId, sectorIndex, timeMs) VALUES (@lapId, 2, 9000)", { lapId });
}

test("an event has no track until one is drawn, then keeps its course and aspect", async () => {
  const id = await createEvent("Track Round Trip");
  let res = await request(server).get(`/api/events/${id}/track`);
  assert.deepStrictEqual(res.body.data, { course: [], obstacles: [], loneTimingPoints: [], points: [], aspect: null, size: null, layout: false, timedPoints: [], savedAs: null });

  const drawn = withGate({ name: "  Top gate " });
  res = await request(server)
    .put(`/api/events/${id}/track`)
    .send({ ...drawn, obstacles: [...drawn.obstacles, { ...FLAG, tall: 3.504 }], course: [...drawn.course, { ...FLAG_PASS, obstacle: "f", round: true, reach: 0.05 }, { controlPoint: [0.123456789, 0.5], height: 4.004 }], loneTimingPoints: [{ id: "b", at: [0.9, 0.5] }], aspect: 16 / 9, size: { width: 80.004, gate: 1.5 } });
  assert.strictEqual(res.status, 200);
  const { course, obstacles, loneTimingPoints, points, aspect, size } = res.body.data;
  assert.deepStrictEqual(course.at(-1), { controlPoint: [0.12346, 0.5], height: 4 }, "kept to five places, and to the centimetre");
  assert.deepStrictEqual(course.at(-2), { obstacle: "f", level: 1, flown: "clockwise", round: true, reach: 0.05 });
  assert.deepStrictEqual(course[2], { obstacle: "g", level: 2, flown: "through", timingPoint: "a" });
  assert.deepStrictEqual(obstacles, [GATE, { ...FLAG, tall: 3.5 }]);
  assert.deepStrictEqual(loneTimingPoints, [{ id: "b", at: [0.9, 0.5] }]);
  assert.strictEqual(aspect, 16 / 9);
  assert.deepStrictEqual(size, SIZE, "to the centimetre");
  assert.ok(points.length > course.length, "the line has points of its own at the gate");
});

test("a track refuses what no course can have", async () => {
  const id = await createEvent("Track Refusals");
  const put = (body) => request(server).put(`/api/events/${id}/track`).send(body);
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
  for (const [what, body] of Object.entries(refused)) assert.strictEqual((await put(body)).status, 400, what);
  assert.strictEqual((await put(withGate())).status, 200, "the course they are all one step from");
  assert.strictEqual((await request(server).put("/api/events/999999/track").send(tracedTrack(LOOP))).status, 400);
  assert.strictEqual((await request(server).get("/api/events/999999/track")).status, 404);
});

test("a gate's entry and exit are kept, and the line goes by them", async () => {
  const id = await createEvent("Track Turns");
  const put = async (over) => (await request(server).put(`/api/events/${id}/track`).send(withGate({}, over))).body.data;
  const plain = await put({});
  const turning = await put({ entered: "over", exited: "left" });
  const pass = turning.course.find(({ obstacle }) => obstacle);
  assert.deepStrictEqual([pass.entered, pass.exited], ["over", "left"]);
  assert.notDeepStrictEqual(turning.points, plain.points);
});

test("a dive gate, and what is off the ground, are kept as they are set", async () => {
  const id = await createEvent("Track Heights");
  const dive = { id: "d", kind: "dive", name: "", at: [0.8, 0.5], orientation: 90, high: 1, raised: 0, tall: 2, rise: 0.5, side: 0 };
  const obstacles = [{ ...GATE, stand: "block" }, dive, { ...FLAG, raised: 1 }];
  const res = await request(server).put(`/api/events/${id}/track`).send(tracedTrack(LOOP, [], { obstacles }));
  assert.strictEqual(res.status, 200, res.body.error?.message);
  assert.deepStrictEqual(res.body.data.obstacles, obstacles);
});

test("an obstacle that isn't part of the lap is kept, and leaves the line as it was", async () => {
  const id = await createEvent("Track Standing");
  const put = (body) => request(server).put(`/api/events/${id}/track`).send(body);
  const { points } = (await put(tracedTrack(LOOP))).body.data;
  const res = await put(tracedTrack(LOOP, [], { obstacles: [GATE, GRID] }));
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual([res.body.data.obstacles, res.body.data.points], [[GATE, GRID], points]);
});

test("a layout image is stored with its aspect, and a bad aspect leaves the stored one alone", async () => {
  const id = await createEvent("Track Layout");
  let res = await request(server).post(`/api/events/${id}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: 1.5 });
  assert.strictEqual(res.status, 200);
  res = await request(server).get(`/api/events/${id}/track`);
  assert.deepStrictEqual(res.body.data, { course: [], obstacles: [], loneTimingPoints: [], points: [], aspect: 1.5, size: null, layout: true, timedPoints: [], savedAs: null });

  const image = await request(server).get(`/api/events/${id}/track/layout`);
  assert.strictEqual(image.status, 200);
  assert.strictEqual(image.headers["content-type"], "image/png");

  const before = fs.statSync(layoutFile(id)).mtimeMs;
  res = await request(server).post(`/api/events/${id}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: "wide" });
  assert.strictEqual(res.status, 400);
  assert.strictEqual(fs.statSync(layoutFile(id)).mtimeMs, before);
  assert.strictEqual((await request(server).get(`/api/events/${id}/track`)).body.data.aspect, 1.5);
});

test("the active event's line reaches the feed once it is a loop, and follows its edits", async () => {
  const id = await createEvent("Track On Air", true);
  const put = (event, body) => request(server).put(`/api/events/${event}/track`).send(body);
  assert.strictEqual(await feedTrack(), null);

  await put(id, tracedTrack(LOOP.slice(0, 2)));
  assert.strictEqual(await feedTrack(), null, "two points are not a loop");

  await put(id, withGate());
  const { points, timingPoints, aspect, ...rest } = await feedTrack();
  assert.deepStrictEqual([points[0], aspect, rest], [LOOP[0], 1, {}], "the line alone: the overlays know nothing of gates");
  assert.deepStrictEqual(timingPoints.map((point) => point.id), ["a"]);
  assert.ok(timingPoints[0].along > 0.25 && timingPoints[0].along < 0.75, "in the side opposite the start");

  // Another event's track stays off the feed.
  const other = await createEvent("Track Off Air");
  await put(other, tracedTrack(LOOP.slice(1)));
  assert.deepStrictEqual((await feedTrack()).points, points);

  await request(server).post(`/api/events/${other}/activate`);
  const { points: others, ...noTimers } = await feedTrack();
  assert.deepStrictEqual(noTimers, { timingPoints: [], aspect: 1 });
  assert.ok(LOOP.slice(1).every(([x, y]) => others.some((point) => point[0] === x && point[1] === y)), "through each of its own points");
  await request(server).post(`/api/events/${id}/activate`);
});

test("deleting an event takes its track and layout image with it", async () => {
  const id = await createEvent("Track Deleted");
  await request(server).put(`/api/events/${id}/track`).send(tracedTrack(LOOP));
  await request(server).post(`/api/events/${id}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: 1 });
  assert.ok(fs.existsSync(layoutFile(id)));

  assert.strictEqual((await request(server).delete(`/api/events/${id}`)).status, 200);
  assert.ok(!fs.existsSync(layoutFile(id)));
  assert.strictEqual(raceStore.getEventTrack(id), null);
});

test("a track saved by name is copied whole to another event, and neither changes the other after", async () => {
  const from = await createEvent("Saved Track Source");
  await request(server).put(`/api/events/${from}/track`).send({ ...withGate(), size: SIZE });
  await request(server).post(`/api/events/${from}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: 1.5 });
  const drawn = (await request(server).get(`/api/events/${from}/track`)).body.data;
  let res = await request(server).post("/api/saved-tracks").send({ eventId: from, name: " Club field " });
  assert.strictEqual(res.status, 200);
  const { id } = res.body.data;

  const to = await createEvent("Saved Track Target", true);
  res = await copyTo(to, { savedTrackId: id });
  assert.deepStrictEqual(res.body.data, { ...drawn, savedAs: { id, name: "Club field", changed: false } });
  assert.deepStrictEqual(drawn.size, SIZE);
  assert.ok(fs.existsSync(layoutFile(to)));
  assert.deepStrictEqual((await feedTrack()).points, drawn.points, "it is on air at once, at the active event");

  await request(server).put(`/api/events/${to}/track`).send(tracedTrack(LOOP));
  assert.strictEqual((await listed((track) => track.savedTrackId === id)).obstacles.length, 1);

  // Saved again under the same name, it is replaced only when asked, its layout image too.
  const bare = await createEvent("Saved Track Bare");
  await request(server).put(`/api/events/${bare}/track`).send(tracedTrack(LOOP));
  res = await request(server).post("/api/saved-tracks").send({ eventId: bare, name: "club FIELD" });
  assert.deepStrictEqual([res.status, res.body.error.code], [400, "DUPLICATE"]);
  res = await request(server).post("/api/saved-tracks").send({ eventId: bare, name: "club FIELD", replace: true });
  assert.strictEqual(res.body.data.id, id);
  res = await copyTo(to, { savedTrackId: id });
  assert.deepStrictEqual([res.body.data.obstacles, res.body.data.layout], [[], false]);
  assert.ok(!fs.existsSync(layoutFile(to)), "a track with no layout image leaves the old one behind");
  assert.strictEqual((await request(server).get(`/api/events/${from}/track`)).body.data.layout, true);
});

test("an event's track knows which saved one it is kept as, and whether it has changed since", async () => {
  const eventId = await createEvent("Saved Track Kept");
  const path = `/api/events/${eventId}/track`;
  const savedAs = async (of = path) => (await request(server).get(of)).body.data.savedAs;
  const save = (body) => request(server).post("/api/saved-tracks").send({ eventId, ...body });
  const addLayout = (imageData) => request(server).post(`${path}/layout`).send({ imageData, aspect: 1 });
  await request(server).put(path).send(tracedTrack(LOOP));
  await addLayout(TINY_PNG_DATA_URL);
  const { id } = (await save({ name: "Kept" })).body.data;
  assert.deepStrictEqual(await savedAs(), { id, name: "Kept", changed: false });

  const res = await request(server).put(path).send(tracedTrack(LOOP.toReversed()));
  assert.strictEqual(res.body.data.savedAs.changed, true, "a save says so itself");
  const copy = (await request(server).post(`/api/events/${eventId}/duplicate`).send({ name: "Saved Track Kept, copied" })).body.data.id;
  assert.deepStrictEqual(await savedAs(`/api/events/${copy}/track`), { id, name: "Kept", changed: true });
  await save({ name: "Kept", replace: true });
  assert.strictEqual((await savedAs()).changed, false);

  // Another picture of the same kind, which nothing in the database tells apart.
  await addLayout(`data:image/png;base64,${Buffer.from("another").toString("base64")}`);
  assert.strictEqual((await savedAs()).changed, true);

  await request(server).put(`/api/saved-tracks/${id}`).send({ name: "Renamed" });
  assert.strictEqual((await savedAs()).name, "Renamed");
  await request(server).delete(`/api/saved-tracks/${id}`);
  assert.strictEqual(await savedAs(), null);
});

test("a saved track is renamed and deleted, and what can't be saved or copied is refused", async () => {
  const eventId = await createEvent("Saved Track Refusals");
  const save = (body) => request(server).post("/api/saved-tracks").send(body);
  assert.strictEqual((await save({ eventId, name: "Nothing" })).status, 400, "nothing is drawn");
  await request(server).put(`/api/events/${eventId}/track`).send(tracedTrack(LOOP.toReversed()));
  assert.strictEqual((await save({ eventId, name: "  " })).body.error.code, "BAD_VALUE");
  assert.strictEqual((await save({ name: "No event" })).status, 400);

  const { id } = (await save({ eventId, name: "Winter" })).body.data;
  await request(server).put(`/api/saved-tracks/${id}`).send({ name: "Winter hall" });
  assert.strictEqual((await listed((track) => track.savedTrackId === id)).name, "Winter hall");
  await request(server).delete(`/api/saved-tracks/${id}`);
  assert.strictEqual((await listed(hasEvent(eventId))).name, null, "the event's own copy is still there to be found");
  assert.strictEqual((await request(server).delete(`/api/saved-tracks/${id}`)).status, 404);
  assert.strictEqual((await copyTo(eventId, { savedTrackId: id })).status, 404);
  assert.strictEqual((await copyTo(eventId, { eventId: await createEvent("Nothing To Copy") })).status, 404);
  assert.strictEqual((await copyTo(eventId, {})).status, 400);
  assert.strictEqual((await copyTo(eventId, { eventId })).status, 400);
  assert.strictEqual((await request(server).get(`/api/events/${eventId}/track`)).body.data.course.length, LOOP.length);
});

test("a saved track's timing point is a new place where races were timed at it elsewhere, and the same one where not", async () => {
  const eventId = await createEvent("Saved Track Timed");
  const put = (body) => request(server).put(`/api/events/${eventId}/track`).send(body);
  const points = [{ id: "a", at: [0.1, 0.5] }, { id: "b", at: [0.5, 0.2] }, { id: "c", at: [0.9, 0.5] }];
  await put(tracedTrack(LOOP, points));
  const { id } = (await request(server).post("/api/saved-tracks").send({ eventId, name: "Timed" })).body.data;
  // Races here have been timed at a and b, and b and c have since been moved.
  await put(tracedTrack(LOOP, [points[0], { id: "b", at: [0.6, 0.2] }, { id: "c", at: [0.9, 0.6] }]));
  timeSplitsAt(eventId, ["a", "b"]);

  const copied = (await copyTo(eventId, { savedTrackId: id })).body.data.loneTimingPoints;
  assert.deepStrictEqual(copied.map(({ at }) => at), points.map(({ at }) => at));
  assert.deepStrictEqual([copied[0].id, copied[2].id], ["a", "c"]);
  assert.match(copied[1].id, /^b-.+/, "the timer at b goes with it, and its records don't");
});

test("every track is listed, an event's own too, with its picture, its lap and the events with it, the latest first", async () => {
  const [earlier, later, unflown, changed] = [await createEvent("Listed In May"), await createEvent("Listed In June"), await createEvent("Listed To Come"), await createEvent("Listed Changed")];
  const put = (id, body) => request(server).put(`/api/events/${id}/track`).send(body);
  await put(earlier, { ...withGate(), obstacles: [...withGate().obstacles, GRID], size: SIZE });
  finishRace(earlier, "2026-05-09T15:00:00.000Z");
  finishRace(earlier, "2026-08-01T15:00:00.000Z", 1);
  finishRace(later, "2026-06-13T15:00:00.000Z");

  const own = await listed(hasEvent(earlier));
  const { line, lapMetres, ...rest } = own;
  assert.deepStrictEqual(rest, {
    savedTrackId: null,
    name: null,
    obstacles: [{ kind: "gate", at: GATE.at, orientation: 0 }],
    aspect: 1,
    size: { width: 80, height: 80 },
    events: [{ id: earlier, name: "Listed In May", location: null, lastRaceAt: "2026-05-09T15:00:00.000Z", changed: false }],
  });
  assert.deepStrictEqual(line[0], LOOP[0], "from the start/finish");
  assert.ok(line.length < 200, `${line.length} points is more than a small picture needs`);
  const round = line.reduce((sum, [x, y], i) => sum + Math.hypot(x - line.at(i - 1)[0], y - line.at(i - 1)[1]), 0);
  assert.ok(Math.abs(round * 80 - lapMetres) < 2, `${lapMetres} m is the way round the line`);

  // The same track at other events is one track, saved by name or not.
  await copyTo(later, { eventId: earlier });
  await copyTo(unflown, { eventId: earlier });
  const eventsOf = async (id) => (await listed(hasEvent(id))).events.map((event) => event.id);
  assert.deepStrictEqual(await eventsOf(earlier), [later, earlier, unflown]);
  const { id } = (await request(server).post("/api/saved-tracks").send({ eventId: later, name: "Listed" })).body.data;
  assert.strictEqual((await listed(hasEvent(unflown))).savedTrackId, id, "saving one event's saves them all");

  await copyTo(changed, { savedTrackId: id });
  await put(changed, withGate({ name: "Moved" }));
  const saved = await listed((track) => track.savedTrackId === id);
  assert.deepStrictEqual(saved.events.map((event) => [event.id, event.changed]), [[later, false], [earlier, false], [changed, true], [unflown, false]]);

  await put(unflown, withGate({ name: "Moved on the day" }));
  assert.strictEqual((await listed(hasEvent(unflown))).savedTrackId, id, "a change to one of those saved with it is a change to the saved track");
});

test("a track drawn afresh after clearing a saved one is the event's own, and one put back is still the saved one", async () => {
  const eventId = await createEvent("Cleared");
  const put = (body) => request(server).put(`/api/events/${eventId}/track`).send(body);
  await put(tracedTrack(LOOP));
  const { id } = (await request(server).post("/api/saved-tracks").send({ eventId, name: "Before clearing" })).body.data;
  await put(tracedTrack([]));
  assert.strictEqual(await listed(hasEvent(eventId)), undefined, "an empty map is no track");

  assert.strictEqual((await put(tracedTrack(LOOP))).body.data.savedAs.id, id, "as Undo does");
  await put(tracedTrack([]));
  assert.strictEqual((await put(tracedTrack(LOOP.slice(1)))).body.data.savedAs, null);
  assert.strictEqual((await listed(hasEvent(eventId))).name, null);
});
