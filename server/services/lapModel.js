// The canonical shape of a lap, and the structures derived directly from it.
//
// Four places used to assemble their own `lapsByPilot` from four different inputs --
// an outside feed's mapper, the mock adapter, the adjusted-totals path in `index.js` and
// the event-wide standings query -- in three different shapes. Every new derived
// value then had to be wired into whichever of them its consumer happened to reach,
// which is how the mock ended up silently publishing none of the `derived.*` bests
// for a long time. This module owns the shape so there is one answer.
//
// Nothing here is scoring maths; that lives in `raceDeltas.js`. This is the layer
// underneath it: turning laps into the per-pilot and per-crossing structures the
// scoring maths and the live graphics both consume.

// A lap, as every source must present it once mapped.
//
// `idx` is the lap number (1-based) and is what "consecutive" is judged on. Laps read back from the
// database carry `lapNumber` instead; `lapNumberOf()` in raceDeltas.js accepts either. A lap
// carries NO wall-clock time: no source gives one, and the column that used to imply otherwise was
// dropped in migration 35. Use crossings (below) for timing, and docs/normalized-schema.md,
// "Sources and the race frame" for what a feed anchors a race with.
//
// @typedef {{
//   pilotId: string,
//   idx: number,
//   lapTimeMs: number|null,
//   valid: boolean,
//   flags: any,
//   sectors: Array<{ idx: number, lapIdx: number, sectorTimeMs: number|null,
//                    intoLapMs: number|null, sectorNumber: number }>,
//   speedTraps: Array<object>,
//   pitStops: Array<object>,
// }} Lap

// Group a flat lap list into `{ [pilotId]: Lap[] }`, each list ordered by lap number.
//
// Laps with no usable pilot id are dropped rather than bucketed under "undefined",
// which is how they used to reach the overlays as a ghost tile. Ordering is by `idx`
// (falling back to `lapNumber`), because array order is not guaranteed by every source
// and `bestConsecutive()` depends on adjacency by number.
function groupLapsByPilot(laps) {
  const byPilot = {};
  (laps || []).forEach((lap) => {
    const pilotId = lap?.pilotId != null ? String(lap.pilotId) : null;
    if (!pilotId) return;
    if (!byPilot[pilotId]) byPilot[pilotId] = [];
    byPilot[pilotId].push(lap);
  });
  Object.values(byPilot).forEach((list) => {
    list.sort((a, b) => lapOrder(a) - lapOrder(b));
  });
  return byPilot;
}

// Sort key for a lap. Mirrors `lapNumberOf()` in raceDeltas.js, but falls back to 0
// rather than null so unnumbered laps keep their arrival order instead of jumping.
function lapOrder(lap) {
  const n = lap?.idx ?? lap?.lapNumber;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// How near their lap a lap's splits must sum to have reached the line: a timing system's splits
// are to the ms, and a missed final split leaves them seconds short.
const LINE_MS = 1;

// Every timing boundary a pilot has crossed, as cumulative race time.
//
// This is the primitive the live track graphics run on, and the figure race gaps are
// measured at. No source gives us a real per-crossing wall-clock time (see the Lap
// typedef above), so it is summed from lap and sector durations.
//
// Whether these sums are a SHARED clock between pilots depends on the format:
//
//   heads_up -- yes. Lap 1 runs from the common tone, holeshot included, so every
//     pilot's total is measured from the same instant and the gaps are comparable.
//     Verified across the bracket captures: anchoring to `Race.StartDateTimeUTC` and
//     adding lap times lands ~2.7s before the frame that reported the lap, and the
//     figure is the same for lap 1 as for later laps. Were the holeshot excluded from
//     lap 1 the shortfall would be several seconds larger, and cumulative. The Dec 2025
//     team relay captures (a team per driver row) agree: lap 1 lands 1.6-2.6s before its
//     frame, like the laps after it.
//   lap_only -- no. Each pilot's lap 1 begins at their OWN first crossing, whenever
//     they chose to start a run, so two totals are two stopwatches started seconds to
//     minutes apart (68s to 216s across the 2026-08-30 qualifying captures; published
//     per pilot as `positionByPilot.startedAtMs`). Qualifying is not head-to-head, so
//     this is the right answer rather than a defect -- but do not read a qualifying
//     gap as a distance between two pilots on track.
//
// The holeshot itself is not available in either format: heads_up folds it into lap 1
// and publishes no per-pilot start, and lap_only's per-pilot start IS the first
// crossing. Splitting lap 1 apart would be an estimate, not a measurement.
//
// The paragraph below is about lap_only, where the problem above is real:
//
// Offsetting each pilot to put them on one clock was tried and REVERTED: measured
// against the feed's own `TimeBehindLeaderOverall` it made the mean error worse
// (5.2s -> 7.2s) and produced 144 negative leader gaps where there had been none. The
// feed's own ordering could not be reproduced from the lap data either -- it ranked a
// pilot on 3 laps ahead of two on 4 -- so that feed's gap and position convention is
// not known well enough to correct toward. Establish that convention before trying
// again; do not assume wall clock is what it reports.
// Sector times within a lap sum to the lap time, so the final sector of a lap is also
// that lap's finish boundary and must not be pushed twice. It is crossed at the lap's own
// time: the splits can sum a float step past it (seconds to ms and back, or a source's
// rounding), which read as a split into the next lap and moved a pilot up a place. Splits
// summing to within LINE_MS of the lap reach the line; short of it, the final split was
// missed. A lap with no sector data contributes a single boundary at the lap line.
//
// A split missed on our own timers leaves the sectors either side of it with no time, and
// `intoLapMs` then says how far into the lap the later ones ended, which no sum can.
//
// Returns three parallel arrays rather than an array of objects: this is rebuilt for
// every pilot on every tick and never leaves the server, so the allocation-free form
// is worth the small readability cost. `times[i]`, `lapOf[i]` and `sectorOf[i]`
// always describe the same crossing. `sectorOf` is null for a lap-line-only crossing
// on a track with no sector timing.
// Also returns `completedMs` and `completedLaps`, both accumulated in the same walk:
// the total time of the pilot's COMPLETED laps (the race-relative instant their current
// lap began) and how many of them there were.
//
// They are returned together on purpose. A marker's position is `completedLaps` plus a
// fraction measured from `completedMs`, so if those two come from different sources they
// can disagree for a tick -- the lap count not yet incremented while the time anchor has
// already jumped to the new lap -- and the predicted position collapses for exactly one
// frame. Taking both from one pass makes that impossible.
//
// `lapLineMs` is the lap-line crossings alone, one per completed lap. `times` can lack
// one: a lap with splits contributes no separate lap-line entry, so a missed final split
// leaves that lap's line out. Anything ordering pilots by laps completed reads this.
function buildCrossings(lapsForPilot) {
  const times = [];
  const lapOf = [];
  const sectorOf = [];
  const lapLineMs = [];
  let base = 0;
  let completedLaps = 0;

  (lapsForPilot || []).forEach((lap) => {
    const lapIdx = lapOrder(lap) || null;
    const sectors = Array.isArray(lap?.sectors) ? lap.sectors : [];
    let cumulative = 0;
    let pushed = 0;

    sectors.forEach((sector) => {
      if (Number.isFinite(sector?.intoLapMs)) cumulative = sector.intoLapMs;
      else if (Number.isFinite(sector?.sectorTimeMs)) cumulative += sector.sectorTimeMs;
      else return;
      times.push(base + cumulative);
      lapOf.push(lapIdx);
      sectorOf.push(sector.idx ?? sector.sectorNumber ?? pushed + 1);
      pushed += 1;
    });

    if (Number.isFinite(lap?.lapTimeMs)) {
      if (!pushed) {
        times.push(base + lap.lapTimeMs);
        lapOf.push(lapIdx);
        sectorOf.push(null);
      } else if (Math.abs(cumulative - lap.lapTimeMs) < LINE_MS) {
        times[times.length - 1] = base + lap.lapTimeMs; // the final sector ends at the line
      }
      base += lap.lapTimeMs;
      lapLineMs.push(base);
      completedLaps += 1;
    }
  });

  return { times, lapOf, sectorOf, lapLineMs, completedMs: base, completedLaps };
}

// `buildCrossings` for a whole field, keyed by pilot id.
function buildCrossingsByPilot(lapsByPilot) {
  const byPilot = {};
  Object.keys(lapsByPilot || {}).forEach((pilotId) => {
    byPilot[String(pilotId)] = buildCrossings(lapsByPilot[pilotId]);
  });
  return byPilot;
}

// The splits among a pilot's crossings, as { laps, sector, ms }: those that aren't also a lap
// line, with the laps completed before each. `laps` is counted off the lap lines, as a judged
// race's crossings have the laps that don't count taken out.
function splitsAmong({ times, sectorOf, lapLineMs }) {
  const lines = new Set(lapLineMs);
  return times
    .map((ms, i) => ({ ms, sector: sectorOf[i], laps: lapLineMs.filter((line) => line < ms).length }))
    .filter(({ ms, sector }) => sector !== null && !lines.has(ms));
}

// Each pilot's crossing times by timing point, in the shape `computeRaceGaps()` takes: the same
// place in two pilots' lists is the same timing point, and a point a pilot has no time at is null.
// By the order they came, one missed split would set every later gap against the wrong point.
function crossingTimesByPilot(crossingsByPilot) {
  const splitsByPilot = Object.fromEntries(Object.entries(crossingsByPilot || {}).map(([pilotId, crossings]) => [pilotId, splitsAmong(crossings)]));
  const pointsPerLap = 1 + Math.max(0, ...Object.values(splitsByPilot).flatMap((splits) => splits.map((split) => split.sector)));
  return Object.fromEntries(
    Object.entries(splitsByPilot).map(([pilotId, splits]) => {
      const at = new Map(splits.map(({ laps, sector, ms }) => [laps * pointsPerLap + sector - 1, ms]));
      crossingsByPilot[pilotId].lapLineMs.forEach((ms, i) => at.set((i + 1) * pointsPerLap - 1, ms));
      return [pilotId, Array.from({ length: Math.max(-1, ...at.keys()) + 1 }, (_, i) => at.get(i) ?? null)];
    })
  );
}

module.exports = {
  buildCrossings,
  buildCrossingsByPilot,
  crossingTimesByPilot,
  groupLapsByPilot,
};
