"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { createFrameIngest } = require("./frameIngest");
const { readRaceFrame } = require("./raceFrame");

const FAST_MS = 1000;
const SLOW_MS = 10000;

// A race frame in a JSON file on disk, rewritten by whatever times the race. With no fixed poll
// interval it polls fast while a race runs and slowly between races.
function fileSource(framePath, pollMs) {
  const fixed = Number.isFinite(Number(pollMs)) && Number(pollMs) > 0;
  return {
    read: () => {
      if (!framePath) throw new Error("Give the race frame file's path");
      return fs.readFileSync(framePath, "utf8");
    },
    pollMs: fixed ? Number(pollMs) : FAST_MS,
    adaptive: !fixed,
    meta: () => ({ path: path.resolve(framePath || "") }),
  };
}

// A race frame served over HTTP. A request still unanswered after five polls' worth of time is
// abandoned and reported, rather than left hanging with the feed silently frozen.
function urlSource(frameUrl, pollMs) {
  const interval = Math.max(200, Number(pollMs) || 1000);
  return {
    read: async () => {
      if (!frameUrl) throw new Error("Give the race frame's URL");
      const response = await fetch(frameUrl, { cache: "no-store", signal: AbortSignal.timeout(interval * 5) });
      if (!response.ok) throw new Error(`Request failed: ${response.status} ${response.statusText}`.trim());
      return response.text();
    },
    pollMs: interval,
    adaptive: false,
    meta: () => ({ url: frameUrl }),
  };
}

// Polls `source`, whose `read()` returns a race frame's JSON text, sync or async. Each poll
// reports a changed frame (with a key for its content), or for an unchanged one only the feed's
// age. A poll still waiting on its read is not overlapped by the next, so a slow source cannot
// stack up requests or deliver frames out of order.
function pollRaceFrames(source, { onFrame, onUnchanged, onError }) {
  let lastHash = null;
  let lastUpdate = null;
  let interval = source.pollMs;
  let timer = null;
  let busy = false;

  function setPollInterval(next) {
    if (!source.adaptive || next === interval) return;
    clearInterval(timer);
    interval = next;
    timer = setInterval(poll, interval);
  }

  async function poll() {
    if (busy) return;
    busy = true;
    try {
      const raw = await source.read();
      const frame = readRaceFrame(JSON.parse(raw));
      const raceOngoing = Boolean(frame?.entrants.some((e) => e.scoredLaps > 0) && frame.race.state !== "finished");
      setPollInterval(raceOngoing ? FAST_MS : SLOW_MS);

      const hash = crypto.createHash("md5").update(raw).digest("hex");
      const now = Date.now();
      if (hash !== lastHash) {
        lastHash = hash;
        lastUpdate = now;
        onFrame({ frame, contentKey: hash, status: { lastUpdate, ageMs: 0, isActive: true } });
        return;
      }
      const ageMs = lastUpdate ? now - lastUpdate : Infinity;
      onUnchanged({ lastUpdate, ageMs, isActive: ageMs < interval * 5 });
    } catch (err) {
      onError({ message: err.message, time: new Date().toISOString() });
    } finally {
      busy = false;
    }
  }

  timer = setInterval(poll, interval);
  poll();

  return {
    stop() {
      clearInterval(timer);
    },
  };
}

// Race frames polled from a file or URL source; every frame goes through the shared ingest.
function createRaceFrameAdapter({ source, normalizedStore, raceStore, ws, state }) {
  let poller = null;
  const ingest = createFrameIngest({ normalizedStore, raceStore, ws, state });

  function stop() {
    poller?.stop();
    poller = null;
    ingest.stop();
  }

  function start() {
    ingest.setStatus({ state: "connecting", lastUpdateMs: null, lastError: null });
    poller = pollRaceFrames(source, {
      onFrame: ({ frame, contentKey, status }) => {
        ingest.frame(frame, { contentKey, lastUpdateMs: status.lastUpdate, isActive: status.isActive, adapterMeta: source.meta() });
        ingest.publish(status);
      },
      onUnchanged: (status) => ingest.heartbeat(status),
      onError: (err) => {
        ingest.setStatus({ state: "error", lastUpdateMs: Date.now(), lastError: err?.message || "Unknown error" });
      },
    });
    return { stop };
  }

  return { start, stop, getStatus: ingest.getStatus, refresh: ingest.refresh };
}

module.exports = { createRaceFrameAdapter, pollRaceFrames, fileSource, urlSource };
