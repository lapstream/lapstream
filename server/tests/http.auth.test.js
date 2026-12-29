const test = require("node:test");
const assert = require("node:assert");
const { once } = require("node:events");
const WebSocket = require("ws");
const request = require("supertest");
const { bootServer } = require("./testHarness");

// Nobody signed in: these tests sign in through the API, as the pages and buttons do.
const server = bootServer({ as: null });
const auth = require("../services/auth");
const { run } = require("../db/db");
const { RULES, requiredLevel } = require("../routes/access");

const PASSWORDS = { admin: "admin-pass", headJudge: "head-pass", judge: "judge-pass" };
let admin = null;

// A fresh agent signed in with `password`; it keeps the session cookie for later requests.
async function signedIn(password, name = "Someone") {
  const agent = request.agent(server);
  const res = await agent.post("/api/auth/sign-in").send({ name, password });
  assert.strictEqual(res.status, 200, res.body.error?.message);
  return agent;
}

// Whether a response got past the access gate, whatever the route then made of it.
const pastGate = (res) => res.status !== 401 && res.status !== 403;

test("a new install asks for the admin password, and the overlays stay open", async () => {
  const session = await request(server).get("/api/auth/session");
  assert.deepStrictEqual(session.body.data, { signedIn: null, setupRequired: true });

  const pilots = await request(server).get("/api/pilots");
  assert.strictEqual(pilots.status, 401);
  assert.strictEqual(pilots.body.error.code, "SETUP_REQUIRED");

  assert.strictEqual((await request(server).get("/api/teams")).status, 200);
  assert.strictEqual((await request(server).get("/healthz")).status, 200);
  const signIn = await request(server).post("/api/auth/sign-in").send({ name: "Early", password: "anything" });
  assert.strictEqual(signIn.body.error.code, "SETUP_REQUIRED");
});

test("the set-up code sets the first admin password and signs the admin in", async () => {
  const code = await auth.issueSetupCode();
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  admin = request.agent(server);

  const wrong = await admin.post("/api/auth/setup").send({ code: "AAAA-AAAA", name: "Robin", password: PASSWORDS.admin });
  assert.strictEqual(wrong.status, 401);
  assert.strictEqual(wrong.body.error.code, "WRONG_CODE");
  const short = await admin.post("/api/auth/setup").send({ code, name: "Robin", password: "short" });
  assert.strictEqual(short.status, 400);

  // Typed as it might be: lower case, no dash.
  const typed = code.toLowerCase().replace("-", "");
  const done = await admin.post("/api/auth/setup").send({ code: typed, name: "Robin", password: PASSWORDS.admin });
  assert.strictEqual(done.status, 200);
  assert.deepStrictEqual(done.body.data, { name: "Robin", level: "admin" });
  assert.match(done.headers["set-cookie"][0], /^rd_session=.+HttpOnly/);

  assert.strictEqual((await admin.get("/api/pilots")).status, 200);
  const session = await admin.get("/api/auth/session");
  assert.deepStrictEqual(session.body.data, { signedIn: { name: "Robin", level: "admin" }, setupRequired: false });

  const again = await request(server).post("/api/auth/setup").send({ code, name: "Late", password: "another-pass" });
  assert.strictEqual(again.status, 409);
});

test("the admin sets the other passwords, and no two levels share one", async () => {
  const judge = await admin.put("/api/auth/passwords/judge").send({ password: PASSWORDS.judge });
  assert.deepStrictEqual(judge.body.data, { judge: true, headJudge: false, admin: true });

  const clash = await admin.put("/api/auth/passwords/headJudge").send({ password: PASSWORDS.judge });
  assert.strictEqual(clash.status, 400);
  assert.match(clash.body.error.message, /already the judge password/);
  assert.strictEqual((await admin.put("/api/auth/passwords/marshal").send({ password: "marshal-pass" })).status, 404);

  const head = await admin.put("/api/auth/passwords/headJudge").send({ password: PASSWORDS.headJudge });
  assert.deepStrictEqual(head.body.data, { judge: true, headJudge: true, admin: true });
});

test("the password decides the level; the name is required", async () => {
  const asJudge = await request(server).post("/api/auth/sign-in").send({ name: "Jo", password: PASSWORDS.judge });
  assert.deepStrictEqual(asJudge.body.data, { name: "Jo", level: "judge" });
  const asHead = await request(server).post("/api/auth/sign-in").send({ name: "Sam", password: PASSWORDS.headJudge });
  assert.strictEqual(asHead.body.data.level, "headJudge");

  const wrong = await request(server).post("/api/auth/sign-in").send({ name: "Jo", password: "not-a-password" });
  assert.strictEqual(wrong.status, 401);
  assert.strictEqual(wrong.body.error.code, "WRONG_PASSWORD");
  const nameless = await request(server).post("/api/auth/sign-in").send({ name: "  ", password: PASSWORDS.judge });
  assert.strictEqual(nameless.status, 400);
});

test("each level reaches its own routes and the ones below, and no further", async () => {
  const judge = await signedIn(PASSWORDS.judge, "Jo");
  const head = await signedIn(PASSWORDS.headJudge, "Sam");

  assert.ok(pastGate(await judge.post("/api/judging/flags").send({ pilotId: 1, reason: "Cut", timestamp: Date.now() })));
  assert.ok(pastGate(await judge.post("/api/judging/flags/999/withdraw")));
  const judgePatch = await judge.patch("/api/judging/flags/999").send({ status: "rejected" });
  assert.strictEqual(judgePatch.status, 403);
  assert.strictEqual(judgePatch.body.error.code, "FORBIDDEN");
  assert.strictEqual((await judge.get("/api/pilots")).status, 403);
  assert.strictEqual((await judge.put("/api/auth/passwords/judge").send({ password: "judge-pass-2" })).status, 403);

  assert.ok(pastGate(await head.patch("/api/judging/flags/999").send({ status: "rejected" })));
  assert.ok(pastGate(await head.post("/api/judging/flags/999/withdraw")));
  assert.ok(pastGate(await head.get("/api/recordings")));
  assert.strictEqual((await head.get("/api/pilots")).status, 403);

  const nobody = await request(server).get("/api/pilots");
  assert.strictEqual(nobody.status, 401);
  assert.strictEqual(nobody.body.error.code, "SIGN_IN_REQUIRED");
});

test("a device signs in for a token, and sends it as a bearer header", async () => {
  const res = await request(server).post("/api/auth/sign-in").send({ name: "Button R1", password: PASSWORDS.judge, device: true });
  assert.strictEqual(res.body.data.level, "judge");
  assert.ok(res.body.data.token);
  assert.strictEqual(res.headers["set-cookie"], undefined, "a device gets no cookie");

  const session = await request(server).get("/api/auth/session").set("Authorization", `Bearer ${res.body.data.token}`);
  assert.deepStrictEqual(session.body.data.signedIn, { name: "Button R1", level: "judge" });
});

test("changing a level's password signs that level out, but not the admin making the change", async () => {
  const judge = await signedIn(PASSWORDS.judge, "Jo");
  const otherAdmin = await signedIn(PASSWORDS.admin, "Alex");

  await admin.put("/api/auth/passwords/judge").send({ password: "judge-pass-2" });
  assert.strictEqual((await judge.get("/api/auth/session")).body.data.signedIn, null);
  PASSWORDS.judge = "judge-pass-2";

  await admin.put("/api/auth/passwords/admin").send({ password: "admin-pass-2" });
  assert.strictEqual((await otherAdmin.get("/api/auth/session")).body.data.signedIn, null);
  assert.strictEqual((await admin.get("/api/auth/session")).body.data.signedIn.name, "Robin");
  PASSWORDS.admin = "admin-pass-2";
});

test("a session ends after 6 hours idle, and on signing out", async () => {
  const idle = await signedIn(PASSWORDS.judge, "Idle");
  run("UPDATE auth_sessions SET lastSeenMs = @then WHERE name = 'Idle'", { then: Date.now() - auth.IDLE_MS - 1000 });
  assert.strictEqual((await idle.get("/api/auth/session")).body.data.signedIn, null);

  const leaving = await signedIn(PASSWORDS.judge, "Leaving");
  const out = await leaving.post("/api/auth/sign-out");
  assert.match(out.headers["set-cookie"][0], /^rd_session=;/);
  assert.strictEqual((await leaving.get("/api/auth/session")).body.data.signedIn, null);
});

test("resetting the admin password signs every admin out and asks for set-up again", async () => {
  const judge = await signedIn(PASSWORDS.judge, "Jo");
  const code = await auth.resetAdmin();

  const refused = await admin.get("/api/pilots");
  assert.strictEqual(refused.body.error.code, "SETUP_REQUIRED");
  assert.ok(pastGate(await judge.post("/api/judging/flags/999/withdraw")), "other levels stay signed in");

  admin = request.agent(server);
  const done = await admin.post("/api/auth/setup").send({ code, name: "Robin", password: "admin-pass-3" });
  assert.strictEqual(done.status, 200);
  assert.strictEqual((await admin.get("/api/pilots")).status, 200);
});

// The routes Express has, as { path, methods }, from the app's router and those mounted on it.
function registeredRoutes() {
  const app = server.listeners("request").find((listener) => listener.router);
  const walk = (stack, out) => {
    for (const layer of stack) {
      if (layer.route && typeof layer.route.path === "string") {
        out.push({ path: layer.route.path, methods: Object.keys(layer.route.methods).map((m) => m.toUpperCase()) });
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack, out);
      }
    }
    return out;
  };
  return walk(app.router.stack, []);
}

test("every rule in the access table names a route that exists", () => {
  const routes = registeredRoutes().map((route) => ({ ...route, sample: route.path.replace(/:\w+/g, "1") }));
  for (const rule of RULES) {
    const found = routes.some(
      (route) => (route.methods.includes(rule.method) || route.methods.includes("_ALL")) && rule.regex.test(route.sample)
    );
    assert.ok(found, `${rule.method} ${rule.pattern} matches no route`);
  }
});

test("a route no rule lists needs an admin, and no spelling dodges a rule", () => {
  assert.strictEqual(requiredLevel("GET", "/api/something-new"), "admin");
  assert.strictEqual(requiredLevel("POST", "/api/teams"), "admin");
  assert.strictEqual(requiredLevel("GET", "/API/Teams/"), "open");
  assert.strictEqual(requiredLevel("HEAD", "/api/teams"), "open");
  assert.strictEqual(requiredLevel("GET", "/media/race-recordings/3/race-12.mp4"), "headJudge");
  assert.strictEqual(requiredLevel("PATCH", "/api/judging/flags/7"), "headJudge");
  assert.strictEqual(requiredLevel("POST", "/api/judging/flags/7/withdraw"), "judge");
});

test("a malformed session cookie is nobody signed in, over HTTP and on the live feed", async (t) => {
  const cookie = "rd_session=%E0%A4%A";
  const session = await request(server).get("/api/auth/session").set("Cookie", cookie);
  assert.strictEqual(session.status, 200);
  assert.strictEqual(session.body.data.signedIn, null);

  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`, { headers: { cookie } });
  t.after(() => socket.terminate());
  const [first] = await once(socket, "message");
  assert.strictEqual("raceControl" in JSON.parse(first).normalized, false);
});

test("wrong passwords count against the device the pages' server names, and no other", async () => {
  const tryFrom = (device, password) => request(server).post("/api/auth/sign-in").set("X-Forwarded-For", device).send({ name: "Jo", password });
  let last;
  for (let i = 0; i < 8; i += 1) last = await tryFrom("192.0.2.1", "a-guess");
  assert.strictEqual(last.status, 429);
  assert.strictEqual(last.body.error.code, "TOO_MANY_TRIES");
  assert.strictEqual((await tryFrom("192.0.2.2", PASSWORDS.judge)).status, 200);
});
