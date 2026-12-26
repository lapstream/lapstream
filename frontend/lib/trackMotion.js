// Marker motion for the live track graphics.
//
// WHY THIS LIVES IN THE OVERLAY, given "the server calculates, overlays present":
// a marker has to move at 60fps and the feed publishes at about 1Hz, so no amount of
// server-side work can place it between ticks. The split kept here is that the SERVER
// publishes the parameters -- `derived.paceByPilot.estimateMs`, `derived.positionByPilot`'s
// lap starts and stale flag, and the source's `derived.markerTrailMs` -- and the overlay
// only evaluates them against the wall clock. No new statistic is derived here.
//
// It is a shared module rather than overlay-local code because the track bar, the lanes
// and the track map all move markers, and three copies of this would drift.
//
// The reasoning behind the motion is in docs/track-map-calculations.md, "Following the
// pilot, a little behind at the line", and "Timing points" for a track whose markers move
// sector by sector.

// Where the trail starts to build, as a fraction of the lap, and how far into the next lap
// it is paid back.
const TRAIL_BUILDS_FROM = 0.4;

// Past this fraction of the predicted lap, a lap the timing has not confirmed eases toward
// the line instead of running at pace, and never reaches it. The net is narrow because the
// prediction is centred: it only has to stop a marker crossing early, not absorb a slow lap.
const NET_FROM = 0.95;
const NET = 1 - NET_FROM; // also the ease's time constant, as a fraction of the lap

// Hard ceiling, because the maths alone is not enough. The ease approaches 1 but in float64
// it eventually IS 1, so a badly over-running pilot would park their marker precisely on
// the line -- the one thing the net exists to prevent.
const MAX_FRACTION = 0.999;

// How long a marker takes to make up most of a correction, by running a little faster or
// slower than its pilot's pace rather than jumping.
const CATCH_UP_MS = 6000;

// The least a marker moves toward a position the timing has confirmed, as a share of its
// pilot's pace: making up a correction must never look like crawling.
const MIN_CATCH_UP_PACE = 0.5;

// A drop bigger than this, in laps, is a new race rather than a correction.
const NEW_RACE_DROP = 0.5;

// Smooth 0..1 ramp with flat ends.
function smoothstep(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

// How much of the trail applies at a drawn position, 0..1: none until TRAIL_BUILDS_FROM of
// the lap, all of it at the line, then paid back over the start of the next lap. Lap 1 has
// nothing to pay back, so it runs with none until the trail starts to build.
function trailShare(position) {
  const into = position - Math.floor(position);
  if (into >= TRAIL_BUILDS_FROM) return smoothstep((into - TRAIL_BUILDS_FROM) / (1 - TRAIL_BUILDS_FROM));
  return position < 1 ? 0 : 1 - smoothstep(into / TRAIL_BUILDS_FROM);
}

// How far through a stretch whose end the timing has not confirmed, 0..MAX_FRACTION, `x` of
// the way through its predicted time: at pace, then easing into the net short of its end.
// `waiting` once the net has slowed it below half pace.
function intoStretch(x) {
  const fraction = x <= NET_FROM ? x : Math.min(MAX_FRACTION, 1 - NET * Math.exp(-(x - NET_FROM) / NET));
  return { fraction, waiting: x > NET_FROM + NET * Math.LN2 };
}

// Where the pilot was at `atMs`, in laps completed plus a fraction of the current one, and the
// `limit` it can't pass until the timing confirms another crossing.
//
// Up to their last confirmed crossing the lap time is known, so it is a steady pace between
// the two crossings either side. Past it, the predicted lap, with the net short of the line.
//
// Runs from `lapStartAtMs` and `previousLapStartAtMs`, never `segmentStartAtMs`: the fraction
// is of a whole lap, so its clock must not reset at a timing point (see
// `derived.positionByPilot` in docs/normalized-schema.md). With no estimate the marker holds
// at its last line rather than drift.
function aimByLaps(p, atMs) {
  const laps = Number.isFinite(p.completedLaps) ? p.completedLaps : 0;
  const end = p.finished && Number.isFinite(p.totalLaps) ? p.totalLaps : null;
  const at = { position: end ?? laps, confirmed: true, waiting: false, limit: end ?? laps + MAX_FRACTION };
  if (!Number.isFinite(p.lapStartAtMs) || !Number.isFinite(atMs)) return at;

  if (atMs <= p.lapStartAtMs) {
    const from = p.previousLapStartAtMs;
    if (laps === 0) return { ...at, position: 0 };
    if (!Number.isFinite(from) || p.lapStartAtMs <= from) return { ...at, position: laps };
    return { ...at, position: laps - 1 + Math.max(0, atMs - from) / (p.lapStartAtMs - from) };
  }
  if (end !== null || !Number.isFinite(p.estimateMs) || p.estimateMs <= 0) return at;

  const { fraction, waiting } = intoStretch((atMs - p.lapStartAtMs) / p.estimateMs);
  return { ...at, position: laps + fraction, confirmed: false, waiting };
}

// The same on a track whose markers move sector by sector: each sector is a stretch of its
// own, from the pilot's `recentCrossings` and their `sectorEstimatesMs`. `bounds` are where the
// timing points sit round the lap, as fractions of its distance: 0 for the line, then each
// one round the course in race order, then 1 for the line again. So a marker is corrected at every
// timing point, and only guesses as far as the next one.
function aimBySectors(p, atMs, bounds) {
  const end = p.finished && Number.isFinite(p.totalLaps) ? p.totalLaps : Infinity;
  const crossings = p.recentCrossings || [];
  const last = crossings[crossings.length - 1];
  if (!last || !Number.isFinite(atMs)) {
    const laps = Number.isFinite(end) ? end : p.completedLaps || 0;
    return { position: laps, confirmed: true, waiting: false, limit: laps };
  }
  const along = (crossing) => crossing.laps + bounds[crossing.point];
  // A pass over a timing point after the flag, on the way in to land, moves nobody.
  const capped = (aim) => ({ ...aim, position: Math.min(aim.position, end), limit: Math.min(aim.limit, end) });
  const span = bounds[last.point + 1] - bounds[last.point];
  const confirmed = { confirmed: true, waiting: false, limit: along(last) + span * MAX_FRACTION };

  const next = crossings.findIndex((crossing) => crossing.atMs > atMs);
  if (next === 0) return capped({ ...confirmed, position: along(crossings[0]) });
  if (next > 0) {
    const [from, to] = [crossings[next - 1], crossings[next]];
    const share = (atMs - from.atMs) / (to.atMs - from.atMs);
    return capped({ ...confirmed, position: along(from) + share * (along(to) - along(from)) });
  }
  const estimateMs = p.sectorEstimatesMs?.[last.point];
  if (along(last) >= end || !(estimateMs > 0)) return capped({ ...confirmed, position: along(last) });
  const { fraction, waiting } = intoStretch((atMs - last.atMs) / estimateMs);
  return capped({ ...confirmed, position: along(last) + fraction * span, confirmed: false, waiting });
}

// Where the pilot was at `atMs`: sector by sector when the track has `bounds`, else lap by lap.
function aimAt(p, atMs, bounds) {
  return bounds ? aimBySectors(p, atMs, bounds) : aimByLaps(p, atMs);
}

// One frame of a marker: from `was` (this function's last result for the pilot, or null on
// the first frame), `dtMs` ago, to where it is drawn at `nowMs`.
//
// The marker chases the pilot's position `trailMs` ago -- that trail growing over the second
// half of the lap -- at the speed that position moves, plus the gap to it over CATCH_UP_MS.
// So every correction is a gentle change of speed, never a jump, and since the trail gives
// the timing time to report a crossing, the marker usually reaches the line after the
// timing has confirmed it. It never crosses a line the timing has not.
//
// With `bounds` (aimBySectors) it moves sector by sector, and the trail is the whole `trailMs`
// all the way round: built up and paid back at every timing point, a few seconds apart, it
// would halve the marker's speed into each one and nearly double it out.
//
// `track` is how the track is timed: the source's `trailMs`, and the timing points' `bounds`
// (null to move lap by lap).
//
// Returns `{ position, trail, ghost }`: `position` in laps; `trail` to hand back next frame;
// `ghost` to draw it greyed -- stale, not away yet, or waiting at the line for the timing.
// Monotonic: a correction behind the marker holds it rather than reversing it, except a big
// drop, which is a new race. A pilot not away yet is pinned to the start.
export function stepMarker(was, p, nowMs, dtMs, { trailMs = 0, bounds = null } = {}) {
  if (p.awaitingStart) return { position: 0, trail: 0, ghost: true };

  const drawn = was && Number.isFinite(was.position) ? was : null;
  const fullTrail = trailMs > 0 ? trailMs : 0;
  const trail = bounds ? fullTrail : fullTrail * trailShare(drawn ? drawn.position : aimAt(p, nowMs).position);
  const aim = aimAt(p, nowMs - trail, bounds);
  const ghost = p.stale === true || aim.waiting;
  if (!drawn || drawn.position - aim.position > NEW_RACE_DROP) return { position: aim.position, trail, ghost };

  const dt = Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
  if (!dt) return { position: drawn.position, trail, ghost };

  // The aim's own speed, from where the same parameters put it last frame, so a crossing
  // confirmed between frames is caught up on rather than mistaken for speed.
  const pace = (aim.position - aimAt(p, nowMs - dt - drawn.trail, bounds).position) / dt;
  const gap = aim.position - drawn.position;
  let speed = Math.max(0, pace + gap / CATCH_UP_MS);
  if (aim.confirmed && gap > 0 && p.estimateMs > 0) speed = Math.max(speed, MIN_CATCH_UP_PACE / p.estimateMs);

  let position = drawn.position + speed * dt;
  if (gap > 0) position = Math.min(position, aim.position);
  position = Math.min(position, Math.max(drawn.position, aimAt(p, nowMs, bounds).limit));
  return { position, trail, ghost };
}

// Fraction across the whole bar, 0..1, for a position measured in laps.
//
// Clamped because a pilot may complete the distance while the feed still reports them
// mid-lap for a tick or two, and a marker sliding off the end of the bar looks broken.
export function barFraction(position, lapCount) {
  if (!Number.isFinite(lapCount) || lapCount <= 0) return 0;
  return Math.min(1, Math.max(0, position / lapCount));
}

// Fraction across a one-lap bar, 0..1: how far round their current lap a marker is drawn.
// A finished pilot stays at the far end rather than wrapping back to the start.
export function lapFraction(position, finished) {
  if (finished) return 1;
  if (!Number.isFinite(position) || position <= 0) return 0;
  return position - Math.floor(position);
}
