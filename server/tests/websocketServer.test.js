const test = require("node:test");
const assert = require("node:assert");
const { once } = require("node:events");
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

// The feed on a port of its own, closed after the test `t`, and a connection to it.
async function connected(t) {
  const server = http.createServer();
  const feed = startWS(server);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    feed.close();
    server.closeAllConnections();
    server.close();
  });
  const connect = async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
    socket.on("error", () => {});
    await once(socket, "open");
    return socket;
  };
  return { connect, socket: await connect() };
}

// An error nobody listens for stops the server, and here fails the test.
test("a message that breaks the protocol, or is far too long, closes that connection and no other", { timeout: 5000 }, async (t) => {
  const { connect, socket } = await connected(t);
  const other = await connect();
  const broken = once(socket, "close");
  socket._socket.write(Buffer.from([0xff, 0x00]));
  await broken;

  const long = await connect();
  const tooLong = once(long, "close");
  long.send("x".repeat(1_000_000));
  await tooLong;

  assert.strictEqual(other.readyState, WebSocket.OPEN);
  (await connect()).terminate();
  other.terminate();
});
