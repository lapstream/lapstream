"use strict";

const { entrantIds } = require("./formatEngine");
const { counted } = require("./words");
const { timerInWords } = require("./settings");
const { withTimingPoints } = require("./timing/timingPoints");

// The Dashboard's two lists for the active event (docs/plans/dashboard-and-navigation.md):
// `ready`, a line per area with its state, always there; and `attention`, only what has arrived
// during the event and asks for someone. A fact is in one list or the other, never both. Each line
// is `{ key, label, level, text, page }`: `level` is ok, warn, bad, or off (not used at this event,
// nothing wrong), and `page` names the admin page that deals with it, for the page to link.

// The timing sources in words, as the Timing page's picker names them.
const SOURCE_NAMES = {
  "race-frame-file": "Race frames from a file",
  "race-frame-url": "Race frames from a URL",
  "race-frame-replay": "A replay",
  mock: "Mock race",
  rotorhazard: "RotorHazard",
};

// How long ago `atMs` was, in words: "just now", "4 minutes ago", "3 hours ago", "2 days ago".
function ago(atMs, nowMs) {
  const minutes = Math.floor((nowMs - atMs) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${counted(minutes, "minute")} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${counted(hours, "hour")} ago`;
  return `${counted(Math.floor(hours / 24), "day")} ago`;
}

// The format: whether there is one, and its checks' problems and warnings.
function formatLine(evaluation) {
  const line = { key: "format", label: "Format", page: "format" };
  if (!evaluation) return { ...line, level: "bad", text: "None yet, so there is nothing to race" };
  const bad = evaluation.checks.filter((c) => c.level === "bad").length;
  const warn = evaluation.checks.filter((c) => c.level === "warn").length;
  const parts = [bad && counted(bad, "problem"), warn && counted(warn, "warning")].filter(Boolean);
  if (!parts.length) return { ...line, level: "ok", text: "Passes its checks" };
  return { ...line, level: bad ? "bad" : "warn", text: `${parts.join(" and ")} in its checks` };
}

// The pilots the format enters. Entering them is the format's Entrants node, so none entered links
// there; otherwise the list of pilots.
function pilotsLine(evaluation) {
  const line = { key: "pilots", label: "Pilots" };
  if (!evaluation) return { ...line, level: "off", text: "Entered in the format, once there is one", page: "format" };
  const n = entrantIds(evaluation.graph).length;
  if (!n) return { ...line, level: "warn", text: "None entered in the format yet", page: "format" };
  return { ...line, level: "ok", text: `${n} entered`, page: "pilots" };
}

// Race control's split timers with no timing point on a track map with the points `ids`, in words.
function splitsWithNoPoint(settings, ids) {
  return withTimingPoints(settings.raceControlTimers, ids).flatMap(({ timingPoint }, idx) => (idx > 0 && !timingPoint ? [`Split ${idx}`] : []));
}

// The event's track map, and whether every split has a timing point: race control's split timers from the
// `settings`, another timing system's sectors by number (`derived.sectorTiming`, known once a race with
// sectors is on the feed). A track map is optional: without one the track graphics have nothing to draw,
// which is not a fault.
function trackLine(track, settings, sectorTiming) {
  const line = { key: "track", label: "Track map", page: "track" };
  if (!(track?.points?.length >= 3)) return { ...line, level: "off", text: "Not drawn, so the track graphics have nothing to draw" };
  const ownTiming = settings.source === "race-control";
  const without = ownTiming ? splitsWithNoPoint(settings, track.timingPoints.map(({ id }) => id)) : [];
  if (without.length) return { ...line, level: "warn", text: `${without.join(" and ")} ${without.length > 1 ? "have" : "has"} no timing point, so the dots aren't corrected there` };
  if (!ownTiming && sectorTiming?.sectors > 1 && !sectorTiming.inUse) {
    const needed = sectorTiming.sectors - 1;
    return {
      ...line,
      level: "warn",
      text: `The timing has ${sectorTiming.sectors} sectors, so it needs ${counted(needed, "timing point")} for markers to move sector by sector; it has ${sectorTiming.timingPoints}`,
    };
  }
  const points = track.timingPoints.length;
  return { ...line, level: "ok", text: points ? `Drawn, with ${counted(points, "timing point")}` : "Drawn" };
}

// The timing source in words: race control names the timer on the start/finish line, and counts the split
// timers. Those ask for nothing more here, as a race is ready without them.
function sourceName(settings) {
  if (settings.source !== "race-control") return SOURCE_NAMES[settings.source] || settings.source || "None";
  const [timer, ...splits] = settings.raceControlTimers;
  return `Race control on ${timerInWords(timer)}${splits.length ? ` and ${counted(splits.length, "split timer")}` : ""}`;
}

// The timing line while nothing times the races, as on a fresh install, and while race control
// has no timer to run on.
const NOT_CHOSEN = "Not chosen yet";
const NO_TIMER = "Race control, with no timer chosen yet";

// The timing source: which, and whether it is running and hearing anything. `status` is the
// feed's (`status`: state and lastError).
function timingLine(settings, status) {
  const line = { key: "timing", label: "Timing", page: "timing" };
  if (settings.source === "none") return { ...line, level: "warn", text: NOT_CHOSEN };
  if (settings.source === "race-control" && !settings.raceControlTimers.length) return { ...line, level: "warn", text: NO_TIMER };
  const name = sourceName(settings);
  if (settings.sourceEnabled === false) return { ...line, level: "warn", text: `${name}, stopped` };
  if (settings.sourcePaused === true) return { ...line, level: "warn", text: `${name}, paused` };
  if (status?.state === "error") return { ...line, level: "bad", text: `${name}: ${status.lastError || "an error"}` };
  if (status?.state === "connecting" || status?.state === "stale") return { ...line, level: "warn", text: `${name}, waiting for data` };
  return { ...line, level: "ok", text: `${name}, running` };
}

// Race control's timer: its timer slots' backgrounds, and any set aside. Read from the timer's
// connection, so only while race control runs; `setup` is null otherwise.
function timerLine(setup, nowMs) {
  const line = { key: "timer", label: "Timer", page: "timing" };
  if (!setup) return { ...line, level: "off", text: "Read once the timer is running" };
  const inUse = setup.timerSlots.filter((r) => r.inUse);
  const aside = setup.timerSlots.flatMap((r, idx) => (r.inUse ? [] : [idx + 1]));
  const asideText = aside.length ? `; ${aside.length === 1 ? "timer slot" : "timer slots"} ${aside.join(", ")} set aside` : "";
  if (inUse.some((r) => r.background === null)) return { ...line, level: "warn", text: `Backgrounds not measured yet${asideText}` };
  const measured = inUse.map((r) => r.measuredAtMs).filter((at) => at !== null);
  // The virtual LapRF knows its own backgrounds, so none has a time.
  if (!measured.length) return { ...line, level: "ok", text: `The timer knows its own backgrounds${asideText}` };
  return { ...line, level: "ok", text: `Backgrounds measured ${ago(Math.min(...measured), nowMs)}${asideText}` };
}

// Judging, at an event whose format judges a race: the penalty list the head judge gives from,
// and whether races are recorded (experimental). Off links to Format, where a group is judged.
function judgingLine(judged, penaltyCount, recording) {
  const line = { key: "judging", label: "Judging", page: "judging-setup" };
  if (!judged) return { ...line, level: "off", text: "Off at this event", page: "format" };
  if (recording?.state === "error") return { ...line, level: "bad", text: `Recording failed: ${recording.error || "an error"}` };
  const recorded = recording?.state === "recording" || recording?.state === "idle" ? "races are recorded" : "races aren't recorded";
  if (!penaltyCount) return { ...line, level: "bad", text: `No penalties on the list, so the head judge has none to give; ${recorded}` };
  return { ...line, level: "ok", text: `${counted(penaltyCount, "penalty", "penalties")} on the list; ${recorded}` };
}

// The lights in use, and those of them that don't answer. Left out at an event with none, as most have none.
function lightsLine(lights) {
  const inUse = lights.filter(({ place }) => place);
  if (!inUse.length) return null;
  const line = { key: "lights", label: "Lights", page: "lights" };
  const silent = inUse.filter(({ answering }) => answering === false).length;
  if (silent) return { ...line, level: "warn", text: `${silent} of ${counted(inUse.length, "light")} ${silent === 1 ? "isn't" : "aren't"} answering` };
  return { ...line, level: "ok", text: `${counted(inUse.length, "light")} answering` };
}

// The commentary voice. A voice is optional, so none listening is not a fault.
function commentaryLine(listening) {
  const line = { key: "commentary", label: "Commentary", page: "commentary" };
  if (!listening) return { ...line, level: "off", text: "No voice is listening" };
  return { ...line, level: "ok", text: `${counted(listening, "voice")} listening` };
}

// What has arrived during the event and asks for someone: feed names to match, and flags waiting
// for the head judge.
function attentionLines({ aliases, waitingFlags, judged }) {
  const lines = [];
  if (aliases) lines.push({ key: "aliases", level: "warn", page: "aliases", text: `${counted(aliases, "name")} from the timing feed ${aliases === 1 ? "needs" : "need"} matching to a pilot` });
  if (judged && waitingFlags) lines.push({ key: "flags", level: "warn", page: "judging", text: `${counted(waitingFlags, "flag")} waiting for the head judge` });
  return lines;
}

// What to do next on the timing step: choose, start or fix the source, or measure the timer.
function timingNext(timing, timer) {
  if (timing.text === NOT_CHOSEN) return "Choose how the races are timed";
  if (timing.text === NO_TIMER) return "Choose race control's timer";
  if (/stopped|paused/.test(timing.text)) return "Start the timing source";
  if (timing.level === "bad") return "Fix the timing source";
  if (timing.level !== "ok") return "Check the timing source is sending";
  return timer && timer.level !== "ok" ? "Measure the timer's backgrounds" : null;
}

// The format step: who it enters and its checks, its sessions in order, and what to do next while
// there is none, it has problems, or it enters nobody. `format` is the format's ready line.
function formatStep(evaluation, format, sessionNames) {
  const step = { key: "format", title: "Format", page: "format", detail: sessionNames.join(" → ") || null };
  if (!evaluation) return { ...step, next: "Build the format", text: "None yet" };
  const entered = entrantIds(evaluation.graph).length;
  const checks = `${format.text.charAt(0).toLowerCase()}${format.text.slice(1)}`;
  const next = format.level === "bad" ? "Fix the format's problems" : entered ? null : "Enter the pilots in the format";
  return { ...step, next, text: `${entered ? `${entered} entered` : "Nobody entered"}; ${checks}` };
}

// The five steps of setting up, in the navigation's order, for the Dashboard before the first race
// (docs/plans/dashboard-and-navigation.md, "The Dashboard, second version"): each `done`, the
// `current` one (the first not done) or `todo`, with its facts, the page that does it, and on the
// current one what to do next. The first race is never done here: once it has run, the Dashboard
// shows the day instead.
function stepsFrom({ event, ready, evaluation, pilotCount, sessionNames, nextHeat, ownTiming }) {
  const line = (key) => ready.find((l) => l.key === key);
  const timing = line("timing");
  const timer = line("timer");
  const steps = [
    { key: "event", title: "The event", page: "events", next: null, text: [event.organiser, event.location].filter(Boolean).join(", ") || "Named, with no organiser or location yet" },
    { key: "pilots", title: "Pilots", page: "pilots", next: pilotCount ? null : "Add the pilots", text: pilotCount ? `${counted(pilotCount, "pilot")} in the list` : "None in the list yet" },
    formatStep(evaluation, line("format"), sessionNames),
    { key: "timing", title: "Timing", page: "timing", next: timingNext(timing, timer), text: timing.text, detail: timer ? timer.text : null },
    {
      key: "race",
      title: "First race",
      page: ownTiming ? "race-control" : null,
      next: ownTiming ? "Start the first race" : "Start the first race on the timing system",
      text: nextHeat ? `First up: ${nextHeat.name}` : "Nothing in the running order is ready to race",
      detail: nextHeat ? nextHeat.pilots.map((p) => p.nickname || p.name).join(", ") : null,
    },
  ];
  const currentAt = steps.findIndex((step) => step.next);
  return steps.map((step, idx) => ({
    key: step.key,
    title: step.title,
    state: idx < currentAt ? "done" : idx === currentAt ? "current" : "todo",
    text: step.text,
    detail: step.detail ?? null,
    page: step.page,
    next: idx === currentAt ? step.next : null,
  }));
}

// Builds the summary from the services that hold each fact. `settings()` is the current settings.
function createReadiness({ raceStore, normalizedStore, adapterManager, recordingService, speechFeed, lights, settings }) {
  // Race control's timer setup, or null while race control isn't the running source.
  function timerSetup() {
    try {
      return adapterManager.raceControl().timerSetup();
    } catch {
      return null;
    }
  }

  // A line per area of `event`, in the Dashboard's order. `setup` is the timer's while race control
  // runs it, else null.
  function readyLines({ event, current, feed, evaluation, judged, setup, nowMs }) {
    const eventId = event.id;
    return [
      formatLine(evaluation),
      pilotsLine(evaluation),
      trackLine(raceStore.getEventTrack(eventId), current, feed.derived?.sectorTiming),
      timingLine(current, feed.status),
      current.source === "race-control" && timerLine(setup, nowMs),
      judgingLine(judged, judged ? raceStore.listPenaltyTypes(eventId).length : 0, recordingService.getStatus()),
      lightsLine(lights.status().lights),
      commentaryLine(speechFeed.status().listening),
    ].filter(Boolean);
  }

  // The summary for the active event, at `nowMs`.
  function summary(nowMs = Date.now()) {
    const eventId = raceStore.resolveEventId(null);
    const event = eventId ? raceStore.getEvent(eventId) : null;
    // With none active, whether there are any: a new install has none, and the Dashboard offers
    // the demo (docs/design/timing-page.md).
    if (!event) return { event: null, hasEvents: raceStore.listEvents().length > 0, ready: [], attention: [], steps: [], timerSlots: null };
    const current = settings();
    const ownTiming = current.source === "race-control";
    const feed = normalizedStore.getState() || {};
    const evaluation = raceStore.evaluateEventFormat(eventId);
    const judged = raceStore.eventUsesJudging(eventId);
    const waitingFlags = (feed.derived?.judgingQueueAll || []).filter((flag) => (flag.status || "flagged") === "flagged").length;
    const setup = ownTiming ? timerSetup() : null;
    const ready = readyLines({ event, current, feed, evaluation, judged, setup, nowMs });
    const attention = attentionLines({
      aliases: raceStore.listPilotAliases(null, true).length,
      waitingFlags,
      judged,
    });
    const steps = stepsFrom({
      event,
      ready,
      evaluation,
      pilotCount: raceStore.listPilots().length,
      sessionNames: raceStore.listSessions(eventId).map((s) => s.name),
      nextHeat: feed.derived?.nextHeat || null,
      ownTiming,
    });
    // Each timer slot's background for the timing step's picture, while race control runs a timer.
    const timerSlots = setup ? setup.timerSlots.map(({ inUse, background }) => ({ inUse, background })) : null;
    return { event: { id: event.id, name: event.name, organiser: event.organiser, location: event.location }, ready, attention, steps, timerSlots };
  }

  return { summary };
}

module.exports = { createReadiness, ago };
