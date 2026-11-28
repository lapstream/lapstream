"use strict";

const { toSafeNumber } = require("../raceStore/utils");

// A race frame from outside the app (docs/normalized-schema.md, "Sources and the race frame"):
// the JSON a timing system, or a bridge written for one, puts in a file, serves from a URL or
// records a line at a time. The frame ingest trusts what it is given, so the frame is tidied here:
// a field of the wrong type becomes null and a state it doesn't know "idle". What isn't a frame at
// all is refused, saying what was wrong, so a bridge's mistake shows on the Timing page rather
// than as empty overlays.

const STATES = new Set(["idle", "staging", "arming", "racing", "finished"]);
// A frame that doesn't name its source; the marker trail starts from an outside system's delay.
const DEFAULT_KIND = "race-frame";

const textOf = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
const numberOf = (value) => toSafeNumber(value, null);
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// A list of `item`s, or null for one the frame doesn't give: "said nothing" and "none" differ.
const listOf = (value, item) => (Array.isArray(value) ? value.filter(isObject).map(item) : null);

const lapOf = (lap, idx) => ({
  number: numberOf(lap.number) ?? idx + 1,
  seconds: numberOf(lap.seconds),
  counts: lap.counts !== false,
  sectors: listOf(lap.sectors, (sector, n) => ({ number: numberOf(sector.number) ?? n + 1, seconds: numberOf(sector.seconds) })) ?? [],
});

const spanOf = (value) => (span, idx) => ({
  number: numberOf(span.number) ?? idx + 1,
  lapStart: numberOf(span.lapStart),
  lapFinish: numberOf(span.lapFinish),
  ...value(span),
});

function entrantOf(entrant) {
  return {
    ref: entrant.ref ?? null,
    // As sent, untrimmed: the alias table keeps exactly what the timing system called a pilot.
    callsign: typeof entrant.callsign === "string" && entrant.callsign ? entrant.callsign : null,
    name: textOf(entrant.name),
    number: entrant.number != null && entrant.number !== "" ? String(entrant.number) : null,
    frequencyMhz: numberOf(entrant.frequencyMhz),
    position: numberOf(entrant.position),
    startedAtMs: numberOf(entrant.startedAtMs),
    scoredLaps: numberOf(entrant.scoredLaps),
    totalSeconds: numberOf(entrant.totalSeconds),
    didNotStart: entrant.didNotStart === true,
    laps: listOf(entrant.laps, lapOf),
    speedTraps: listOf(entrant.speedTraps, spanOf((trap) => ({ kph: numberOf(trap.kph) }))),
    pitStops: listOf(entrant.pitStops, spanOf((stop) => ({ seconds: numberOf(stop.seconds) }))),
  };
}

// The frame in `json` (already parsed), tidied; null when it says the source is on no race
// (`race` null or left out). Throws when it isn't a frame.
function readRaceFrame(json) {
  if (!isObject(json)) throw new Error("A race frame is a JSON object with `race` and `entrants`");
  if (json.race == null) return null;
  if (!isObject(json.race)) throw new Error("A race frame's `race` is an object");
  if (!Array.isArray(json.entrants)) throw new Error("A race frame's `entrants` is a list");
  const { race } = json;
  const ref = isObject(race.ref) ? race.ref : {};
  return {
    source: { kind: textOf(json.source?.kind) ?? DEFAULT_KIND },
    race: {
      ref: { round: numberOf(ref.round), heat: numberOf(ref.heat) },
      label: textOf(race.label),
      className: textOf(race.className),
      state: STATES.has(race.state) ? race.state : "idle",
      startedAtMs: numberOf(race.startedAtMs),
    },
    entrants: json.entrants.filter(isObject).map(entrantOf),
  };
}

// The frame with its instants moved by `offsetMs`, for a replay set in the present. Only the
// race's start and each pilot's own are instants; every other time is a duration.
function shiftFrameClock(frame, offsetMs) {
  if (!frame || !Number.isFinite(offsetMs) || offsetMs === 0) return frame;
  const shift = (ms) => (Number.isFinite(ms) ? ms + offsetMs : ms);
  return {
    ...frame,
    race: { ...frame.race, startedAtMs: shift(frame.race.startedAtMs) },
    entrants: frame.entrants.map((entrant) => ({ ...entrant, startedAtMs: shift(entrant.startedAtMs) })),
  };
}

module.exports = { readRaceFrame, shiftFrameClock };
