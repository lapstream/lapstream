const test = require("node:test");
const assert = require("node:assert");
const request = require("supertest");
const { bootServer } = require("./testHarness");

const server = bootServer();

test("GET /healthz returns ok with uptime, no auth required", async () => {
  const res = await request(server).get("/healthz");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.ok, true);
  assert.strictEqual(typeof res.body.uptimeMs, "number");
});

test("GET /api/status returns adapter/connection/config shape", async () => {
  const res = await request(server).get("/api/status");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.error, null);
  assert.ok(res.body.data.adapter);
  // wsPort just echoes the configured WS_PORT value (not the OS-assigned port when 0 is
  // used), so this only checks it's present, not its type.
  assert.notStrictEqual(res.body.data.connection.wsPort, undefined);
  assert.strictEqual(res.body.data.connection.sourceEnabled, false);
  assert.ok(res.body.data.config);
  assert.strictEqual(typeof res.body.data.uptimeMs, "number");
});

test("GET /api/feed returns the normalized snapshot envelope", async () => {
  const res = await request(server).get("/api/feed");
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.error, null);
  assert.ok(res.body.data);
  assert.strictEqual(res.body.data.schemaVersion, "1.0.0");
  assert.ok(Array.isArray(res.body.data.pilots));
  assert.ok(Array.isArray(res.body.data.laps));
});

test("GET /api/nope (unmatched route) returns 404 promptly", async () => {
  // Before Phase 2's catch-all 404 handler, the legacy hand-rolled server had no
  // fallback: an unmatched request never called res.end() and just hung until the
  // client gave up. This confirms the fix.
  const res = await request(server).get("/api/nope").timeout({ deadline: 2000 });
  assert.strictEqual(res.status, 404);
  assert.strictEqual(res.body.data, null);
  assert.strictEqual(res.body.error.code, "NOT_FOUND");
});
