const { buildFeedFrame } = require("./buildFeedFrame");

// The page's live feed answered here: each socket sent `frame` as it opens, and `send(frame)` for
// every open one later.
async function feedSockets(page, frame) {
  const sockets = [];
  await page.routeWebSocket(/^ws:\/\//, (ws) => {
    sockets.push(ws);
    ws.send(JSON.stringify(frame));
  });
  return { send: (next) => sockets.forEach((ws) => ws.send(JSON.stringify(next))) };
}

// A frame with race control as the source, at `status` (raceBarStatus.js).
function controlFrame(status) {
  const frame = buildFeedFrame();
  frame.normalized.source = { id: "race-control", type: "race-control" };
  frame.normalized.raceControl = status;
  return frame;
}

module.exports = { feedSockets, controlFrame };
