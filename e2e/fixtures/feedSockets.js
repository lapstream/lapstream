const { buildFeedFrame } = require("./buildFeedFrame");

// The page's live feed answered here: each socket is sent the latest frame as it opens, as the
// server does, `send(frame)` gives every open one the next, and `drop()` closes them all. The dev
// server's own socket, on the page's address, is left open: Vite reloads a page that loses it.
async function feedSockets(page, first) {
  let frame = first;
  let sockets = [];
  await page.routeWebSocket(/^ws:\/\//, (ws) => {
    sockets.push(ws);
    ws.send(JSON.stringify(frame));
  });
  return {
    send(next) {
      frame = next;
      sockets.forEach((ws) => ws.send(JSON.stringify(next)));
    },
    async drop() {
      const ofPage = (ws) => new URL(ws.url()).host === new URL(page.url()).host;
      const feed = sockets.filter((ws) => !ofPage(ws));
      sockets = sockets.filter(ofPage);
      await Promise.all(feed.map((ws) => ws.close()));
    },
  };
}

// A frame with race control as the source, at `status` (raceBarStatus.js).
function controlFrame(status) {
  const frame = buildFeedFrame();
  frame.normalized.source = { id: "race-control", type: "race-control" };
  frame.normalized.raceControl = status;
  return frame;
}

module.exports = { feedSockets, controlFrame };
