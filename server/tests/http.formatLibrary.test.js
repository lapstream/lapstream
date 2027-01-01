const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, callerFor } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");
const { run } = require("../db/db");

// Every format there is, listed for the All formats page with the events that used each (docs/design/format-graph.md):
// what an event's was built from, and whether it has been changed since.

const call = callerFor(server);
const sent = async (...asked) => {
  const res = await call(...asked);
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
};
const listed = async (matches) => (await request(server).get("/api/formats")).body.data.filter(matches);
const hasEvent = (id) => ({ events }) => events.some((event) => event.id === id);
const idsOf = ({ events }) => events.map(({ id }) => id);
// What tells one from another, and the events that used it.
const inBrief = ({ savedFormatId, preset, name, startedFrom, events }) => ({ savedFormatId, preset, name, startedFrom, events: events.map(({ id }) => id) });
const formatOf = async (eventId) => (await listed(hasEvent(eventId))).map(inBrief);

// An event with its format built from `source`, if one is given.
async function newEvent(name, source = null) {
  const { id } = await sent("post", "/api/events", { name, location: `${name} field` });
  if (source) await sent("post", `/api/events/${id}/format/build`, source);
  return id;
}
const addSession = (eventId, name = "Extra") => sent("post", `/api/events/${eventId}/format/edits`, { op: "addSession", name });
const saveAs = async (eventId, name) => (await sent("post", "/api/saved-formats", { eventId, name })).id;
const finishRace = (eventId, finishedAt, notARace = 0) =>
  run("INSERT INTO heats (eventId, heatNumber, finishedAt, notARace) VALUES (@eventId, 1, @finishedAt, @notARace)", { eventId, finishedAt, notARace });
const TIERED = "Qualifying into tiered finals";

test("every format is listed: the saved ones, the built-in ones, and each event's own, with the events that used them", async () => {
  const { id: savedFormatId } = await sent("post", "/api/saved-formats", { preset: "one-final" });
  await sent("put", `/api/saved-formats/${savedFormatId}`, { name: "Club night", description: "An evening." });
  const [june, july, unraced] = [await newEvent("June", { savedFormatId }), await newEvent("July", { savedFormatId }), await newEvent("Unraced", { savedFormatId })];
  const changed = await newEvent("Changed", { preset: "tiered-finals" });
  const builtIn = await newEvent("Built in", { preset: "tiered-finals" });
  await newEvent("Empty");
  finishRace(june, "2026-06-10T10:00:00.000Z");
  finishRace(july, "2026-07-10T10:00:00.000Z");
  finishRace(june, "2026-08-01T10:00:00.000Z", 1);
  await addSession(changed);
  const unused = await sent("post", "/api/saved-formats", { preset: "one-final" });
  await sent("put", `/api/saved-formats/${unused.id}`, { name: "A name before it" });

  const all = await listed(() => true);
  const clubNight = all.find((format) => format.savedFormatId === savedFormatId);
  assert.deepStrictEqual(
    { ...clubNight, events: clubNight.events.slice(0, 1) },
    { savedFormatId, preset: null, name: "Club night", description: "An evening.", disciplines: 1, startedFrom: null, events: [{ id: july, name: "July", location: "July field", lastRaceAt: "2026-07-10T10:00:00.000Z" }] }
  );
  assert.ok(all.indexOf(clubNight) < all.findIndex(({ name }) => name === "A name before it"), "the one raced last comes first");
  assert.deepStrictEqual(idsOf(clubNight), [july, june, unraced], "the latest raced first, a race marked Not a race left out");
  assert.deepStrictEqual(inBrief(all.find(({ preset }) => preset === "tiered-finals")), { savedFormatId: null, preset: "tiered-finals", name: TIERED, startedFrom: null, events: [builtIn] });
  assert.deepStrictEqual(await formatOf(changed), [{ savedFormatId: null, preset: null, name: null, startedFrom: TIERED, events: [changed] }]);
  assert.ok(!all.some(({ events }) => events.some(({ name }) => name === "Empty")), "an event with no format has none to list");
});

test("going back a version goes back to what that one was built from", async () => {
  const eventId = await newEvent("Back and forth", { preset: "practice" });
  await addSession(eventId);
  await addSession(eventId, "Another");
  const restore = (version) => sent("post", `/api/events/${eventId}/format/versions/${version}/restore`, {});
  await restore(1);
  assert.strictEqual((await formatOf(eventId))[0].preset, "practice");
  await restore(2);
  assert.deepStrictEqual([(await formatOf(eventId))[0].preset, (await formatOf(eventId))[0].startedFrom], [null, "Practice"]);
});

test("a changed format is one format for the event, the copies of the event and the events built from it, until one changes it", async () => {
  const first = await newEvent("May", { preset: "practice" });
  await addSession(first);
  const { id: copy } = await sent("post", `/api/events/${first}/duplicate`);
  const other = await newEvent("June, from May", { eventId: first });
  assert.deepStrictEqual((await formatOf(first)).map(({ startedFrom, events }) => [startedFrom, events]), [["Practice", [other, copy, first]]]);
  await addSession(other, "More");
  assert.deepStrictEqual([(await formatOf(first))[0].events, (await formatOf(other))[0].events], [[copy, first], [other]]);

  const id = await saveAs(first, "Long practice");
  assert.deepStrictEqual(await formatOf(copy), [{ savedFormatId: id, preset: null, name: "Long practice", startedFrom: null, events: [copy, first] }], "saved from one, it is the same one at both");
  assert.strictEqual((await formatOf(other))[0].savedFormatId, null);
});

test("an event's format is built from another event's as it is now, and not from its own", async () => {
  const from = await newEvent("Source", { preset: "practice" });
  await addSession(from, "Long runs");
  const to = await newEvent("Target", { eventId: from });
  const { sessions, note } = (await call("get", `/api/events/${to}/format`)).body.data;
  assert.ok(sessions.some(({ name }) => name === "Long runs"));
  assert.match(note, /^Built from Source's format/);
  const build = async (eventId, source) => (await call("post", `/api/events/${eventId}/format/build`, source)).body.error?.code;
  assert.strictEqual(await build(to, { eventId: to }), "OWN_FORMAT");
  assert.strictEqual(await build(to, { eventId: await newEvent("Has none") }), "NO_FORMAT");
});

test("the events that used a deleted format stay together, as one that isn't saved by name", async () => {
  const savedFormatId = await saveAs(await newEvent("Autumn", { preset: "practice" }), "Gone by winter");
  const later = await newEvent("Winter", { savedFormatId });
  await sent("delete", `/api/saved-formats/${savedFormatId}`);
  const [format] = await formatOf(later);
  assert.deepStrictEqual([format.savedFormatId, format.preset, format.name, format.startedFrom, format.events.length], [null, null, null, null, 2]);

  const savedAgain = await saveAs(later, "Back by spring");
  assert.deepStrictEqual([(await formatOf(later))[0].savedFormatId, (await formatOf(later))[0].events.length], [savedAgain, 2], "and are all kept by the name it is saved under next");
});

// An event with races for the first of its two disciplines.
async function newPair(name) {
  const eventId = await newEvent(name, { preset: "practice" });
  const entered = raceStore.getEntered(eventId);
  raceStore.saveEntered(eventId, { ...entered, disciplines: [{ ...entered.disciplines[0], name: "5-inch" }, { key: "d2", name: "Tinywhoop", pilotIds: [] }] });
  return eventId;
}

test("a format with a second discipline started from one of its own is the event's own", async () => {
  const eventId = await newPair("Two kinds");
  await sent("post", `/api/events/${eventId}/format/build`, { preset: "one-final", discipline: "d2" });
  const [format] = await listed(hasEvent(eventId));
  assert.deepStrictEqual([format.preset, format.startedFrom, format.disciplines], [null, null, 2]);
});

test("a second discipline can have the same races as the first", async () => {
  const eventId = await newPair("The same for both");
  const raceGroups = ({ graph }) => Object.values(graph.nodes).filter(({ type }) => type === "rankingGroup").length;
  const before = raceGroups(raceStore.getFormat(eventId));
  await sent("post", `/api/events/${eventId}/format/build`, { eventId, discipline: "d2" });
  assert.deepStrictEqual([raceGroups(raceStore.getFormat(eventId)), (await listed(hasEvent(eventId)))[0].disciplines], [before * 2, 2]);
});
