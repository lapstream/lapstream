const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer, makePilots } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Who is entered in an event (docs/ideas/entrants.md): theirs to change without a new version of the format, and held where
// a line-up has raced.

const call = (method, path, body = {}) => request(server)[method](path).send(body);

// An event with `count` pilots made for it, `prefix` keeping their names its own.
async function newEvent(prefix, count) {
  const eventId = (await call("post", "/api/events", { name: `${prefix} event` })).body.data.id;
  const pilots = (await makePilots(server, Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`))).map((pilot) => pilot.id);
  const base = `/api/events/${eventId}`;
  const change = (body) => call("patch", `${base}/entrants`, body);
  const format = async () => (await call("get", `${base}/format`)).body.data;
  return { eventId, pilots, base, change, format };
}

const entering = (pilotIds) => ({ enter: pilotIds.map((pilotId) => ({ pilotId })) });

test("pilots are entered, given a class and taken out before there is a format", async () => {
  const { pilots, base, change } = await newEvent("ENT", 3);
  const [first, second, third] = pilots;
  assert.deepStrictEqual((await call("get", `${base}/entrants`)).body.data, { disciplines: [{ key: "out", name: null }], classes: [], entrants: [] });

  let res = await change({ enter: [{ pilotId: second }, { pilotId: first, class: " Pro " }, { pilotId: third, class: "Sport" }] });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.entrants, [
    { pilotId: second, disciplines: ["out"], class: null, raced: false, toPlace: false },
    { pilotId: first, disciplines: ["out"], class: "Pro", raced: false, toPlace: false },
    { pilotId: third, disciplines: ["out"], class: "Sport", raced: false, toPlace: false },
  ]);
  assert.deepStrictEqual(res.body.data.classes, ["Pro", "Sport"]);

  res = await change({ remove: [third], change: [{ pilotId: second, class: "Pro" }], enter: [{ pilotId: first }] });
  assert.deepStrictEqual(res.body.data.entrants.map((e) => [e.pilotId, e.class]), [[second, "Pro"], [first, "Pro"]], "one entered already is left as they are");
  assert.deepStrictEqual(res.body.data.classes, ["Pro"], "nobody is in Sport any more");
});

test("a change that makes no sense is refused whole", async () => {
  const { pilots, base, change } = await newEvent("BAD", 2);
  const [first, second] = pilots;
  await change(entering([first]));
  const refused = async (body, message) => {
    const res = await change(body);
    assert.deepStrictEqual([res.status, res.body.error.code], [400, "BAD_ENTRANTS"]);
    assert.match(res.body.error.message, message);
  };
  await refused({ enter: [{ pilotId: second }, { pilotId: 99999 }] }, /no pilot 99999/);
  await refused({ remove: [second] }, /isn't entered/);
  await refused({ change: [{ pilotId: second, class: "Pro" }] }, /isn't entered/);
  await refused({ change: [{ pilotId: first, class: " " }] }, /needs a name/);
  await refused({ change: [{ pilotId: first, disciplines: ["wings"] }] }, /no discipline "wings"/);
  await refused({ change: [{ pilotId: first, disciplines: [] }] }, /which of the event's disciplines/);
  await refused({ enter: first }, /as a list/);
  assert.deepStrictEqual((await call("get", `${base}/entrants`)).body.data.entrants.map((e) => e.pilotId), [first]);
  assert.strictEqual((await call("get", "/api/events/99999/entrants")).status, 404);
});

test("each discipline has its own entrants, and a pilot in several one class", async () => {
  const { eventId, pilots, change, base, format } = await newEvent("DIS", 3);
  const [first, second, third] = pilots;
  const entered = raceStore.getEntered(eventId);
  raceStore.saveEntered(eventId, { ...entered, disciplines: [{ key: "out", name: "Tinywhoop", pilotIds: [] }, { key: "d2", name: "5-inch", pilotIds: [] }] });
  assert.match((await change(entering([first]))).body.error.message, /which of the event's disciplines/);
  await change({ enter: [{ pilotId: first, disciplines: ["out", "d2"], class: "Pro" }, { pilotId: second, disciplines: ["d2"] }, { pilotId: third, disciplines: ["out"] }] });
  const res = await change({ change: [{ pilotId: third, disciplines: ["d2"] }] });
  assert.deepStrictEqual(res.body.data.entrants.map((e) => e.disciplines), [["out", "d2"], ["d2"], ["d2"]]);

  // Practice on one discipline, then its draw moved to the other.
  await call("post", `${base}/format/template`, { preset: "practice" });
  const seatedIn = (view) => Object.values(view.evaluation.nodes).find((n) => n.lineups)?.lineups[0].seats.map((s) => s.pilotId);
  const view = await format();
  assert.deepStrictEqual(seatedIn(view), [first]);
  const [target] = Object.values(view.graph.nodes).filter((n) => Object.values(n.ins).flat().some((ref) => ref.node === "entrants"));
  const [input] = Object.keys(target.ins);
  const moved = await call("post", `${base}/format/edits`, { op: "connect", from: { node: "entrants", out: "d2" }, to: { node: target.id, in: input } });
  assert.strictEqual(moved.status, 200, JSON.stringify(moved.body));
  assert.match(moved.body.data.note, /Entrants \(5-inch\)/);
  assert.deepStrictEqual(seatedIn(moved.body.data), [first, second, third]);
});

test("who is entered stays when the format goes back a version, and is held once a line-up has raced", async () => {
  const { pilots, base, change, format } = await newEvent("RAC", 8);
  await change(entering(pilots.slice(0, 6)));
  await call("post", `${base}/format/template`, { preset: "one-final" });
  await call("post", `${base}/format/edits`, { op: "updateNode", node: "finals", set: { repeats: 5 } });
  await change(entering([pilots[6]]));
  const back = await call("post", `${base}/format/versions/1/restore`);
  assert.strictEqual(back.status, 200, JSON.stringify(back.body));
  assert.deepStrictEqual(back.body.data.entered.pilotIds, pilots.slice(0, 7));

  // One heat of the first round, typed in.
  const { evaluation } = await format();
  const seated = evaluation.nodes.qualifying.lineups[0].seats.map((s) => s.pilotId);
  const results = seated.map((pilotId, i) => ({ pilotId, laps: [30 + i, 30 + i, 30 + i], didNotStart: false }));
  const flown = await call("post", `${base}/format/slots/qualifying:1:0/races`, { results });
  assert.strictEqual(flown.status, 200, JSON.stringify(flown.body));
  const res = await change({ remove: [seated[0]] });
  assert.deepStrictEqual([res.status, res.body.error.code], [422, "RACED"]);
  assert.deepStrictEqual((await format()).entered.pilotIds, pilots.slice(0, 7));
  const { entrants } = (await call("get", `${base}/entrants`)).body.data;
  assert.deepStrictEqual(entrants.filter((e) => e.raced).map((e) => e.pilotId).sort(), [...seated].sort());
});

test("a name nobody has is entered as a new pilot, and one somebody has is them", async () => {
  const { pilots, change } = await newEvent("NAM", 1);
  const before = raceStore.listPilots().length;
  const res = await change({ enter: [{ name: "nam1" }, { name: " Newcomer " }] });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  const [known, made] = res.body.data.entrants.map((e) => e.pilotId);
  assert.strictEqual(known, pilots[0]);
  assert.strictEqual(raceStore.getPilot(made).name, "Newcomer");
  assert.strictEqual((await change({ enter: [{ name: "Another" }, { pilotId: 99999 }] })).status, 400);
  assert.strictEqual(raceStore.listPilots().length, before + 1, "nobody is made for a change that is refused");
});

test("a pilot taken out goes back in their place, in the event and in their disciplines", async () => {
  const { eventId, pilots, change } = await newEvent("PLA", 4);
  const inBoth = { ...raceStore.getEntered(eventId), pilotIds: pilots, disciplines: [{ key: "out", name: "Tinywhoop", pilotIds: pilots }, { key: "d2", name: "5-inch", pilotIds: [pilots[1], pilots[3]] }] };
  raceStore.saveEntered(eventId, inBoth);
  await change({ remove: [pilots[1]] });
  await change({ enter: [{ pilotId: pilots[1], disciplines: ["out", "d2"], place: 1 }] });
  assert.deepStrictEqual(raceStore.getEntered(eventId), inBoth);
});
