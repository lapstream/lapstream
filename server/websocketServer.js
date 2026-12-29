// server/websocketServer.js
const WebSocket = require("ws");

// The most a connection may send in one message. Nothing that connects sends anything; ws's own limit is
// 100 MB, held in memory for whoever asks.
const MOST_BYTES = 1024;

// The live feed's WebSocket. Each connection can be sent its own view of a message:
// `viewerOf(req)` picks out who is connecting, from the handshake (the session cookie), and
// `viewFor(message, viewer)` answers { key, message } for them. Connections whose views share a
// key are sent one serialisation of it. With neither given, every connection gets the message.
// Every message carries `sentAtMs`, the server's clock as it went: the overlays run their track
// markers on server time, since the PC drawing them keeps its own (hooks/useRaceData.js).
// Every connection is also sent `{ heartbeat: true }` each `heartbeatMs`: the feed is silent between
// races and a page can't see the pings below, so without it a page couldn't tell a quiet feed from
// a dead network (frontend/lib/feedLink.js, whose SILENT_MS must stay well above this).
module.exports = function startWS(
  server,
  { getSnapshot, viewerOf = () => null, viewFor = (message) => ({ key: "all", message }), heartbeatMs = 5000 } = {}
) {
  const wss = new WebSocket.Server({ server, maxPayload: MOST_BYTES });

  // A message as sent: serialised, with the server's clock.
  const stamped = (message) => JSON.stringify({ ...message, sentAtMs: Date.now() });

  wss.on("connection", (ws, req) => {
    ws.isAlive = true;
    ws.viewer = viewerOf(req);

    // A message that breaks the protocol, or is too long. ws closes the connection itself; with nothing
    // listening for the error it would stop the server.
    ws.on("error", () => {});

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

  const heartbeat = setInterval(() => {
    const message = stamped({ heartbeat: true });
    wss.clients.forEach((ws) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(message);
    });
  }, heartbeatMs);

  // Drops the connections whose page has gone without closing.
  const pings = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!ws.isAlive) return ws.terminate();
      ws.isAlive = false;
      ws.ping();
    });
  }, 30000);

  wss.on("close", () => {
    clearInterval(heartbeat);
    clearInterval(pings);
  });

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
    // Clears the intervals and detaches from the underlying HTTP server.
    // Used by test teardown; not called during normal app runtime.
    close() {
      wss.close();
    },
  };
};
