// The full run before a commit: the same tests as playwright.config.js, against a fresh
// production build instead of the dev server.
//
// A page loads in about a sixth of the time built (10 requests, not Vite's 215 modules), which
// halves the suite. The cost: React's development-only warnings (a missing list key, say) never
// reach the console, so run areas against the dev server while working (`npm run test:e2e`).
const path = require("node:path");
const base = require("./playwright.config");

const PORT = 3100;

module.exports = {
  ...base,
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: [
    {
      // Built on every run, and never reused, so a run cannot test a stale build. Into its own
      // folder: frontend/dist is what the packaged app ships. A page served off port 3000 looks
      // for the server on its own port, so the build is told where the API server is.
      // Not a dot folder: Express's static serving refuses any path with a dot segment.
      command: `npm --prefix frontend run build -- --outDir ../e2e-build --emptyOutDir && node server/staticServer.js`,
      env: { VITE_SERVER_PORT: "3001", FRONTEND_DIST: path.join(__dirname, "e2e-build"), FRONTEND_PORT: String(PORT) },
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      // The API server the dev server would have brought: the live feed, media, the admin
      // reads the tests don't answer. A running `npm run dev` already has it, so reuse it.
      command: "npm --prefix server start",
      url: "http://localhost:3001/api/status",
      reuseExistingServer: true,
      timeout: 120_000,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
};
