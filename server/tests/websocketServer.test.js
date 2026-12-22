const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const WebSocket = require("ws");
const startWS = require("../websocketServer");

test("a connection hears a heartbeat while there is nothing to send, so a page can tell quiet from cut off", async () => {
  const server = http.createServer();
  const feed = startWS(server, { heartbeatMs: 20 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
  const message = await new Promise((resolve) => socket.once("message", (raw) => resolve(JSON.parse(raw))));
  assert.strictEqual(message.heartbeat, true);
  assert.ok(Number.isFinite(message.sentAtMs), "with the server's clock, as every message has");
  socket.terminate();
  feed.close();
  await new Promise((resolve) => server.close(resolve));
});
