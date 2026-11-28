// The top bar's health pill (components/HealthPill.jsx): what is switched on and how each part is
// doing, one reading each ({ key, level, text, detail }), from the live feed and the page's own
// link to the server (hooks/useRaceData.js).
//
// The ages of the feed and of the link's last message are details, never levels: race control
// publishes only while a race is staged, so between races both grow and nothing is wrong. A level
// comes from a state something reported: the source's own, the link's connection, recording's.

import { feedSourceName } from "./raceBar";

// How bad each level is: the pill takes the worst reading's.
const RANK = { off: 0, ok: 1, info: 2, warn: 3, bad: 4 };

// The source's own word for its state (server/services/raceIngest.js), as a level and words.
const SOURCE_STATES = {
  connected: { level: "ok", word: "connected" },
  connecting: { level: "warn", word: "connecting" },
  stale: { level: "warn", word: "gone quiet" },
  error: { level: "bad", word: "error" },
  paused: { level: "info", word: "paused" },
  idle: { level: "off", word: "idle" },
};

const seconds = (ms) => `${Math.max(0, Math.floor(ms / 1000))} s`;

const linkIsDown = (connectionStatus) => connectionStatus === "error" || connectionStatus === "disconnected";

// What runs the timing, by the source's type.
const sourceName = (type) => (type === "race-control" ? "Race control" : feedSourceName(type));

// The timing source, while one runs: its state, and its error and last update as the detail.
function sourceReading(normalized, serverAge) {
  const type = normalized?.source?.type;
  if (!type) return null;
  const status = normalized.status || {};
  const state = SOURCE_STATES[status.state] || SOURCE_STATES.idle;
  const lastUpdate = status.lastUpdateMs && Number.isFinite(serverAge) ? `Last update ${seconds(serverAge)} ago.` : "No update yet.";
  return {
    key: "source",
    level: status.lastError ? "bad" : state.level,
    text: `${sourceName(type)} ${state.word}`,
    detail: status.lastError ? `${status.lastError}. ${lastUpdate}` : lastUpdate,
  };
}

// This page's link to the server, while a source runs or once the link drops.
function linkReading(normalized, connectionStatus, wsAge) {
  const down = linkIsDown(connectionStatus);
  if (!normalized?.source?.type && !down) return null;
  if (down) return { key: "link", level: "bad", text: "Server link lost", detail: "This page has lost its link to the server. Reload it to connect again." };
  if (connectionStatus === "connecting") return { key: "link", level: "warn", text: "Server link connecting" };
  return { key: "link", level: "ok", text: "Server link open", detail: Number.isFinite(wsAge) ? `Last message ${seconds(wsAge)} ago.` : undefined };
}

// Judging, at a judged event; its flags counted only for a sign-in sent every judge's.
function judgingReading(normalized, seesEveryFlag) {
  if (normalized?.event?.judgingEnabled !== true) return null;
  const queue = Array.isArray(normalized.derived?.judgingQueueAll) ? normalized.derived.judgingQueueAll : [];
  const waiting = queue.filter((item) => ["flagged", "under_review", "pending"].includes(String(item?.status || "flagged").toLowerCase())).length;
  const flags = `${queue.length} flag${queue.length === 1 ? "" : "s"}, ${waiting} waiting.`;
  return { key: "judging", level: "ok", text: "Judging on", detail: seesEveryFlag ? flags : undefined };
}

// Race recording, while it is on (server/services/raceRecording.js).
function recordingReading(normalized) {
  const recording = normalized?.derived?.recording;
  if (!recording || recording.state === "off") return null;
  if (recording.state === "error") return { key: "recording", level: "bad", text: "Recording failed", detail: recording.error || undefined };
  if (recording.state === "recording") return { key: "recording", level: "ok", text: "Recording" };
  return { key: "recording", level: "off", text: "Recording idle" };
}

// The readings of what is on, in the order the details list them. `race` is the page's live feed;
// `seesEveryFlag` whether the sign-in is sent every judge's flags.
export function healthReadings({ data, connectionStatus, wsAge, serverAge }, { seesEveryFlag = false } = {}) {
  const normalized = data?.normalized || null;
  return [
    sourceReading(normalized, serverAge),
    linkReading(normalized, connectionStatus, wsAge),
    judgingReading(normalized, seesEveryFlag),
    recordingReading(normalized),
  ].filter(Boolean);
}

// The pill's level and words: the worst reading's, so a problem names itself, with a count of any
// other problems; with none, the source's (or, with no source, the first reading's). Null when
// nothing is on.
export function healthSummary(readings) {
  if (!readings.length) return null;
  const worst = readings.reduce((a, b) => (RANK[b.level] > RANK[a.level] ? b : a));
  const problem = RANK[worst.level] >= RANK.warn;
  const shown = problem ? worst : readings.find((r) => r.key === "source") || readings[0];
  const others = problem ? readings.filter((r) => RANK[r.level] >= RANK.warn).length - 1 : 0;
  return { level: worst.level, text: shown.text, others };
}
