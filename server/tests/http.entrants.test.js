const test = require("node:test");
const assert = require("node:assert");
const { bootServer, callerFor, makePilots } = require("./testHarness");

const server = bootServer();
const raceStore = require("../services/raceStore");

// Who is entered in an event (docs/ideas/entrants.md): theirs to change without a new version of the format, and held where
// a line-up has raced.

const call = callerFor(server);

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

  let res = await change({ classes: { add: [{ name: " Pro " }, { name: "Sport" }] }, enter: [{ pilotId: second }, { pilotId: first, class: "Pro" }, { pilotId: third, class: "Sport" }] });
  assert.strictEqual(res.status, 200, JSON.stringify(res.body));
  assert.deepStrictEqual(res.body.data.entrants, [
    { pilotId: second, disciplines: ["out"], class: null, raced: false, toPlace: false },
    { pilotId: first, disciplines: ["out"], class: "Pro", raced: false, toPlace: false },
    { pilotId: third, disciplines: ["out"], class: "Sport", raced: false, toPlace: false },
  ]);
  assert.deepStrictEqual(res.body.data.classes, ["Pro", "Sport"]);

  res = await change({ remove: [third], change: [{ pilotId: second, class: "Pro" }], enter: [{ pilotId: first }] });
  assert.deepStrictEqual(res.body.data.entrants.map((e) => [e.pilotId, e.class]), [[second, "Pro"], [first, "Pro"]], "one entered already is left as they are");
  assert.deepStrictEqual(res.body.data.classes, ["Pro", "Sport"], "a class nobody is in stays");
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
  await refused({ change: [{ pilotId: first, class: "Pro" }] }, /no class "Pro"/);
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
  await change({ classes: { add: [{ name: "Pro" }, { name: "Sport" }] }, enter: [{ pilotId: first, disciplines: ["out", "d2"], class: "Pro" }, { pilotId: second, disciplines: ["d2"] }, { pilotId: third, disciplines: ["out"] }] });
  const res = await change({ change: [{ pilotId: third, disciplines: ["d2"] }] });
  assert.deepStrictEqual(res.body.data.entrants.map((e) => e.disciplines), [["out", "d2"], ["d2"], ["d2"]]);

  // Practice on one discipline, then its draw moved to the other.
  await call("post", `${base}/format/template`, { preset: "practice", answers: { discipline: "out" } });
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

test("a second discipline names both, and removing one goes back to an event of one", async () => {
  const { pilots, change } = await newEvent("SEC", 3);
  await change(entering(pilots));
  const added = await change({ disciplines: { rename: [{ key: "out", name: "Tinywhoop" }], add: [{ name: " 5-inch " }] } });
  assert.strictEqual(added.status, 200, JSON.stringify(added.body));
  assert.deepStrictEqual(added.body.data.disciplines, [{ key: "out", name: "Tinywhoop" }, { key: "d2", name: "5-inch" }]);
  assert.deepStrictEqual(added.body.data.entrants.map((e) => e.disciplines), [["out"], ["out"], ["out"]], "everyone stays in what they were in");

  const refused = async (disciplines, message) => {
    const res = await change({ disciplines });
    assert.deepStrictEqual([res.status, res.body.error.code], [400, "BAD_ENTRANTS"]);
    assert.match(res.body.error.message, message);
  };
  await refused({ add: [{ name: "tinywhoop" }] }, /already a discipline called tinywhoop/);
  await refused({ rename: [{ key: "d2", name: " " }] }, /needs a name/);
  await refused({ rename: [{ key: "d9", name: "Wings" }] }, /no discipline "d9"/);
  await refused({ remove: ["out", "d2"] }, /at least one/);
  await refused([], /add, rename or remove/);

  const removed = await change({ disciplines: { remove: ["d2"] } });
  assert.deepStrictEqual(removed.body.data.disciplines, [{ key: "out", name: null }]);
});

test("removing a discipline takes out those who fly in no other, and Undo puts it all back", async () => {
  const { eventId, pilots, change } = await newEvent("REM", 4);
  const was = {
    ...raceStore.getEntered(eventId),
    pilotIds: pilots,
    disciplines: [{ key: "out", name: "Tinywhoop", pilotIds: [pilots[0], pilots[1]] }, { key: "d2", name: "5-inch", pilotIds: [pilots[3], pilots[1], pilots[2]] }],
    classes: ["Pro", "Sport"],
    classOf: { [pilots[2]]: "Pro" },
  };
  raceStore.saveEntered(eventId, was);
  const res = await change({ disciplines: { remove: ["d2"] } });
  assert.deepStrictEqual(res.body.data.entrants.map((e) => e.pilotId), [pilots[0], pilots[1]]);
  const back = await change({
    disciplines: { rename: [{ key: "out", name: "Tinywhoop" }], add: [{ key: "d2", name: "5-inch", place: 1, pilotIds: [pilots[1]] }] },
    enter: [
      { pilotId: pilots[2], disciplines: ["d2"], class: "Pro", place: 2 },
      { pilotId: pilots[3], disciplines: ["d2"], class: null, place: 3 },
    ],
  });
  assert.strictEqual(back.status, 200, JSON.stringify(back.body));
  const now = raceStore.getEntered(eventId);
  assert.deepStrictEqual({ ...now, disciplines: now.disciplines.map((d) => ({ ...d, pilotIds: [...d.pilotIds].sort() })) }, { ...was, disciplines: was.disciplines.map((d) => ({ ...d, pilotIds: [...d.pilotIds].sort() })) });
});

test("a discipline the format has races for stays until its wires are cut", async () => {
  const { pilots, base, change, format } = await newEvent("USE", 3);
  await change(entering(pilots));
  await change({ disciplines: { rename: [{ key: "out", name: "Tinywhoop" }], add: [{ name: "5-inch" }] } });
  await change({ change: [{ pilotId: pilots[0], disciplines: ["out", "d2"] }] });
  await call("post", `${base}/format/template`, { preset: "practice", answers: { discipline: "out" } });
  assert.ok((await format()).evaluation.checks.some((c) => /Entrants: 5-inch isn't wired onward/.test(c.text)), "said by its name");
  const kept = await change({ disciplines: { remove: ["out"] } });
  assert.deepStrictEqual([kept.status, kept.body.error.code], [422, "IN_USE"]);
  assert.match(kept.body.error.message, /races for Tinywhoop/);

  const wires = (graph) => Object.values(graph.nodes).flatMap((n) => Object.entries(n.ins || {}).flatMap(([input, refs]) => refs.filter((ref) => ref.node === "entrants").map((from) => ({ from, to: { node: n.id, in: input } }))));
  const built = await format();
  for (const wire of wires(built.graph)) assert.strictEqual((await call("post", `${base}/format/edits`, { op: "disconnect", ...wire })).status, 200);
  assert.strictEqual((await change({ disciplines: { remove: ["out"] } })).status, 200);

  const back = await call("post", `${base}/format/versions/${built.version}/restore`);
  assert.strictEqual(back.status, 200, JSON.stringify(back.body));
  assert.deepStrictEqual(wires((await format()).graph), []);
  assert.match((await format()).note, /without the wires from a discipline the event no longer has/);
});

test("an event is split into classes, one is added and removed, and it goes back to Open", async () => {
  const { eventId, pilots, change } = await newEvent("SPL", 3);
  await change(entering(pilots));
  const refused = async (classes, message) => {
    const res = await change({ classes });
    assert.deepStrictEqual([res.status, res.body.error.code], [400, "BAD_ENTRANTS"]);
    assert.match(res.body.error.message, message);
  };
  await refused({ add: [{ name: "Pro" }] }, /two classes or more/);
  await refused({ add: [{ name: "Pro" }, { name: "pro" }] }, /already a class called pro/);
  await refused({ remove: ["Pro"] }, /no class "Pro"/);

  await change({ classes: { add: [{ name: "Pro" }, { name: "Sport" }, { name: "Elite" }] }, change: [{ pilotId: pilots[0], class: "Elite" }, { pilotId: pilots[1], class: "Pro" }] });
  const split = raceStore.getEntered(eventId);
  assert.deepStrictEqual(split.classes, ["Pro", "Sport", "Elite"]);
  let res = await change({ classes: { remove: ["Pro"] } });
  assert.deepStrictEqual(res.body.data.entrants.map((e) => e.class), ["Elite", null, null]);
  await refused({ remove: ["Sport"] }, /go back to Open/);
  await change({ classes: { add: [{ name: "Pro", place: 0, pilotIds: [pilots[1]] }] } });
  assert.deepStrictEqual(raceStore.getEntered(eventId), split, "Undo puts it back");

  res = await change({ classes: { remove: ["Pro", "Sport", "Elite"] } });
  assert.deepStrictEqual([res.body.data.classes, res.body.data.entrants.map((e) => e.class)], [[], [null, null, null]]);
});

test("the format's checks say who has no class, and its Class filters follow a new name in every version", async () => {
  const { pilots, base, change, format } = await newEvent("CLS", 6);
  await change(entering(pilots));
  await call("post", `${base}/format/template`, { preset: "one-final" });
  await call("post", `${base}/format/edits`, { op: "addNode", type: "classFilter", x: 0, y: 0 });
  await call("post", `${base}/format/edits`, { op: "updateNode", node: "class-filter", set: { classes: ["Pro"] } });
  const said = async (code) => (await format()).evaluation.checks.filter((c) => c.code === code).map((c) => c.text);
  assert.match((await said("no-class"))[0], /Open to everyone/);
  assert.deepStrictEqual(await said("unclassed"), []);

  const filterOf = (graph) => Object.values(graph.nodes).find((n) => n.type === "classFilter");
  const [picked] = filterOf((await format()).graph).classes;
  await change({ classes: { add: [{ name: picked }, { name: "Other" }] }, change: pilots.slice(0, 4).map((pilotId) => ({ pilotId, class: picked })) });
  assert.deepStrictEqual(await said("unclassed"), ["CLS5 and CLS6 have no class yet. Give each of them one on the Events page."]);
  await change({ change: pilots.map((pilotId) => ({ pilotId, class: null })) });
  assert.match((await said("unclassed"))[0], /^CLS1, CLS2, CLS3 and 3 others have/);

  const { version, graph } = await format();
  await call("post", `${base}/format/edits`, { op: "updateNode", node: filterOf(graph).id, set: { title: "By class" } });
  await change({ change: [{ pilotId: pilots[0], class: picked }] });
  const renamed = await change({ classes: { rename: [{ name: picked, to: "Elite" }] } });
  assert.strictEqual(renamed.body.data.entrants[0].class, "Elite");
  assert.deepStrictEqual(filterOf((await format()).graph).classes, ["Elite"]);
  assert.strictEqual((await format()).version, version + 1, "no new version for a new name");
  await call("post", `${base}/format/versions/${version}/restore`);
  assert.deepStrictEqual(filterOf((await format()).graph).classes, ["Elite"], "in the older version too");
});
