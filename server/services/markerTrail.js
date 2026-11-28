"use strict";

// How far behind its pilot a track marker runs (`derived.markerTrailMs`): long enough that the
// timing has almost always reported a crossing before the marker reaches it, so the marker
// never has to wait at a timing point, and no longer. Measured from the crossings themselves
// rather than fixed per source, because the delay is steady within a heat but differs from
// session to session: an outside timing system's ran about 1-2s on one day at DrOx and about
// 3s the next, and a fixed trail right for one stalls markers or lags them needlessly on the
// other. See docs/track-map-calculations.md, "The trail, measured".
//
// Stateful, like raceAnchor: one per adapter, fed every frame.

// The share of the heat's crossings the trail covers. Replayed against the DrOx captures, 98%
// keeps markers from stalling as often as today's lap-by-lap motion does, on either day.
const COVERED = 0.98;
// Fewer of this heat's delays than this, and the previous heat's make up the measure.
const MIN_DELAYS = 5;
// A crossing reported this late was not delayed in transit: an edit, or a backlog restored.
const MAX_DELAY_MS = 10000;
// The trail before anything has been measured: the mock's, whose crossings reach the feed at its
// next tick, up to 1.5s later; and for any other source, an outside timing system's typical delay
// at DrOx, where crossings reached us 1-3s after the drone.
const DEFAULT_TRAIL_MS = { mock: 1000 };
const OUTSIDE_TRAIL_MS = 2000;

// One timing `source`'s measure (a frame's source kind). Call `observe` with each frame's
// crossings, then read `trailMs`.
function createMarkerTrail({ source }) {
  const defaultMs = DEFAULT_TRAIL_MS[source] ?? OUTSIDE_TRAIL_MS;
  let heatKey = null;
  let counted = new Set();
  let delays = [];
  let previous = [];

  // Takes the frame's crossings: `crossingsByPilot` (lapModel.buildCrossings by pilot id), each
  // pilot's lap 1 anchor `startOf(pilotId)` in wall-clock ms (null when unknown), and `nowMs`,
  // when the frame arrived. A crossing counts once, the first frame it appears in: its delay is
  // `nowMs` less its true time. `measurable` is false while the race start is itself inferred
  // from crossings (raceAnchor's "derived"), when that would only measure the inference; those
  // crossings are passed over for good. So are those already on the feed when a heat is first
  // seen, a backlog rather than a delay. `key` names the heat, not its start, which a replay's
  // shifted clock moves by milliseconds every frame: a new heat begins a new count, and the
  // last one's delays carry it until it has its own.
  function observe({ key, crossingsByPilot, startOf, nowMs, measurable }) {
    const fresh = key !== heatKey;
    if (fresh) {
      if (delays.length) previous = delays;
      heatKey = key;
      counted = new Set();
      delays = [];
    }
    Object.entries(crossingsByPilot || {}).forEach(([pilotId, crossings]) => {
      const startMs = startOf(pilotId);
      new Set([...(crossings?.times || []), ...(crossings?.lapLineMs || [])]).forEach((raceMs) => {
        const id = `${pilotId}:${raceMs}`;
        if (counted.has(id)) return;
        counted.add(id);
        const delayMs = nowMs - (startMs + raceMs);
        if (!fresh && measurable && Number.isFinite(delayMs) && delayMs > 0 && delayMs < MAX_DELAY_MS) delays.push(delayMs);
      });
    });
  }

  // The trail now: the COVERED share of the heat's delays so far.
  function trailMs() {
    const pool = delays.length >= MIN_DELAYS ? delays : [...previous, ...delays];
    if (!pool.length) return defaultMs;
    const sorted = [...pool].sort((a, b) => a - b);
    return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(COVERED * sorted.length))]);
  }

  return { observe, trailMs };
}

module.exports = { createMarkerTrail };
