const test = require("node:test");
const assert = require("node:assert");
const { PASS, standInTimer, capturing, until } = require("./fpvgateStandIn");

// The FPVGate capture tool against a stand-in timer on this machine, serving 1.9.1's timing API:
// what it records from the WebSocket and the HTTP answers, and that it makes a silent connection
// again.

// The capture on a stand-in timer made with `timerOptions`, with `options` for captureFpvgate;
// `lines` is every line recorded.
async function started(t, timerOptions, options = {}) {
  const timer = await standInTimer(timerOptions);
  const lines = [];
  const capture = capturing(t, timer, { ...options, onLine: (line) => lines.push(line) });
  return { timer, capture, lines };
}

const messages = (lines, type) => lines.filter((line) => line.kind === "message" && line.data?.type === type);

test("every message is recorded as it arrived, pongs keep their round trip, and names stay out", async (t) => {
  const { capture, lines } = await started(t, {}, { pingEveryMs: 50 });
  const info = await capture.request("info", "GET", "/api/v1/info");
  await until(() => messages(lines, "pass").length && messages(lines, "pong").length);

  assert.deepStrictEqual(messages(lines, "pass")[0].data, PASS);
  assert.ok(messages(lines, "pong")[0].roundTripMs >= 0, "each pong kept with its round trip");
  assert.strictEqual(messages(lines, "hello")[0].data.gateName, "(left out)", "the timer's name isn't recorded");
  assert.strictEqual(messages(lines, "hello")[0].data.schemaVersion, 1, "the rest of the hello is");
  assert.deepStrictEqual(info.data.slots[0], { slot: 0, frequencyMhz: 5658, enabled: true, enter: 72, exit: 68, name: "(left out)" }, "the timer slot's pilot isn't recorded");
});

test("a connection that goes silent is made again, subscribed at the rate last asked for", async (t) => {
  const { timer, capture, lines } = await started(t, { silent: true }, { quietMs: 150, retryMs: 20 });
  await until(() => timer.seen.connections === 1 && timer.seen.received.length === 1);
  capture.resubscribe(5);
  await until(() => timer.seen.connections > 1 && timer.seen.received.length > 2);

  assert.ok(lines.some((line) => line.kind === "failed" && /Nothing from the timer/.test(line.message)));
  assert.strictEqual(timer.seen.received.at(-1).rssiHz, 5);
});
