const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const request = require("supertest");
const { bootServer, resultRoute } = require("./testHarness");
const { formatWithRaces } = require("./formatFixture");

// The speech feed handed out on the real server (docs/design/speech-feed.md, "Handing it
// out"): the stream, "done" and the file, with lines the commentary writes as races finish.

const server = bootServer();
const raceStore = require("../services/raceStore");
const { run } = require("../db/db");

// Signed in as nobody: what a voice program is.
const NOBODY = { Authorization: "Bearer nobody" };

// Opens the stream; `opened` resolves with the response once it is connected, and `line(n)`
// with the n-th line it has sent, once it has.
function openStream(query = "") {
  const lines = [];
  let check = () => {};
  let opened;
  const ready = new Promise((resolve) => {
    opened = resolve;
  });
  const req = http.get({ port: server.address().port, path: `/api/speech/stream${query}`, headers: NOBODY }, (res) => {
    let buffer = "";
    res.setEncoding("utf8");
    res.on("data", (chunk) => {
      buffer += chunk;
      for (let end = buffer.indexOf("\n\n"); end >= 0; end = buffer.indexOf("\n\n")) {
        const data = buffer
          .slice(0, end)
          .split("\n")
          .find((field) => field.startsWith("data: "));
        buffer = buffer.slice(end + 2);
        if (data) lines.push(JSON.parse(data.slice(6)));
      }
      check();
    });
    opened(res);
  });
  const line = (n) =>
    new Promise((resolve) => {
      check = () => lines.length >= n && resolve(lines[n - 1]);
      check();
    });
  return { opened: ready, line, lines, close: () => req.destroy() };
}

test("the stream sends a line as it goes out, and a voice's done sends the next, no sign-in needed", async () => {
  const event = (await request(server).post("/api/events").send({ name: "Spoken Event", isActive: true })).body.data;
  const session = raceStore.getActiveSession(event.id);
  const pilots = ["Moxie_FPV", "Hawk", "Spark"].map((name) => raceStore.createPilot({ name }));
  formatWithRaces(raceStore, event.id, session.id, [], { rankingMode: "race_result", raceDistance: 3 });
  // A race run `n`-th and finished in the pilots' order, by typing its result in.
  const race = async (n) => {
    const heat = raceStore.createHeat({ sessionId: session.id, source: "feed", roundNumber: n, heatInRound: 1, label: `Race ${n}`, startedAt: `2026-10-29T10:0${n}:00.000Z` });
    raceStore.fillSlot(event.id, `group:${n}:0`, heat.id);
    run("UPDATE heats SET finishedAt = @at WHERE id = @id", { id: heat.id, at: `2026-10-29T10:0${n}:59.000Z` });
    await request(server)
      .put(resultRoute(heat.id))
      .send({ results: pilots.map((pilot, i) => ({ pilotId: pilot.id, laps: [30 + i, 30 + i, 30 + i] })) });
  };

  const voice = openStream("?done=1");
  const res = await voice.opened;
  assert.deepStrictEqual([res.statusCode, res.headers["content-type"]], [200, "text/event-stream"]);

  await race(1);
  const first = await voice.line(1);
  assert.strictEqual(first.kind, "result");
  assert.match(first.spoken, /Race 1.*Moxie FPV/);
  assert.match(first.text, /Race 1.*Moxie_FPV/);

  await race(2);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.strictEqual(voice.lines.length, 1, "the voice is still saying the first");
  const done = await request(server).post(`/api/speech/${first.id}/done`).set(NOBODY);
  assert.deepStrictEqual([done.status, done.body.data], [200, { accepted: true }]);
  const second = await voice.line(2);
  assert.match(second.spoken, /Race 2/);
  assert.strictEqual(fs.readFileSync(path.join(path.dirname(process.env.DB_PATH), "speech.txt"), "utf8"), second.spoken, "the file has it too");

  await new Promise((resolve) => setImmediate(resolve));
  const { speech } = server.normalizedStore.getState().derived;
  assert.strictEqual(speech.listening, 1, "on the feed for the Dashboard: one voice listening");
  assert.deepStrictEqual(
    speech.lines.filter((l) => [first.id, second.id].includes(l.id)).map((l) => l.decision),
    ["said", "said"]
  );
  assert.strictEqual(speech.file, path.join(path.dirname(process.env.DB_PATH), "speech.txt"));

  const again = await request(server).post(`/api/speech/${first.id}/done`).set(NOBODY);
  assert.deepStrictEqual(again.body.data, { accepted: false }, "not the line being said");
  assert.strictEqual((await request(server).post("/api/speech/first/done").set(NOBODY)).status, 400);
  voice.close();
});
