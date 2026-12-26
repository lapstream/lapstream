import { useEffect, useMemo, useRef } from "react";
import { pilotColours } from "@/lib/overlayColor";
import { shortCode } from "@/lib/pilotName";
import { barFraction, lapFraction, stepMarker } from "@/lib/trackMotion";
import { spotOnOutline, trackOutline } from "@/lib/trackPath";

// What the live track graphics (track-bar, track-lanes, track-map) share: the roster, the
// axis and the marker motion. Two graphics disagreeing about where a pilot is would be worse
// than either being wrong, so each keeps only how it looks.
//
// Motion is driven by requestAnimationFrame writing straight to the DOM, not by React state.
// The feed ticks about once a second, which is fine for text and useless for animation, and
// re-rendering the tree at 60fps to move a dot would be wasteful and janky. React owns the
// roster; the frame loop owns position and the ghosted look.

// Fallback so a graphic composes in OBS before a race starts. Once a race is live the server
// always resolves a distance -- a fixed one, or the growing one an open, time-limited window
// produces -- so this is only ever seen on an empty canvas.
const PLACEHOLDER_LAPS = 3;

// The per-pilot motion parameters in a feed frame.
//
// Everything here is READ, not derived: the estimate, the lap starts and the stale flag are
// all published by the server. The only thing the overlay works out is where that puts a
// marker at this instant, which is the one thing the server cannot do.
function readMotionParams(normalized) {
  const positions = normalized?.derived?.positionByPilot || {};
  const pace = normalized?.derived?.paceByPilot || {};
  const progress = normalized?.derived?.lapProgressByPilot || {};
  const params = {};

  Object.keys(positions).forEach((pilotId) => {
    const pos = positions[pilotId] || {};
    params[pilotId] = {
      // Both of these come from positionByPilot, never one from each map: the server
      // counts the laps and the lap-start anchor in a single pass so they cannot
      // disagree for a tick. Mixing sources shows up as a one-frame stall each lap.
      completedLaps: pos.completedLaps ?? 0,
      // lapStartAtMs, not segmentStartAtMs or lastCrossingAtMs. The curve measures a
      // fraction of a whole lap, so its clock must run from the lap start; anchoring to
      // the last crossing resets it at every timing point and stalls the marker part way
      // round. See the note in lib/trackMotion.js.
      lapStartAtMs: pos.lapStartAtMs ?? null,
      previousLapStartAtMs: pos.previousLapStartAtMs ?? null,
      estimateMs: pace[pilotId]?.estimateMs ?? null,
      // For a marker that moves sector by sector, the timing points it is corrected at and what
      // it moves from instead.
      timingPoints: pos.timingPoints ?? null,
      recentCrossings: pos.recentCrossings ?? null,
      sectorEstimatesMs: pace[pilotId]?.sectorEstimatesMs ?? null,
      stale: pos.stale === true,
      // Not on a timed run yet: still on the grid, or (qualifying) holding for clear
      // air. Held at the line and ghosted, so the field visibly comes alive as pilots
      // get away rather than every marker creeping from the start.
      awaitingStart: pos.awaitingStart === true,
      // Both from the lap counter, so the flag and the distance it was judged against
      // cannot come from different ticks.
      finished: progress[pilotId]?.finished === true,
      totalLaps: progress[pilotId]?.totalLaps ?? null,
    };
  });
  return params;
}

// Where the timing points a marker is corrected at (`ids`, positionByPilot's `timingPoints`) sit
// round the lap: 0 for the line, each point as the fraction of the line's length the track map
// draws it at, then 1. Null for a marker that moves lap by lap, or while the map doesn't have them
// in that order, as for a moment after it is edited.
//
// Worked out here rather than on the server because it is where the line is DRAWN: the same
// spotOnOutline that places a timing point on the map places it here, so a marker reaches
// one exactly where it is drawn, on the bar and the lanes as well as the map.
function sectorBounds(ids, outline, timingPoints) {
  const fractions = ids.map((id) => {
    const point = timingPoints.find((candidate) => candidate.id === id);
    return point ? spotOnOutline(outline, point.at).fraction : NaN;
  });
  const bounds = [0, ...fractions, 1];
  return bounds.every((at, idx) => idx === 0 || at > bounds[idx - 1]) ? bounds : null;
}

// Each pilot's sectorBounds by id, null for one whose marker moves lap by lap.
function boundsByPilot(idsByPilot, track) {
  const outline = track && trackOutline(track.points, track.aspect);
  return Object.fromEntries(Object.entries(idsByPilot).map(([pilotId, ids]) => [pilotId, ids && outline ? sectorBounds(ids, outline, track.timingPoints) : null]));
}

// What boundsByPilot is worked out from, as a string that only changes when they do.
function boundsKeyOf(motion, normalized) {
  return JSON.stringify([Object.fromEntries(Object.entries(motion).map(([pilotId, { timingPoints }]) => [pilotId, timingPoints])), normalized?.event?.track ?? null]);
}

// The pilots in a stable order, so each keeps their colour, row and stacking while
// positions churn. `displayOrder` is roster order (video frequency, then callsign), never
// ranking. The gap graph names and colours its lines from this too, so a line matches its
// pilot's marker.
export function trackRoster(normalized) {
  const pilots = Array.isArray(normalized?.pilots) ? normalized.pilots : [];
  if (!pilots.length) return [];
  const order = normalized?.derived?.displayOrder;
  const byId = new Map(pilots.map((p) => [String(p.id), p]));
  const ids = Array.isArray(order) && order.length ? order.map(String) : Array.from(byId.keys());

  return ids
    .filter((id) => byId.has(id))
    .map((id) => {
      const pilot = byId.get(id);
      const display = pilot.display || {};
      return {
        id,
        code: shortCode({ code: display.code || pilot.code, nickname: display.nickname || pilot.nickname, name: display.name || pilot.name }),
        nickname: (display.nickname || pilot.nickname || "").toUpperCase() || null,
        name: display.name || pilot.name || `Pilot ${id}`,
        // Raw, for `identityStyle()`: the stylesheet makes a team colour readable on the theme.
        ...pilotColours(pilot),
      };
    });
}

// How many laps the track graphics draw, and the gap graph's lap axis with them.
// `trackLaps`, NOT `lapCount`. They are different numbers on an open, time-limited heat:
// `lapCount` is the race distance and is null there (a timed heat counts toward nothing),
// while this is how many laps to draw and is always a number. On an open distance it grows
// a lap ahead of the leader (raceDeltas.resolveDisplayDistance), so every pilot shifts back
// together in the frame it grows; that single jump is accepted (docs/design/ranking-modes.md).
export function trackLapCount(normalized) {
  return Number(normalized?.session?.trackLaps) || Number(normalized?.session?.lapCount) || PLACEHOLDER_LAPS;
}

// The lap lines along the axis, each `{ at, label }` with `at` 0..1: one at either end of a
// one-lap axis, else one per lap. An open distance has no finish line to draw, so its last
// line is just another lap.
function lapLinesOf(axis, lapCount, distanceOpen) {
  if (axis === "lap") {
    return [
      { at: 0, label: "LINE" },
      { at: 1, label: "LINE" },
    ];
  }
  return Array.from({ length: lapCount + 1 }, (_, lap) => ({
    at: lap / lapCount,
    label: lap === 0 ? "START" : lap === lapCount && !distanceOpen ? "FINISH" : `L${lap}`,
  }));
}

// What the race readout beside a one-lap axis says: the lead lap, or that it is the last.
function raceLapLabel(raceLap) {
  if (!raceLap) return null;
  return raceLap.finalLap ? "FINAL LAP" : `LAP ${raceLap.display}`;
}

// Each pilot's lap from the timing, by id, for a one-lap axis to label them with.
function lapsByPilot(normalized) {
  const progress = normalized?.derived?.lapProgressByPilot || {};
  return Object.fromEntries(Object.entries(progress).map(([pilotId, p]) => [pilotId, p.currentLap]));
}

// The roster, each pilot's motion parameters and the track's length in laps, with a frame
// loop that moves every pilot along it. `axis` is the server's `session.trackAxis`: "race",
// a segment per lap, or "lap", the current lap alone; `lapLines` the marks along it. On a
// one-lap axis `raceLap` is the readout and `lapByPilot` each pilot's lap, else both null.
// Each frame calls `paint(pilotId, {
// position, fraction, ghost, params })`: `position` in laps, `fraction` across the axis (0..1),
// `ghost` to draw it greyed (stale, not away yet, or waiting at the line for the timing). It
// changes between feed ticks, so it is the frame loop's to apply, not the render's. `paint`
// writes to the widget's own DOM nodes, and must expect a pilot whose node isn't there.
// `serverNow` is the server's clock (useRace): the feed's times are on it, not this PC's.
export default function useTrackMotion(normalized, serverNow, paint) {
  const roster = useMemo(() => trackRoster(normalized), [normalized]);
  const motion = useMemo(() => readMotionParams(normalized), [normalized]);
  const lapCount = trackLapCount(normalized);
  const axis = normalized?.session?.trackAxis;
  const oneLap = axis === "lap";
  const lapLines = lapLinesOf(axis, lapCount, normalized?.session?.distanceOpen === true);
  const raceLap = oneLap ? raceLapLabel(normalized?.derived?.raceLap) : null;
  const lapByPilot = useMemo(() => (oneLap ? lapsByPilot(normalized) : null), [oneLap, normalized]);
  const trailMs = Number(normalized?.derived?.markerTrailMs) || 0;
  // Every feed tick is a new object; the timing points only move when the trace or the timing does.
  const boundsKey = boundsKeyOf(motion, normalized);
  const bounds = useMemo(() => boundsByPilot(...JSON.parse(boundsKey)), [boundsKey]);

  // The latest of each, read by the frame loop rather than closed over, so neither a feed
  // tick nor the track growing mid-race tears the loop down and rebuilds it.
  const latest = useRef(null);
  latest.current = { roster, motion, lapCount, axis, trailMs, bounds, serverNow, paint };
  // Each pilot's marker as last drawn (stepMarker's result).
  const markersRef = useRef(new Map());

  useEffect(() => {
    let frame = null;
    let last = null;

    const step = (ts) => {
      const dtMs = last === null ? 0 : ts - last;
      last = ts;
      const current = latest.current;
      const nowMs = current.serverNow();

      current.roster.forEach(({ id }) => {
        const p = current.motion[id];
        if (!p) return;

        const marker = stepMarker(markersRef.current.get(id) ?? null, p, nowMs, dtMs, { trailMs: current.trailMs, bounds: current.bounds[id] ?? null });
        markersRef.current.set(id, marker);
        current.paint(id, {
          position: marker.position,
          fraction:
            current.axis === "lap"
              ? lapFraction(marker.position, p.finished)
              : barFraction(marker.position, current.lapCount),
          ghost: marker.ghost,
          params: p,
        });
      });

      frame = requestAnimationFrame(step);
    };

    frame = requestAnimationFrame(step);
    return () => {
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  // Drop the drawn marker of a pilot who is no longer in the heat, so a returning pilot
  // starts from the line instead of inheriting a stale position.
  useEffect(() => {
    const live = new Set(roster.map((p) => p.id));
    markersRef.current.forEach((_, id) => {
      if (!live.has(id)) markersRef.current.delete(id);
    });
  }, [roster]);

  return { roster, motion, lapCount, axis, lapLines, raceLap, lapByPilot };
}
