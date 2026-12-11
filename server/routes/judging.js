"use strict";

const express = require("express");
const { NUMERIC_ID, ok, fail, byId } = require("./shared");
const { refusal } = require("../services/flagWindow");

// What the head judge can set a flag's status to: rejected, or reopened (flagged). A flag is
// penalised only by giving it a penalty, and withdrawn only by its own route, which a judge
// may call.
const SETTABLE_STATUSES = new Set(["flagged", "rejected"]);

// A button flags a moment, not a kind of incident: the same reason the Judge Panel gives.
const BUTTON_REASON = "Incident";
// How long a button's press id is remembered. A button retries within seconds.
const PRESS_MEMORY_MS = 5 * 60 * 1000;
// A second flag on the same pilot from the same sign-in this soon after the first is the same
// press: a double-click, a bouncing key, or a Stream Deck key that sends the same request every
// time. Per sign-in, since two judges flagging one pilot is corroboration, not a duplicate.
const DUPLICATE_MS = 200;
const FLAG_MEMORY_MS = 60 * 1000;

// Remembers values for `ttlMs`, forgetting older ones as new ones arrive: what the routes below
// have already answered, which a repeat gets back.
function shortMemory(ttlMs) {
  const entries = new Map();
  return {
    get(key) {
      const entry = entries.get(key);
      return entry && Date.now() - entry.atMs <= ttlMs ? entry.value : null;
    },
    set(key, value) {
      const now = Date.now();
      entries.forEach((entry, old) => {
        if (now - entry.atMs > ttlMs) entries.delete(old);
      });
      entries.set(key, { value, atMs: now });
    },
  };
}

// The pilot on `mhz` in a race's lineup, or a refusal: the timing feed gives no channels,
// nobody is on that one, or two pilots share it, which is not guessed between.
function pilotOnChannel(pilots, mhz) {
  if (!pilots.some((pilot) => pilot.videoFrequency)) {
    throw refusal("The timing feed gives no channels for this race", "NO_CHANNELS");
  }
  const onIt = pilots.filter((pilot) => Number(pilot.videoFrequency) === mhz);
  if (onIt.length === 0) throw refusal(`Nobody is on ${mhz} MHz in this race`, "NO_PILOT_ON_CHANNEL");
  if (onIt.length > 1) throw refusal(`More than one pilot is on ${mhz} MHz in this race`, "CHANNEL_SHARED");
  return onIt[0];
}

function parseQueryNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

// /api/judging/* — ported from legacyRoutes.js (Phase 1.2).
module.exports = function createJudgingRouter(deps) {
  const {
    raceStore,
    normalizedStore,
    syncJudgingQueue,
    syncRelayDisplay,
    flagWindow,
    broadcastNormalized,
    republishScores,
  } = deps;
  const router = express.Router();
  router.use("/api/judging", express.json({ limit: "20mb" }));

  // Who did something is always the caller's sign-in (req.signedIn, routes/access.js), never a
  // name the request sends: a flag belongs to the session that raised it, and every record
  // carries the name typed at sign-in.

  // The race a press at `pressedAtMs` (the server's clock) is about, as { heat, pilots }: the one
  // running then, or that stopped within the grace before (services/flagWindow.js). Refused
  // unless it is judged. The race on the feed is judged as its session block says -- what the
  // overlays show -- and a finished one as the slot it filled says; one in no slot isn't.
  function judgedRaceAt(pressedAtMs) {
    const race = flagWindow.raceAt(pressedAtMs);
    const heat = raceStore.getHeat(race.heatId);
    if (!heat) throw refusal("No race is running", "NO_RACE");
    const session = normalizedStore.getState()?.session || {};
    const judging = heat.id === session.heatDbId ? session.judging : raceStore.resolveHeatFormat(heat)?.judging;
    if (judging !== "advisory" && judging !== "judged") throw refusal("This race isn't judged", "NOT_JUDGED");
    return { heat, pilots: race.pilots };
  }

  // Each sign-in's last flag on each pilot, as { pressedAtMs, flagId }, for DUPLICATE_MS.
  const recentFlags = shortMemory(FLAG_MEMORY_MS);
  // Each button's answered presses, by sign-in and press id, so a retry after a lost answer
  // gets the same flag back.
  const answeredPresses = shortMemory(PRESS_MEMORY_MS);

  // Raises a flag on `pilotId` in `heat` for the caller's sign-in, pressed at `pressedAtMs`, and
  // publishes it, as { flag, repeat }. A repeat is the same sign-in's flag on the same pilot
  // pressed within DUPLICATE_MS, which is answered instead. `timestamp` places it on the race
  // recording.
  function raiseFlag(req, { heat, pilotId, pressedAtMs, timestamp, reason, severity }) {
    const sameKey = `${req.signedIn.id}:${pilotId}`;
    const recent = recentFlags.get(sameKey);
    if (recent && Math.abs(pressedAtMs - recent.pressedAtMs) <= DUPLICATE_MS) {
      return { flag: raceStore.getJudgingEvent(recent.flagId), repeat: true };
    }

    // The lap the pilot was flying when flagged, off the live lap counter: where the head
    // judge starts, since reaction time can put the incident on the lap before. Only for
    // the race on the feed; a flag on a race already finished names no lap.
    const state = normalizedStore.getState() || {};
    const lapIdx = heat.id === state.session?.heatDbId ? state.derived?.lapProgressByPilot?.[pilotId]?.currentLap ?? null : null;

    // Tie the marker to whatever race recording is currently in progress for this event,
    // if any -- recording may be disabled -- in which case the marker still logs, it just has
    // nothing to seek to.
    const activeRecording = raceStore.getActiveRecording(heat.eventId);
    const markerOffsetMs = activeRecording ? Math.round(timestamp - activeRecording.startedAtMs) : null;

    const data = raceStore.createJudgingEvent({
      eventId: heat.eventId,
      sessionId: heat.sessionId,
      heatId: heat.id,
      pilotId,
      lapIdx,
      timestamp,
      reason,
      severity,
      createdBy: req.signedIn.name,
      createdBySessionId: req.signedIn.id,
      recordingId: activeRecording?.id ?? null,
      markerOffsetMs,
    });
    const updated = raceStore.getJudgingEvent(data?.id) || data;
    recentFlags.set(sameKey, { pressedAtMs, flagId: updated.id });
    syncJudgingQueue(updated?.eventId || data?.eventId || null);
    broadcastNormalized();
    return { flag: updated, repeat: false };
  }

  // A flag from the Judge Panel. It counts at the moment it arrives: on the event network that is
  // the moment it was pressed.
  router.post("/api/judging/flags", (req, res) => {
    try {
      const payload = req.body || {};
      const pilotId = Number(payload.pilotId);
      if (!Number.isFinite(pilotId)) throw new Error("pilotId is required");
      const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
      if (!reason) throw new Error("reason is required");

      const timestamp = Number(payload.timestamp);
      if (!Number.isFinite(timestamp)) throw new Error("timestamp is required");

      const pressedAtMs = Date.now();
      const { heat, pilots } = judgedRaceAt(pressedAtMs);
      // The panel may already show the next race's pilots during the grace.
      if (!pilots.some((pilot) => pilot.id === String(pilotId))) {
        throw refusal("That pilot isn't in the race being judged", "NOT_IN_RACE");
      }
      ok(res, raiseFlag(req, { heat, pilotId, pressedAtMs, timestamp, reason, severity: payload.severity }).flag);
    } catch (error) {
      fail(res, error);
    }
  });

  // A flag button's press (docs/design/logins.md, "Flag buttons"). The button is bound to a
  // channel in its firmware and sends its frequency in MHz; the flag goes on whoever is on that
  // channel in the race the press is about. `ageMs` is how long ago it was pressed, so a retry
  // after a dropout counts at the moment of the press, and `pressId` makes the retry safe.
  // A refusal's code is what the button's LED shows.
  router.post("/api/judging/button-press", (req, res) => {
    try {
      const { frequency, pressId = null, ageMs = 0 } = req.body || {};
      const mhz = Number(frequency);
      if (!Number.isInteger(mhz) || mhz <= 0) throw new Error("frequency (whole MHz) is required");
      const age = Number(ageMs);
      if (!Number.isFinite(age) || age < 0) throw new Error("ageMs must be 0 or more");

      const pressKey = pressId === null ? null : `${req.signedIn.id}:${pressId}`;
      const answeredFlagId = pressKey ? answeredPresses.get(pressKey) : null;
      if (answeredFlagId) {
        ok(res, { flag: raceStore.getJudgingEvent(answeredFlagId), repeat: true });
        return;
      }

      const pressedAtMs = Date.now() - age;
      const { heat, pilots } = judgedRaceAt(pressedAtMs);
      const pilot = pilotOnChannel(pilots, mhz);
      const raised = raiseFlag(req, { heat, pilotId: Number(pilot.id), pressedAtMs, timestamp: pressedAtMs, reason: BUTTON_REASON });
      if (pressKey) answeredPresses.set(pressKey, raised.flag.id);
      ok(res, raised);
    } catch (error) {
      fail(res, error);
    }
  });

  router.get("/api/judging/relay", (req, res) => {
    const filters = {};
    const eventId = parseQueryNumber(req.query.eventId);
    const sessionId = parseQueryNumber(req.query.sessionId);
    const teamId = parseQueryNumber(req.query.teamId);
    const pilotId = parseQueryNumber(req.query.pilotId);
    if (eventId !== null) filters.eventId = eventId;
    if (sessionId !== null) filters.sessionId = sessionId;
    if (teamId !== null) filters.teamId = teamId;
    if (pilotId !== null) filters.pilotId = pilotId;
    const data = raceStore.listRelayStints(filters);
    ok(res, data);
  });

  router.post("/api/judging/relay", (req, res) => {
    try {
      const payload = req.body || {};
      const teamId = Number(payload.teamId);
      if (!Number.isFinite(teamId)) throw new Error("teamId is required");
      const pilotId = Number(payload.pilotId);
      if (!Number.isFinite(pilotId)) throw new Error("pilotId is required");
      const effectiveAt = Number(payload.effectiveAt);
      if (!Number.isFinite(effectiveAt)) throw new Error("effectiveAt is required");

      const data = raceStore.createRelayStint({
        eventId: payload.eventId,
        sessionId: payload.sessionId,
        teamId,
        pilotId,
        effectiveAt,
        createdBy: req.signedIn.name,
      });
      syncRelayDisplay(data?.eventId || null);
      broadcastNormalized();
      ok(res, data);
    } catch (error) {
      fail(res, error);
    }
  });

  router.patch("/api/judging/flags/:id", (req, res) => {
    const id = NUMERIC_ID.test(req.params.id) ? Number(req.params.id) : null;
    if (!id) {
      fail(res, "Missing event id");
      return;
    }
    try {
      const payload = req.body || {};
      const updatePayload = { note: payload.note, clipViewed: payload.clipViewed };
      if (payload.status !== undefined) {
        const status = String(payload.status).trim().toLowerCase();
        if (!SETTABLE_STATUSES.has(status)) throw new Error(`A flag can't be set to "${status}"`);
        if (raceStore.getJudgingEvent(id)?.status === "penalised") throw new Error("Withdraw its penalty first");
        // Reopening clears who decided it; anything else records who did, and when.
        const reopened = status === "flagged";
        Object.assign(updatePayload, {
          status,
          resolvedBy: reopened ? null : req.signedIn.name,
          resolvedAt: reopened ? null : new Date().toISOString(),
        });
      }
      if (Object.values(updatePayload).every((value) => value === undefined)) {
        throw new Error("No updates provided");
      }

      const data = raceStore.updateJudgingEvent(id, updatePayload);
      syncJudgingQueue(data?.eventId || null);
      broadcastNormalized();
      ok(res, data);
    } catch (error) {
      fail(res, error);
    }
  });

  // A judge takes back a flag they raised, from the same sign-in, while it still waits for the
  // head judge.
  router.post(
    "/api/judging/flags/:id/withdraw",
    byId("flag", (id, body, req) => {
      const flag = raceStore.getJudgingEvent(id);
      if (!flag) throw new Error("No such flag");
      if (flag.createdBySessionId !== req.signedIn.id) {
        throw Object.assign(new Error("You can withdraw only a flag you raised"), { status: 403, code: "FORBIDDEN" });
      }
      if (flag.status !== "flagged") throw new Error("Only a flag still waiting can be withdrawn");
      const data = raceStore.updateJudgingEvent(id, {
        status: "withdrawn",
        resolvedBy: req.signedIn.name,
        resolvedAt: new Date().toISOString(),
      });
      syncJudgingQueue(data?.eventId || null);
      broadcastNormalized();
      return data;
    })
  );

  // The head judge upholds a flag with a penalty from the event's list.
  router.post(
    "/api/judging/flags/:id/penalty",
    byId("flag", (id, body, req) => {
      const data = raceStore.confirmFlag(id, {
        typeId: body.typeId,
        lapNumber: body.lapNumber,
        decidedBy: req.signedIn.name,
      });
      syncJudgingQueue(raceStore.getJudgingEvent(id)?.eventId || null);
      broadcastNormalized();
      // A judged race is scored with it.
      republishScores?.();
      return data;
    })
  );

  // Anything else under /api/judging/* that reaches here didn't match a specific route.
  router.use("/api/judging", (req, res) => {
    fail(res, "Method not allowed", 405, "METHOD_NOT_ALLOWED");
  });

  return router;
};
