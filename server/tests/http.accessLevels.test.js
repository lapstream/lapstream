"use strict";

const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const { bootServer } = require("./testHarness");

const server = bootServer({ as: null });
const auth = require("../services/auth");

// What each level may call, written out again here on purpose: a line added to
// routes/access.js by mistake fails this until someone agrees to it in both places.
const OPEN = [
  "GET /healthz",
  "GET /api/status",
  "GET /api/events/active",
  "GET /api/teams",
  "GET /api/overlay-order",
  "GET /api/speech/stream",
  "POST /api/speech/:id/done",
  "GET /media/headshot",
  "GET /media/teamLogo",
  "GET /media/eventLogo",
  "GET /media/sponsorLogo",
  "GET /media/eventScene",
  "GET /media/overlayCss",
  "GET /api/auth/session",
  "POST /api/auth/sign-in",
  "POST /api/auth/sign-out",
  "POST /api/auth/setup",
];
const JUDGE = [...OPEN, "POST /api/judging/flags", "POST /api/judging/flags/:id/withdraw", "POST /api/judging/button-press"];
const HEAD_JUDGE = [
  ...JUDGE,
  "PATCH /api/judging/flags/:id",
  "POST /api/judging/flags/:id/penalty",
  "GET /api/penalties",
  "POST /api/penalties/:id/withdraw",
  "GET /api/heats/:id/results",
  "GET /api/events/:id/penalty-types",
  "GET /api/recordings",
  "GET /api/recordings/:id",
  "GET /media/race-recordings/:eventId/:fileName",
  "GET /api/judging/relay",
  "POST /api/judging/relay",
];

// Every route the running app has, as "METHOD /path", read from Express itself so that a new
// one is tested without being listed. The app is the server's own request listener.
function everyRoute() {
  const app = server.listeners("request").find((listener) => listener.router);
  const routes = [];
  const walk = (stack) =>
    stack.forEach((layer) => {
      if (layer.route) {
        // `.all()` answers every method.
        const methods = layer.route.methods._all ? ["get", "post", "put", "patch", "delete"] : Object.keys(layer.route.methods);
        methods.forEach((method) => [layer.route.path].flat().forEach((path) => routes.push(`${method.toUpperCase()} ${path}`)));
      } else if (layer.handle.stack) walk(layer.handle.stack);
    });
  walk(app.router.stack);
  return [...new Set(routes)];
}

// The answer's status and error code. Hangs up as soon as it has them, as a stream never ends.
function call(method, path, token) {
  return new Promise((resolve, reject) => {
    const headers = token ? { authorization: `Bearer ${token}` } : {};
    const req = http.request({ host: "127.0.0.1", port: server.address().port, method, path, headers, agent: false }, (res) => {
      if (res.statusCode !== 401 && res.statusCode !== 403) {
        resolve({ status: res.statusCode });
        req.destroy();
        return;
      }
      let text = "";
      res.on("data", (part) => (text += part));
      // An answer to HEAD has no body to say why.
      res.on("end", () => resolve({ status: res.statusCode, code: text ? JSON.parse(text).error.code : null }));
    });
    req.on("error", reject);
    req.end();
  });
}

// Whether the access gate turned a call away. A route's own 401 or 403 has another code, but
// for withdrawing someone else's flag, which id 999999 isn't.
const refused = ({ code }) => ["SIGN_IN_REQUIRED", "SETUP_REQUIRED", "FORBIDDEN"].includes(code);

const pathFor = (route) => route.split(" ")[1].replace(/:\w+/g, "999999");
const token = (level) => auth.createSession(level, `Test ${level}`).token;

for (const [who, allowed] of Object.entries({ nobody: OPEN, judge: JUDGE, headJudge: HEAD_JUDGE })) {
  test(`${who} reaches its own routes and no others`, async () => {
    await auth.setPassword("admin", "admin-pass");
    const signIn = who === "nobody" ? null : token(who);
    const routes = everyRoute();
    assert.deepStrictEqual(allowed.filter((route) => !routes.includes(route)), [], "every route listed here exists");

    const reached = [];
    for (const route of routes) {
      // Signing out would end the session the rest are called with.
      if (route === "POST /api/auth/sign-out") reached.push(route);
      else if (!refused(await call(route.split(" ")[0], pathFor(route), signIn))) reached.push(route);
    }
    assert.deepStrictEqual(reached.sort(), [...allowed].sort());
  });
}

test("no other spelling of an admin route's path gets past the gate", async () => {
  await auth.setPassword("admin", "admin-pass");
  const judge = token("judge");
  const spellings = (path) => [`${path}/`, path.toUpperCase(), path.replace("/api/", "/api//"), path.replace("/api/", "/api/teams/../"), path.replace("/api/", "/%61pi/"), `/api/teams/..%2f${path.slice(5)}`, `${path}?x=/api/teams`, `${path}%00`];
  for (const route of everyRoute().filter((each) => !HEAD_JUDGE.includes(each))) {
    const [method, path] = [route.split(" ")[0], pathFor(route)];
    for (const spelling of spellings(path)) {
      const answer = await call(method, spelling, judge);
      assert.ok(refused(answer), `${method} ${spelling} answered ${answer.status}`);
    }
    if (method === "GET") assert.strictEqual((await call("HEAD", path, judge)).status, 403, `HEAD ${path}`);
  }
});
