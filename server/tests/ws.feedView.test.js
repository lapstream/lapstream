const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const WebSocket = require("ws");
const { bootServer } = require("./testHarness");
const { runningRace } = require("./liveRaceFixture");

const server = bootServer();
const raceStore = require("../services/raceStore");
const auth = require("../services/auth");

const judgeA = auth.createSession("judge", "Judge A").token;
const judgeB = auth.createSession("judge", "Judge B").token;
const head = auth.createSession("headJudge", "Head").token;
const sockets = [];
test.after(() => sockets.forEach((socket) => socket.terminate()));

// Raises a flag on `pilotId` as the sign-in `token` belongs to.
async function flagAs(token, pilotId) {
  const res = await request(server)
    .post("/api/judging/flags")
    .set("Authorization", `Bearer ${token}`)
    .send({ pilotId, reason: "Cut", timestamp: Date.now() });
  assert.strictEqual(res.status, 200, res.body.error?.message);
  return res.body.data.id;
}

// A feed connection with the session cookie for `token` (none: an overlay). `next(test)` waits
// for the first message from now on whose `normalized.derived` passes `test`.
async function connect(token) {
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`, {
    headers: token ? { Cookie: `rd_session=${token}` } : {},
  });
  sockets.push(socket);
  const waiting = [];
  socket.on("message", (raw) => {
    const derived = JSON.parse(raw).normalized?.derived;
    if (!derived) return;
    const at = waiting.findIndex((w) => w.test(derived));
    if (at < 0) return;
    const { resolve, timer } = waiting.splice(at, 1)[0];
    clearTimeout(timer);
    resolve(derived);
  });
  const next = (test) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("no matching feed message")), 3000);
      waiting.push({ test, resolve, timer });
    });
  const first = next(() => true);
  await new Promise((resolve) => socket.once("open", resolve));
  return { first, next };
}

const ids = (derived) => (derived.judgingQueueAll || []).map((flag) => [flag.id, flag.mine]);

test("each connection is sent the flags its sign-in may see", async () => {
  const pilot = (await request(server).post("/api/pilots").send({ name: "Flagged Pilot" })).body.data.id;
  const another = (await request(server).post("/api/pilots").send({ name: "Another Pilot" })).body.data.id;
  runningRace(server, raceStore, { pilots: [{ id: pilot }, { id: another }] });
  const a1 = await flagAs(judgeA, pilot);
  const b1 = await flagAs(judgeB, pilot);

  const overlay = await connect(null);
  const asA = await connect(judgeA);
  const asHead = await connect(head);

  const open = await overlay.first;
  assert.strictEqual("judgingQueueAll" in open, false, "an overlay gets no flags");
  assert.deepStrictEqual(open.underReview, [String(pilot)], "but does get who is under review");
  assert.deepStrictEqual(ids(await asA.first), [[a1, true]], "a judge gets only their own");
  const all = ids(await asHead.first).filter(([id]) => id === a1 || id === b1);
  assert.deepStrictEqual(all, [[a1, false], [b1, false]], "the head judge gets everyone's");

  // A new flag reaches each connection as its sign-in may see it. On another pilot: a second
  // flag on the same one this soon would be the same press.
  const ownAgain = asA.next((d) => d.judgingQueueAll?.length === 2);
  const headSees = asHead.next((d) => d.judgingQueueAll?.some((flag) => flag.createdBy === "Judge A" && flag.id !== a1));
  const stillNone = overlay.next(() => true);
  await flagAs(judgeA, another);
  assert.ok((await ownAgain).judgingQueueAll.every((flag) => flag.mine));
  await headSees;
  assert.strictEqual("judgingQueueAll" in (await stillNone), false);
});

test("a sign-in that ends stops seeing the flags at the next message", async () => {
  const pilot = (await request(server).post("/api/pilots").send({ name: "Second Pilot" })).body.data.id;
  runningRace(server, raceStore, { pilots: [{ id: pilot }] });
  const asB = await connect(judgeB);
  await asB.first;

  await request(server).post("/api/auth/sign-out").set("Authorization", `Bearer ${judgeB}`);
  const afterSignOut = asB.next(() => true);
  await flagAs(judgeA, pilot);
  assert.strictEqual("judgingQueueAll" in (await afterSignOut), false);
});

// The overlays run their track markers on the server's clock, measured from this.
test("every feed message carries the server's clock as it was sent", async () => {
  if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
  sockets.push(socket);
  const before = Date.now();
  const message = await new Promise((resolve) => socket.once("message", (raw) => resolve(JSON.parse(raw))));
  assert.ok(message.sentAtMs >= before && message.sentAtMs <= Date.now(), `sent at ${message.sentAtMs}`);
});
