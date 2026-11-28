const test = require("node:test");
const assert = require("node:assert");
const { makeNotConfiguredAdapter, mergeStatus } = require("../services/adapters/adapterUtils");

test("makeNotConfiguredAdapter yields error status and noop start/stop", async () => {
  const adapter = makeNotConfiguredAdapter("stub", "Not configured");
  const status = adapter.getStatus();
  assert.strictEqual(status.state, "error");
  assert.strictEqual(status.lastError, "Not configured");

  const runner = await adapter.start();
  await runner.stop();
});

test("mergeStatus preserves lastUpdateMs when not provided", () => {
  const merged = mergeStatus({ state: "connected", lastUpdateMs: 123, lastError: null }, { state: "stale" });
  assert.strictEqual(merged.state, "stale");
  assert.strictEqual(merged.lastUpdateMs, 123);
  assert.strictEqual(merged.lastError, null);
});
