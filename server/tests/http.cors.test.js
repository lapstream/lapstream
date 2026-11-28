const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();

// The pages call the API on their own origin, which passes /api through, so the API grants
// no other origin: a page on another site can't read its answers, or get a JSON write past
// the browser's preflight.
test("the API allows no other origin", async () => {
  const read = await request(server).get("/api/events").set("Origin", "http://elsewhere.example");
  assert.strictEqual(read.status, 200);
  assert.strictEqual(read.headers["access-control-allow-origin"], undefined);

  const preflight = await request(server)
    .options("/api/pilots")
    .set("Origin", "http://elsewhere.example")
    .set("Access-Control-Request-Method", "POST")
    .set("Access-Control-Request-Headers", "content-type");
  assert.strictEqual(preflight.headers["access-control-allow-origin"], undefined);
  assert.strictEqual(preflight.headers["access-control-allow-headers"], undefined);
});
