"use strict";

// Recording an FPVGate timer for study (docs/timing-hardware-testing.md), through the interface
// firmware 1.9.0 serves RotorHazard's plugin, `/api/rh/*` (docs/ideas/timing-system.md,
// "FPVGate"). Capture only: nothing here races.
//
// The timer streams passes and signal only to a client it counts as linked, one that has read its
// clock in the last 15 seconds, so the clock is read every 5, as the plugin does. Each reading is
// kept with its round trip, for the clock's offset from ours and its drift.
//
// A recording is NDJSON, as the LapRF's (services/laprf/capture.js), one line per event:
//   event      a message from the stream: `name` (rhPass, rhRssi) and its `data`, parsed, or
//              `text` when it isn't JSON
//   clock      the timer's clock (`us`, from its boot) and `roundTripMs`, the line's `ms` being
//              when it was answered
//   sent / answer   a request this tool made, and the timer's answer
//   note       a line typed while recording
//   connected / closed / failed   the stream

const STREAM = "/api/rh/events";
const CLOCK = "/api/rh/clock";
const CLOCK_EVERY_MS = 5000;
// The timer sends signal 20 times a second while linked, so a stream this long without a byte
// has gone, even when no error says so: it is opened again.
const STREAM_QUIET_MS = 5000;
const RETRY_MS = 2000;
const ANSWER_WITHIN_MS = 3000;

// Server-sent events from text as it arrives: `push(text)` gives each event the text completes,
// as `{ name, data }`, its data lines joined.
function createEventReader() {
  let pending = "";
  return {
    push(text) {
      const blocks = (pending + text).split(/\r?\n\r?\n/);
      pending = blocks.pop();
      return blocks.flatMap((block) => {
        let name = "message";
        const data = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) name = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        return data.length ? [{ name, data: data.join("\n") }] : [];
      });
    },
  };
}

const parsed = (text) => {
  try {
    return { data: JSON.parse(text) };
  } catch {
    return { text };
  }
};

// The timer's slots name a pilot each; the names stay out of recordings, which may become test
// data (AGENTS.md, rule 4).
const withoutNames = (body) => (Array.isArray(body?.nodes) ? { ...body, nodes: body.nodes.map(({ name, ...node }) => node) } : body);

// Talks to the timer at `address` ("192.168.7.1", with ":port" for another than 80): holds its
// event stream open, opening it again after a drop or a silence, reads its clock every
// `clockEveryMs`, and makes the requests `request` is given. Every line goes to `recording` and
// then to `onLine`, until `close`.
function captureFpvgate({ address, recording, onLine = () => {}, clockEveryMs = CLOCK_EVERY_MS, retryMs = RETRY_MS, streamQuietMs = STREAM_QUIET_MS }) {
  const base = `http://${address}`;
  const write = (entry) => {
    const line = recording.write(entry);
    onLine(line);
    return line;
  };
  let closing = false;
  let current = null;

  async function readClock() {
    const startedAt = performance.now();
    try {
      const response = await fetch(base + CLOCK, { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
      const { us } = await response.json();
      if (!closing) write({ kind: "clock", us, roundTripMs: performance.now() - startedAt });
    } catch (error) {
      if (!closing) write({ kind: "failed", to: "clock", message: error.message });
    }
  }

  // One connection to the stream, until it ends, fails, or goes quiet.
  async function streamOnce() {
    const aborter = new AbortController();
    let heardAt = Date.now();
    const watchdog = setInterval(() => Date.now() - heardAt > streamQuietMs && aborter.abort(new Error("Nothing on the stream")), streamQuietMs / 5);
    current = aborter;
    try {
      const response = await fetch(base + STREAM, { headers: { Accept: "text/event-stream" }, signal: aborter.signal });
      if (!response.ok) throw new Error(`The stream answered ${response.status}`);
      write({ kind: "connected", to: "stream", url: base + STREAM });
      const reader = createEventReader();
      const decoder = new TextDecoder();
      for await (const chunk of response.body) {
        heardAt = Date.now();
        reader.push(decoder.decode(chunk, { stream: true })).forEach(({ name, data }) => write({ kind: "event", name, ...parsed(data) }));
      }
      if (!closing) write({ kind: "closed", to: "stream" });
    } catch (error) {
      if (!closing) write({ kind: "failed", to: "stream", message: aborter.signal.reason?.message ?? error.message });
    } finally {
      clearInterval(watchdog);
    }
  }

  (async () => {
    while (!closing) {
      await streamOnce();
      if (!closing) await new Promise((resolve) => setTimeout(resolve, retryMs));
    }
  })();
  readClock();
  const clockTimer = setInterval(readClock, clockEveryMs);

  return {
    // Sends `method` to `path` on the timer, with `body` as JSON if given, as the request named
    // `name`, and resolves with the answer's line once it is recorded.
    async request(name, method, path, body) {
      write({ kind: "sent", request: name, method, path, ...(body === undefined ? {} : { body }) });
      try {
        const response = await fetch(base + path, {
          method,
          headers: body === undefined ? {} : { "Content-Type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
        });
        const answer = parsed(await response.text());
        return write({ kind: "answer", request: name, status: response.status, ...(answer.data === undefined ? answer : { data: withoutNames(answer.data) }) });
      } catch (error) {
        return write({ kind: "failed", to: name, message: error.message });
      }
    },
    close() {
      closing = true;
      clearInterval(clockTimer);
      current?.abort();
    },
  };
}

module.exports = { captureFpvgate };
