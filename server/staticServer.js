"use strict";

const express = require("express");
const http = require("http");
const path = require("path");
const { pipeline } = require("stream");
const setBrowserHeaders = require("./browserHeaders");

// Serves the built frontend SPA (production only — dev mode runs Vite's own dev server
// instead). Kept as its own small process/port (not merged into the API server) so the
// OBS-facing overlay URLs (:3000/overlay/...) and the Electron launcher's links never
// have to change.

// Hands a request to the API server, unchanged but for who sent it, and streams its answer back, so the pages call
// the API on their own origin and the browser sends its cookies with every call
// (docs/design/logins.md). Vite's `server.proxy` does the same in development.
function passThrough(apiPort) {
  return (req, res) => {
    // Who is asking, in place of anything they said themselves: wrong passwords count against a device
    // (services/signInLimit.js).
    const headers = { ...req.headers, "x-forwarded-for": req.socket.remoteAddress };
    const upstream = http.request(
      // `agent: false`, a new connection each time: one kept from an earlier request can be closed
      // by a server that was busy, along with the request waiting on it, which then fails.
      { host: "127.0.0.1", port: apiPort, agent: false, method: req.method, path: req.originalUrl, headers },
      (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        // Not pipe(): when either end of a stream closes, the other has to as well.
        pipeline(answer, res, () => {});
      }
    );
    upstream.on("error", (error) => {
      console.error(`${req.method} ${req.originalUrl.split("?")[0]} failed on its way to the race server: ${error.code || error.message}`);
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.status(502).json({ data: null, error: { message: "The race server isn't answering", code: "BAD_GATEWAY" } });
    });
    req.pipe(upstream);
  };
}

// Sends one of the built files. Named within `root`, as sendFile answers 404 for a full path with a
// dot-folder in it, and an AppImage runs from one (/tmp/.mount_...).
const sendBuilt = (res, distDir, file) => res.sendFile(file, { root: distDir });

// The UI server: the API under /api, the built files (the user guide among them, built into
// guide/), and the page for any other path.
function createStaticApp({ distDir, apiPort }) {
  const app = express();
  setBrowserHeaders(app);
  app.use("/api", passThrough(apiPort));
  app.use(express.static(distDir));

  // A guide page that doesn't exist gets the guide's own "not found" page rather than the app,
  // so a dead link in the guide says so.
  app.use("/guide", (req, res) => {
    sendBuilt(res.status(404), distDir, "guide/404.html");
  });

  // SPA fallback for client-side routes (e.g. a direct/refreshed load of /overlay/solo/leaderboard).
  // Path-less app.use(), not app.get("*", ...) — Express 5's path-to-regexp rejects bare "*"
  // wildcards (see server/routes/media.js for the same constraint elsewhere).
  app.use((req, res) => {
    sendBuilt(res, distDir, "index.html");
  });
  return app;
}

module.exports = { createStaticApp };

if (require.main === module) {
  const distDir = process.env.FRONTEND_DIST || path.join(__dirname, "../frontend/dist");
  // WS_PORT is the API server's HTTP port too (server/index.js).
  const apiPort = Number(process.env.WS_PORT) || 3001;
  const PORT = process.env.FRONTEND_PORT || 3000;
  createStaticApp({ distDir, apiPort }).listen(PORT, () => {
    console.log(`Frontend static server running on port ${PORT}`);
  });
}
