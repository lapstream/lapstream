"use strict";

const crypto = require("crypto");
const fs = require("fs");
const { createFrameIngest } = require("./frameIngest");
const { readRaceFrame, shiftFrameClock } = require("./raceFrame");

// A recorded event replayed: an NDJSON file of race frames, one line per poll, played a line per
// tick on a clock shifted to now. For trying the overlays and the recording without a race, and
// for reproducing what happened at one.
//
// A line is a bare race frame, or a capture record wrapping one, `{ index, timestamp, status, ok,
// body }`, as a polling logger writes it. Only a capture record says when it was taken, and so
// only it can be set in the present.
//
// Why the clock moves: a capture holds instants from the day it was recorded, but the server's
// `stale` rule and the overlays' marker curve both measure against now. Replayed as recorded,
// every pilot is greyed out as stale the moment a lap estimate exists, and every marker sits just
// short of its next line, which looks like a data bug rather than a clock one. So each frame's
// instants move by `now - capturedAt`, worked out again per frame, which keeps every elapsed time
// exact however fast the replay runs. Heats recorded from a replay carry today's times.

// One line as `{ frame, capturedAtMs }`, or null for a line with nothing usable: a recorded HTTP
// error (`ok: false`, or a body that isn't JSON), or a truncated line, the normal ending of a
// capture stopped with Ctrl+C. Throws for a line that parses but isn't a race frame. `frame` is
// null for a source on no race; `capturedAtMs` is null for a bare frame.
function readCaptureLine(line) {
  const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObject(parsed)) return null;
  if (!Object.prototype.hasOwnProperty.call(parsed, "body")) return { frame: readRaceFrame(parsed), capturedAtMs: null };
  if (parsed.ok === false || !isObject(parsed.body)) return null;
  const capturedAtMs = Date.parse(parsed.timestamp);
  return { frame: readRaceFrame(parsed.body), capturedAtMs: Number.isFinite(capturedAtMs) ? capturedAtMs : null };
}

function createRaceFrameReplay({ replayPath, replayPollMs, normalizedStore, raceStore, ws, state }) {
  let timer = null;
  const ingest = createFrameIngest({ normalizedStore, raceStore, ws, state });
  const fail = (message) => ingest.setStatus({ state: "error", lastUpdateMs: Date.now(), lastError: message });

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    ingest.stop();
  }

  function start() {
    ingest.setStatus({ state: "connecting", lastUpdateMs: null, lastError: null });

    let lines;
    try {
      if (!replayPath) throw new Error("Give the replay file's path");
      lines = fs.readFileSync(replayPath, "utf8").split(/\r?\n/).filter((line) => line.trim());
      if (!lines.length) throw new Error("The replay file is empty");
    } catch (err) {
      fail(err?.message || "Unknown error");
      return { stop };
    }

    let index = 0;
    let usable = 0;
    let lastContentKey = null;
    let lastFrameAt = null;
    const pollMs = Math.max(200, Number(replayPollMs) || 1000);

    const tick = () => {
      if (index >= lines.length) {
        clearInterval(timer);
        timer = null;
        // A file with nothing usable in it is a failure, not the end of a replay.
        if (!usable) fail("No race frames in the replay file (a line is a race frame, or a capture record with one in `body`)");
        else ingest.setStatus({ state: "stale", lastUpdateMs: ingest.getStatus().lastUpdateMs, lastError: null });
        return;
      }
      // Moved on before the line is read, so a line that fails is skipped rather than retried
      // forever, stalling the replay.
      const line = lines[index];
      index += 1;

      try {
        const record = readCaptureLine(line);
        if (!record) return;
        usable += 1;
        const now = Date.now();
        // The frame as captured, before the clock moves. A frame the capture repeats is an
        // unchanged poll, handled as the live poller handles one.
        const contentKey = crypto.createHash("md5").update(JSON.stringify(record.frame)).digest("hex");
        if (contentKey === lastContentKey) {
          const ageMs = now - lastFrameAt;
          ingest.heartbeat({ lastUpdate: lastFrameAt, ageMs, isActive: ageMs < pollMs * 5 });
          return;
        }
        lastContentKey = contentKey;
        lastFrameAt = now;
        const frame = Number.isFinite(record.capturedAtMs) ? shiftFrameClock(record.frame, now - record.capturedAtMs) : record.frame;
        ingest.frame(frame, { contentKey, lastUpdateMs: now, isActive: true, adapterMeta: { path: replayPath } });
        ingest.publish({ lastUpdate: now, ageMs: 0, isActive: true });
      } catch (err) {
        fail(`Line ${index}: ${err?.message || "Unknown error"}`);
      }
    };

    timer = setInterval(tick, pollMs);
    tick();
    return { stop };
  }

  return { start, stop, getStatus: ingest.getStatus, refresh: ingest.refresh };
}

module.exports = { createRaceFrameReplay, readCaptureLine };
