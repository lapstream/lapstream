const test = require("node:test");
const assert = require("node:assert");
const { once } = require("node:events");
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
  assert.strictEqual(res.headers["x-content-type-options"], "nosniff");
  assert.strictEqual(res.headers["x-powered-by"], undefined);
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

test("the pages are served from inside a dot-folder, where an AppImage runs from", async () => {
  const hidden = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "lapstream-dist-")), ".mount", "dist");
  fs.cpSync(distDir, hidden, { recursive: true });
  const app = createStaticApp({ distDir: hidden, apiPort: await closedPort() });
  const overlay = await request(app).get("/overlay/solo/leaderboard");
  assert.strictEqual(overlay.status, 200);
  const deadLink = await request(app).get("/guide/no-such-page.html");
  assert.match(deadLink.text, /<title>404 \| guide<\/title>/);
});

test("an API that isn't running is a 502 in the API's own envelope", async () => {
  const app = createStaticApp({ distDir, apiPort: await closedPort() });
  const res = await request(app).get("/api/status");
  assert.strictEqual(res.status, 502);
  assert.strictEqual(res.body.data, null);
  assert.strictEqual(res.body.error.code, "BAD_GATEWAY");
});

// The page server in front of `api` on a real port, both closed after the test `t`, and a kept-open
// connection to ask it on, as a browser has.
async function pageServer(t, api) {
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  const server = createStaticApp({ distDir, apiPort: api.address().port }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const agent = new http.Agent({ keepAlive: true });
  t.after(() => {
    agent.destroy();
    for (const each of [server, api]) {
      each.close();
      each.closeAllConnections();
    }
  });
  return (url) => http.get({ host: "127.0.0.1", port: server.address().port, path: url, agent });
}

// A server that was busy closes a connection kept from an earlier request as too long idle, though
// the next request is already waiting on it.
test("a request isn't lost with a connection the API server had finished with", async (t) => {
  const used = new WeakSet();
  const api = http.createServer((req, res) => {
    if (used.has(req.socket)) return req.socket.resetAndDestroy();
    used.add(req.socket);
    res.end("[]");
  });
  const get = await pageServer(t, api);
  for (let asked = 0; asked < 3; asked += 1) {
    const [res] = await once(get("/api/teams"), "response");
    assert.strictEqual(res.statusCode, 200);
    await res.resume().toArray();
  }
});

// A stream's connection to the API server, and its answer to the page, once it has sent something.
async function openStream(t) {
  const api = http.createServer((req, res) => res.writeHead(200, { "Content-Type": "text/event-stream" }).write("event: race\n\n"));
  const get = await pageServer(t, api);
  const connected = once(api, "connection");
  const [res] = await once(get("/api/race-control/stream"), "response");
  res.on("error", () => {});
  await once(res, "data");
  const [socket] = await connected;
  return { socket, res };
}

const WITHIN = { timeout: 5000 };

test("a page that closes its stream closes it on the API server too", WITHIN, async (t) => {
  const { socket, res } = await openStream(t);
  const closed = once(socket, "close");
  res.destroy();
  await closed;
});

test("a stream the API server drops ends for the page, so it can ask again", WITHIN, async (t) => {
  const { socket, res } = await openStream(t);
  const closed = new Promise((resolve) => res.once("close", resolve));
  socket.destroy();
  await closed;
});

test("the API is told which device asked, whatever the device says", async (t) => {
  const api = http.createServer((req, res) => res.end(JSON.stringify(req.headers["x-forwarded-for"])));
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  t.after(() => api.close());
  const app = createStaticApp({ distDir, apiPort: api.address().port });
  const res = await request(app).get("/api/teams").set("X-Forwarded-For", "192.0.2.9").buffer(true).parse((answer, done) => {
    let text = "";
    answer.on("data", (part) => (text += part)).on("end", () => done(null, text));
  });
  assert.match(res.body, /127\.0\.0\.1/);
  assert.doesNotMatch(res.body, /192\.0\.2\.9/);
});
