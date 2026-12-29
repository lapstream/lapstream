import { defineConfig, loadEnv, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// The app's one version is the root package.json's; this package carries none. So is the link to
// its source, which the About dialog shows (AGPL section 13): a modified version sets its own.
const rootPackage = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8"));
const { version } = rootPackage;
const sourceUrl = typeof rootPackage.repository === "string" ? rootPackage.repository : rootPackage.repository?.url || null;
// What the server and the pages both work out, so that they can't differ (server/shared/).
const SHARED = path.resolve(__dirname, "../server/shared");
// The licence files the About dialog shows, imported from the repo root.
const LEGAL_FILES = ["../LICENSE", "../NOTICE.md"].map((file) => path.resolve(__dirname, file));

export default defineConfig(({ mode }) => {
  // The API server's port, the same override serverOrigin() reads for media.
  const apiPort = loadEnv(mode, __dirname, "VITE_").VITE_SERVER_PORT || "3001";
  // Vite's proxy leaves a page's stream open when the server behind it dies part-way, so the Race
  // control page would wait on it for good: closed, the page connects again.
  const closeWithServer = (proxy) => proxy.on("proxyRes", (answer, _req, res) => answer.on("close", () => answer.complete || res.destroy()));
  return {
    plugins: [react()],
    define: { __APP_VERSION__: JSON.stringify(version), __APP_SOURCE_URL__: JSON.stringify(sourceUrl) },
    resolve: {
      // Mirrors jsconfig.json's paths.
      alias: { "@shared": SHARED, "@": path.resolve(__dirname, ".") },
    },
    server: {
      host: true,
      port: 3000,
      strictPort: true,
      // Pages call the API on their own origin, as server/staticServer.js serves it in the
      // packaged app, so the browser sends its cookies with every call (docs/design/logins.md).
      // The user guide's own dev server (guide/, `npm run dev` starts it) answers /guide, as the
      // packaged app serves the built guide there.
      proxy: { "/api": { target: `http://127.0.0.1:${apiPort}`, xfwd: true, configure: closeWithServer }, "/guide": { target: "http://localhost:3200", ws: true } },
      // Just the shared modules and the licence files beyond frontend/: the dev server listens on the network, and the
      // rest of the repo (the database among it) must stay out of its reach.
      fs: { allow: [searchForWorkspaceRoot(__dirname), SHARED, ...LEGAL_FILES] },
    },
  };
});
