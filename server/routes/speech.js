"use strict";

const express = require("express");
const { ok, fail, NUMERIC_ID } = require("./shared");

// How often an open stream is sent a comment, so a voice can tell a quiet spell from a dead link.
const KEEP_ALIVE_MS = 15000;

// The speech feed handed out (docs/design/speech-feed.md, "Handing it out"): the lines to
// say as a stream, and the voice's "done". Both open: a voice signs in no more than OBS does,
// and the most a stranger can do with "done" is quicken the pace.
module.exports = function createSpeechRouter({ speechFeed }) {
  const router = express.Router();

  // Server-Sent Events, a `line` event per line as it goes out: { id, kind, spoken, text, atMs }.
  // Nothing from before the stream opened. `?done=1` is a voice that will post "done" for each
  // line, which the feed then waits for; a stream without it is paced by the estimate.
  router.get("/api/speech/stream", (req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    // Sends the headers now, so the client knows it is connected before the first line.
    res.write(": the speech feed\n\n");
    const send = (line) => res.write(`event: line\nid: ${line.id}\ndata: ${JSON.stringify(line)}\n\n`);
    const stop = speechFeed.listen(send, { acknowledges: req.query.done === "1" });
    const keepAlive = setInterval(() => res.write(": keep-alive\n\n"), KEEP_ALIVE_MS);
    keepAlive.unref();
    req.on("close", () => {
      stop();
      clearInterval(keepAlive);
    });
  });

  // The voice has finished saying a line. `accepted` is false when that was not the line being
  // said (the feed had stopped waiting for it), which needs nothing from the voice.
  router.post("/api/speech/:id/done", (req, res) => {
    if (!NUMERIC_ID.test(req.params.id)) return fail(res, "Missing line id");
    ok(res, { accepted: speechFeed.done(Number(req.params.id)) });
  });

  return router;
};
