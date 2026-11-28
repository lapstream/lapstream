// server/websocketServer.js
const WebSocket = require("ws");

// The live feed's WebSocket. Each connection can be sent its own view of a message:
// `viewerOf(req)` picks out who is connecting, from the handshake (the session cookie), and
// `viewFor(message, viewer)` answers { key, message } for them. Connections whose views share a
// key are sent one serialisation of it. With neither given, every connection gets the message.
// Every message carries `sentAtMs`, the server's clock as it went: the overlays run their track
// markers on server time, since the PC drawing them keeps its own (hooks/useRaceData.js).
module.exports = function startWS(
  server,
  { getSnapshot, viewerOf = () => null, viewFor = (message) => ({ key: "all", message }) } = {}
) {
  const wss = new WebSocket.Server({ server });

  // A message as sent: serialised, with the server's clock.
  const stamped = (message) => JSON.stringify({ ...message, sentAtMs: Date.now() });

  // HEARTBEAT / KEEPALIVE
  wss.on("connection", (ws, req) => {
    ws.isAlive = true;
    ws.viewer = viewerOf(req);

    ws.on("pong", () => {
      ws.isAlive = true;
    });

    // SEND LATEST SNAPSHOT
    if (typeof getSnapshot === "function") {
      const snapshot = getSnapshot();
      if (snapshot) {
        ws.send(stamped(viewFor(snapshot, ws.viewer).message));
      }
    }
  });

  // HEARTBEAT INTERVAL
  const interval = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!ws.isAlive) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);

  wss.on("close", () => clearInterval(interval));

  return {
    broadcast(data) {
      const sent = new Map();

      wss.clients.forEach((client) => {
        if (client.readyState !== WebSocket.OPEN) return;
        const { key, message } = viewFor(data, client.viewer);
        if (!sent.has(key)) sent.set(key, stamped(message));
        client.send(sent.get(key));
      });
    },
    // Clears the heartbeat interval and detaches from the underlying HTTP server.
    // Used by test teardown; not called during normal app runtime.
    close() {
      wss.close();
    },
  };
};
