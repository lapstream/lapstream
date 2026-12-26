"use strict";

const { manualClock } = require("../clock");
const { createLaprfReader } = require("../laprf/driver");
const { createFpvgateReader, EVENTS: FPVGATE_EVENTS } = require("../fpvgate/driver");
const { ALL_EVENTS: CAPTURED_EVENTS } = require("../fpvgate/capture");
const { DRIVER_KINDS, linesOf } = require("./raceLog");

// Playback (docs/design/race-log.md): a driver that plays a recording back as if the
// timer were sending it, each line at its own time, on a clock of its own that starts at the
// recording's start. Run one out with `clock.runUntil(Infinity)`, or watch it with
// `pace(clock, { speed })`; race control runs on the same clock.

// Plays `events` ({ atMs, play }) in turn on `clock`, each scheduled once the one before has
// played, so a long recording never has more than one line waiting; then calls `onEnd`. Returns
// a function that stops it.
function schedulePlay(clock, events, onEnd) {
  let cancel = null;
  const playFrom = (idx) => {
    if (idx === events.length) return onEnd();
    cancel = clock.schedule(() => {
      events[idx].play();
      playFrom(idx + 1);
    }, events[idx].atMs - clock.now());
  };
  playFrom(0);
  return () => cancel?.();
}

// The time on our clock of each line of a capture (server/services/laprf/capture.js): its
// wall-clock start plus the line's own monotonic `ms`, which is finer than its `at`.
function captureTimes(lines) {
  const startMs = Date.parse(lines[0].at) - lines[0].ms;
  return lines.map((line) => startMs + line.ms);
}

// What a capture's line tells the LapRF reader, or null for a line that doesn't come from the
// timer or its connection (notes, what the tool sent, its own decoded records). The tool
// stopping closes its connection, so it reads as the connection closing.
function laprfReaderCall(line) {
  const timerSide = line.to === "timer" || line.from === "timer" || line.between !== undefined;
  if (line.kind === "bytes" && line.from === "timer") return (reader) => reader.bytes(Buffer.from(line.hex, "hex"));
  if (line.kind === "connected" && line.to === "timer") return (reader) => reader.connected();
  if ((line.kind === "closed" && timerSide) || line.kind === "stopped") return (reader) => reader.disconnected();
  if (line.kind === "failed" && timerSide) return (reader) => reader.failed(line.message);
  return null;
}

// What an FPVGate capture's line (server/services/fpvgate/capture.js), at `atMs`, tells the
// FPVGate reader, or null. The tool subscribes to every event the timer has, so the events the
// driver doesn't ask for are left out, as are the tool's second connection, its HTTP requests and
// its notes. A message that wasn't JSON (`text`) is never played: the driver reports that
// itself, before the reader. A pong's ping went `roundTripMs` before it came.
function fpvgateReaderCall(line, atMs) {
  if (line.connection !== undefined) return null;
  if (line.kind === "message" && line.data !== undefined) {
    const type = line.data?.type;
    if (CAPTURED_EVENTS.includes(type) && !FPVGATE_EVENTS.includes(type)) return null;
    const sentAtMs = line.roundTripMs === undefined ? undefined : atMs - line.roundTripMs;
    return (reader) => reader.message(line.data, { sentAtMs });
  }
  if (line.kind === "connected") return (reader) => reader.connected();
  if (line.kind === "closed" || line.kind === "stopped") return (reader) => reader.disconnected();
  if (line.kind === "failed" && line.to === "timer") return (reader) => reader.failed(line.message);
  return null;
}

// A capture's lines played on a clock of their own from the capture's start, or on `clock` if
// given, into the reader `readerOn(clock)` makes, each line as `callOf(line, atMs)` says. Returns
// `{ clock, stop }`; `onEnd` is called once the last line has played.
function playInto(lines, { clock: given, readerOn, callOf, onEnd }) {
  const times = captureTimes(lines);
  const clock = given ?? manualClock(times[0]);
  const reader = readerOn(clock);
  const events = lines
    .map((line, idx) => ({ atMs: times[idx], call: callOf(line, times[idx]) }))
    .filter((event) => event.call)
    .map(({ atMs, call }) => ({ atMs, play: () => call(reader) }));
  const stop = schedulePlay(clock, events, onEnd);
  return { clock, stop };
}

// A LapRF capture's lines played through the LapRF reader, which hands each driver line to
// `onLine`.
function playCapture(lines, { onLine, onEnd = () => {}, quietMs, clock } = {}) {
  return playInto(lines, { clock, onEnd, callOf: laprfReaderCall, readerOn: (on) => createLaprfReader({ clock: on, onLine, quietMs }) });
}

// An FPVGate capture's lines played through the FPVGate reader, as the driver would hear them on
// its one connection.
function playFpvgateCapture(lines, { onLine, onEnd = () => {}, quietMs, clock } = {}) {
  return playInto(lines, { clock, onEnd, callOf: fpvgateReaderCall, readerOn: (on) => createFpvgateReader({ clock: on, onLine, quietMs }) });
}

// A race log's lines from the start/finish timer's driver handed to `onLine` at the times they were written, exactly as
// stored: nothing is worked out again. Returns `{ clock, stop }`.
function playRaceLog(lines, { onLine, onEnd = () => {} } = {}) {
  const events = linesOf(lines).filter((line) => DRIVER_KINDS.has(line.kind)).map((line) => ({ atMs: line.atMs, play: () => onLine(line) }));
  const clock = manualClock(events[0]?.atMs ?? 0);
  const stop = schedulePlay(clock, events, onEnd);
  return { clock, stop };
}

module.exports = { playCapture, playFpvgateCapture, playRaceLog };
