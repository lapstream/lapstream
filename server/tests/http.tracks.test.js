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
  assert.deepStrictEqual(res.body.data, { course: [], obstacles: [], loneTimingPoints: [], points: [], aspect: null, size: null, layout: false, timedPoints: [] });

  const drawn = withGate({ name: "  Top gate " });
  res = await request(server)
    .put(`/api/events/${id}/track`)
    .send({ ...drawn, course: [...drawn.course, { bend: [0.123456789, 0.5] }], loneTimingPoints: [{ id: "b", at: [0.9, 0.5] }], aspect: 16 / 9, size: { width: 80.004, gate: 1.5 } });
  assert.strictEqual(res.status, 200);
  const { course, obstacles, loneTimingPoints, points, aspect, size } = res.body.data;
  assert.deepStrictEqual(course.at(-1), { bend: [0.12346, 0.5] }, "kept to five places");
  assert.deepStrictEqual(course[2], { obstacle: "g", level: 2, flown: "through", timingPoint: "a" });
  assert.deepStrictEqual(obstacles, [GATE]);
  assert.deepStrictEqual(loneTimingPoints, [{ id: "b", at: [0.9, 0.5] }]);
  assert.strictEqual(aspect, 16 / 9);
  assert.deepStrictEqual(size, SIZE, "to the centimetre");
  assert.ok(points.length > course.length, "the line has points of its own at the gate");
});

test("a track refuses what no course can have", async () => {
  const id = await createEvent("Track Refusals");
  const put = (body) => request(server).put(`/api/events/${id}/track`).send(body);
  const refused = {
    "a bend off the drawing area": tracedTrack([[1.2, 0.5]]),
    "a bend that isn't a place": tracedTrack([[0.5]]),
    "a course that isn't a list": tracedTrack([], [], { course: "nope" }),
    "too many bends": tracedTrack(Array.from({ length: 501 }, () => [0.5, 0.5])),
    "a timing point off the drawing area": tracedTrack(LOOP, [], { loneTimingPoints: [{ id: "a", at: [0.5, -0.1] }] }),
    "a timing point's id with a space": tracedTrack(LOOP, [], { loneTimingPoints: [{ id: "a > b", at: [0.5, 0.2] }] }),
    "a gate's timing point and a lone one with one id": { ...withGate(), loneTimingPoints: [{ id: "a", at: [0.1, 0.5] }] },
    "no timing points list": tracedTrack(LOOP, [], { loneTimingPoints: undefined }),
    "a nonsense aspect": tracedTrack(LOOP, [], { aspect: 0 }),
    "no aspect": tracedTrack(LOOP, [], { aspect: undefined }),
    "an obstacle of no kind": withGate({ kind: "moat" }),
    "a gate four high": withGate({ high: 4 }),
    "a stacked flag": withGate({ kind: "flag", raised: 0 }, { level: 1 }),
    "a flag in the air": withGate({ kind: "flag", high: 1 }, { level: 1 }),
    "a gate under the ground": withGate({ raised: -1 }),
    "a track of no width": { ...withGate(), size: { ...SIZE, width: 0 } },
    "a size with no gate": { ...withGate(), size: { width: 80 } },
    "a level the gate hasn't got": withGate({ high: 1 }),
    "a tunnel flown over": withGate({ kind: "tunnel", high: 1, raised: 0 }, { level: 1, flown: "over" }),
    "a pass through nothing": { ...withGate(), obstacles: [] },
    "an obstacle nobody flies": tracedTrack(LOOP, [], { obstacles: [GATE] }),
    "a timing point on the start/finish line": { ...withGate(), course: withGate().course.slice(2) },
  };
  for (const [what, body] of Object.entries(refused)) assert.strictEqual((await put(body)).status, 400, what);
  assert.strictEqual((await put(withGate())).status, 200, "the course they are all one step from");
  assert.strictEqual((await request(server).put("/api/events/999999/track").send(tracedTrack(LOOP))).status, 400);
  assert.strictEqual((await request(server).get("/api/events/999999/track")).status, 404);
});

test("a layout image is stored with its aspect, and a bad aspect leaves the stored one alone", async () => {
  const id = await createEvent("Track Layout");
  let res = await request(server).post(`/api/events/${id}/track/layout`).send({ imageData: TINY_PNG_DATA_URL, aspect: 1.5 });
  assert.strictEqual(res.status, 200);
  res = await request(server).get(`/api/events/${id}/track`);
  assert.deepStrictEqual(res.body.data, { course: [], obstacles: [], loneTimingPoints: [], points: [], aspect: 1.5, size: null, layout: true, timedPoints: [] });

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
  assert.deepStrictEqual(await feedTrack(), { points: LOOP.slice(1), timingPoints: [], aspect: 1 });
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
  const { points, ...listed } = res.body.data.tracks.find((track) => track.id === id);
  assert.deepStrictEqual(listed, { id, name: "Club field", obstacles: 1, aspect: 1.5 });
  assert.deepStrictEqual(points, drawn.points);

  const to = await createEvent("Saved Track Target", true);
  res = await request(server).post(`/api/events/${to}/track/saved`).send({ savedTrackId: id });
  assert.deepStrictEqual(res.body.data, drawn);
  assert.deepStrictEqual(drawn.size, SIZE);
  assert.ok(fs.existsSync(layoutFile(to)));
  assert.deepStrictEqual((await feedTrack()).points, drawn.points, "it is on air at once, at the active event");

  await request(server).put(`/api/events/${to}/track`).send(tracedTrack(LOOP));
  assert.strictEqual((await request(server).get("/api/saved-tracks")).body.data.find((track) => track.id === id).obstacles, 1);

  // Saved again under the same name, it is replaced only when asked, its layout image too.
  const bare = await createEvent("Saved Track Bare");
  await request(server).put(`/api/events/${bare}/track`).send(tracedTrack(LOOP));
  res = await request(server).post("/api/saved-tracks").send({ eventId: bare, name: "club FIELD" });
  assert.deepStrictEqual([res.status, res.body.error.code], [400, "DUPLICATE"]);
  res = await request(server).post("/api/saved-tracks").send({ eventId: bare, name: "club FIELD", replace: true });
  assert.strictEqual(res.body.data.id, id);
  res = await request(server).post(`/api/events/${to}/track/saved`).send({ savedTrackId: id });
  assert.deepStrictEqual([res.body.data.obstacles, res.body.data.layout], [[], false]);
  assert.ok(!fs.existsSync(layoutFile(to)), "a track with no layout image leaves the old one behind");
  assert.strictEqual((await request(server).get(`/api/events/${from}/track`)).body.data.layout, true);
});

test("a saved track is renamed and deleted, and what can't be saved or copied is refused", async () => {
  const eventId = await createEvent("Saved Track Refusals");
  const save = (body) => request(server).post("/api/saved-tracks").send(body);
  assert.strictEqual((await save({ eventId, name: "Nothing" })).status, 400, "nothing is drawn");
  await request(server).put(`/api/events/${eventId}/track`).send(tracedTrack(LOOP));
  assert.strictEqual((await save({ eventId, name: "  " })).body.error.code, "BAD_VALUE");
  assert.strictEqual((await save({ name: "No event" })).status, 400);

  const { id } = (await save({ eventId, name: "Winter" })).body.data;
  let res = await request(server).put(`/api/saved-tracks/${id}`).send({ name: "Winter hall" });
  assert.ok(res.body.data.tracks.some((track) => track.name === "Winter hall"));
  res = await request(server).delete(`/api/saved-tracks/${id}`);
  assert.ok(!res.body.data.tracks.some((track) => track.id === id));
  assert.strictEqual((await request(server).delete(`/api/saved-tracks/${id}`)).status, 404);
  assert.strictEqual((await request(server).post(`/api/events/${eventId}/track/saved`).send({ savedTrackId: id })).status, 404);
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

  const copied = (await request(server).post(`/api/events/${eventId}/track/saved`).send({ savedTrackId: id })).body.data.loneTimingPoints;
  assert.deepStrictEqual(copied.map(({ at }) => at), points.map(({ at }) => at));
  assert.deepStrictEqual([copied[0].id, copied[2].id], ["a", "c"]);
  assert.match(copied[1].id, /^b-.+/, "the timer at b goes with it, and its records don't");
});
