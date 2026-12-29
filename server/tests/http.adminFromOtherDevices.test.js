const test = require("node:test");
const { setTimeout: sleep } = require("node:timers/promises");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

// Nobody signed in: these tests sign in through the API, as the pages do.
const server = bootServer({ as: null });
const auth = require("../services/auth");
const { get } = require("../db/db");
const { isServerComputer } = require("../services/serverComputer");

const ADMIN = "admin-pass";
const JUDGE = "judge-pass";
const ELSEWHERE = "192.0.2.5";
const SETTING = "/api/auth/admin-from-other-devices";

// A request as the pages' server passes it on from another device, with a session's cookie if given.
const elsewhere = (method, path, cookie = "") => request(server)[method](path).set("X-Forwarded-For", ELSEWHERE).set("Cookie", cookie);
const here = (method, path, cookie) => request(server)[method](path).set("Cookie", cookie);

// The server makes a set-up code of its own as it starts, which would replace one a test made meanwhile.
test.before(async () => {
  while (!get("SELECT 1 FROM auth_setup")) await sleep(5);
});

// Resets the admin password and sets another on the server's computer. Answers the session's cookie.
async function setUp() {
  const code = await auth.resetAdmin();
  const res = await here("post", "/api/auth/setup", "").send({ code, name: "Robin", password: ADMIN });
  assert.strictEqual(res.status, 200, res.body.error?.message);
  return res.headers["set-cookie"][0].split(";")[0];
}

const signInElsewhere = (password) => elsewhere("post", "/api/auth/sign-in").send({ name: "Jo", password });

test("the admin's password and session are no use from another device, and a judge's are", async () => {
  const admin = await setUp();
  await here("put", "/api/auth/passwords/judge", admin).send({ password: JUDGE });

  const refused = await signInElsewhere(ADMIN);
  assert.deepStrictEqual([refused.status, refused.body.error.code, refused.headers["set-cookie"]], [403, "DEVICE_NOT_ALLOWED", undefined]);
  assert.strictEqual((await elsewhere("get", "/api/pilots", admin)).status, 401);
  assert.strictEqual((await here("get", "/api/pilots", admin)).status, 200);
  assert.strictEqual((await signInElsewhere(JUDGE)).status, 200);
});

test("allowing other devices lets an admin in from them, and stopping it ends that at once", async () => {
  const admin = await setUp();
  assert.deepStrictEqual((await here("get", SETTING, admin)).body.data, { allowed: false, changeable: true });
  assert.strictEqual((await here("put", SETTING, admin).send({ allowed: "yes" })).status, 400);
  await here("put", SETTING, admin).send({ allowed: true });

  const signedIn = await signInElsewhere(ADMIN);
  assert.strictEqual(signedIn.status, 200);
  const other = signedIn.headers["set-cookie"][0].split(";")[0];
  assert.deepStrictEqual((await elsewhere("get", SETTING, other)).body.data, { allowed: true, changeable: false });
  assert.strictEqual((await elsewhere("put", SETTING, other).send({ allowed: false })).status, 403, "changed only on the server's computer");

  await here("put", SETTING, admin).send({ allowed: false });
  assert.strictEqual((await elsewhere("get", "/api/pilots", other)).status, 401);
});

test("the first admin password can't be set from another device, and the refusal leaves the code to use", async () => {
  const code = await auth.resetAdmin();
  const refused = await elsewhere("post", "/api/auth/setup").send({ code, name: "Jo", password: ADMIN });
  assert.deepStrictEqual([refused.status, refused.body.error.code], [403, "DEVICE_NOT_ALLOWED"]);
  assert.strictEqual((await here("post", "/api/auth/setup", "").send({ code, name: "Robin", password: ADMIN })).status, 200);
});

test("the server's computer is known by any of its own addresses", () => {
  const interfaces = () => ({ ethernet: [{ address: "192.0.2.10" }, { address: "fe80::1" }] });
  const isIt = (address) => isServerComputer(address, interfaces);
  for (const own of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "192.0.2.10", "::ffff:192.0.2.10", "fe80::1%12"]) assert.ok(isIt(own), own);
  for (const other of ["192.0.2.11", "::ffff:192.0.2.1", "fe80::2", "", undefined]) assert.ok(!isIt(other), String(other));
});
