const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const request = require("supertest");
const { createStaticApp } = require("../staticServer");

const distDir = fs.mkdtempSync(path.join(os.tmpdir(), "lapstream-dist-"));
fs.writeFileSync(path.join(distDir, "index.html"), "<!doctype html><title>page</title>");
fs.mkdirSync(path.join(distDir, "guide"));
fs.writeFileSync(path.join(distDir, "guide", "index.html"), "<!doctype html><title>guide</title>");
fs.writeFileSync(path.join(distDir, "guide", "404.html"), "<!doctype html><title>404 | guide</title>");

// Stands in for the API: answers with what it was sent, so the test sees what passed through.
function startEchoApi() {
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      res.writeHead(201, { "Content-Type": "application/json", "X-From-Api": "yes" });
      res.end(JSON.stringify({ method: req.method, url: req.url, body, contentType: req.headers["content-type"] }));
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

// A port with nothing listening on it.
async function closedPort() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

test("passes /api through: method, path and query, body, status and headers unchanged", async (t) => {
  const api = await startEchoApi();
  t.after(() => api.close());
  const app = createStaticApp({ distDir, apiPort: api.address().port });

  const res = await request(app).post("/api/pilots?eventId=3").send({ name: "Pilot One" });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.headers["x-from-api"], "yes");
  assert.deepStrictEqual(res.body, {
    method: "POST",
    url: "/api/pilots?eventId=3",
    body: JSON.stringify({ name: "Pilot One" }),
    contentType: "application/json",
  });
});

test("any other path gets the page, as an OBS overlay URL needs", async () => {
  const app = createStaticApp({ distDir, apiPort: await closedPort() });
  const res = await request(app).get("/overlay/solo/leaderboard");
  assert.strictEqual(res.status, 200);
  assert.match(res.text, /<title>page<\/title>/);
});

test("the user guide is served from its folder, and a page it lacks gets its own 404", async () => {
  const app = createStaticApp({ distDir, apiPort: await closedPort() });
  const home = await request(app).get("/guide/");
  assert.strictEqual(home.status, 200);
  assert.match(home.text, /<title>guide<\/title>/);
  const missing = await request(app).get("/guide/no-such-page.html");
  assert.strictEqual(missing.status, 404);
  assert.match(missing.text, /<title>404 \| guide<\/title>/);
});

test("an API that isn't running is a 502 in the API's own envelope", async () => {
  const app = createStaticApp({ distDir, apiPort: await closedPort() });
  const res = await request(app).get("/api/status");
  assert.strictEqual(res.status, 502);
  assert.strictEqual(res.body.data, null);
  assert.strictEqual(res.body.error.code, "BAD_GATEWAY");
});
