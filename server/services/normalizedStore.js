const { EventEmitter } = require("events");

const defaultState = {
  source: { id: null, type: null },
  status: { state: "idle", lastUpdateMs: null, lastError: null },
  clock: { now: Date.now(), latencyMs: null },
  capabilities: {
    laps: false,
    rounds: false,
    teams: false,
    channels: false,
    judging: false,
  },
  event: { judgingEnabled: false, name: null, organiser: null, location: null, track: null, logo: null, sponsors: [], sceneImage: null, hasFormat: false, id: null, overlayTheme: "default", overlayThemeValues: {} },
  pilots: [],
  session: { id: null, dbId: null, heatDbId: null, sessionName: null, raceType: "individual", rankingMode: "consecutive", startType: "lap_only", scoringLaps: 3, raceDistance: null, distanceOpen: true, judging: "off", trackLaps: 3, trackAxis: "race", inProgress: false, finished: false, lapCount: null, scoringProblems: [] },
  laps: [],
  lastLapsByPilot: {},
  totalsByPilot: {},
  standings: {
    eventId: null,
    sessionId: null,
    rankingMode: "consecutive",
    startType: "lap_only",
    scoringLaps: 3,
    raceDistance: null,
    distanceOpen: true,
    pilots: [],
    totalsByPilot: {},
    lastLapsByPilot: {},
  },
  derived: {
    displayOrder: [],
    hasProgressByPilot: {},
    gapsByPilot: {},
    pilotBestConsecutive: {},
    eventBest: { lapMs: null, consecMs: null },
    eventRecords: { fastestLap: null, fastestConsec: null },
    sectorRecords: { sectors: [], idealLap: null },
    battles: [],
    pilotBest: {},
    pilotDelta: {},
    pilotFlags: {},
    sectorBoard: { sectorCount: 0, countKnown: false, byPilot: {} },
    sectorTiming: { sectors: 0, timingPoints: 0, inUse: false },
    lapProgressByPilot: {},
    // The lead lap's counter; null with no race.
    raceLap: null,
    paceByPilot: {},
    positionByPilot: {},
    // Set by each timing source; none until one is running.
    markerTrailMs: 0,
    totalRaceTimeByPilot: {},
    // Null outside a heads-up race.
    gapHistory: null,
    finishByPilot: {},
    // A judged race's adjustments to each penalised pilot's figures (judgedScoring.js).
    adjustmentsByPilot: {},
    nextHeat: null,
    throughGap: null,
    lastRace: null,
    liveBoard: null,
    boards: {},
    brackets: [],
    teamBoards: {},
    categories: [],
    seeding: [],
    // The commentary log's latest lines, newest first (services/commentary).
    commentary: { lines: [] },
    // Pilots with a flag waiting on the head judge in the race being judged, by id.
    underReview: [],
  },
  raceFlags: { state: "idle" },
  announcements: [],
  meta: {},
};

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Dotted paths whose value is a complete snapshot of the current race, not a patch
// to layer onto what came before. These are REPLACED wholesale when a patch contains
// them, instead of being merged key-by-key.
//
// Why this exists: producers rebuild these maps from scratch every tick, so an entry
// they no longer emit means "this no longer applies". Merging turns that into "keep
// the old value", which strands data from a previous heat:
//   - a pilot who is not in the new heat keeps their totals and stays on the overlays
//     as a ghost tile (pilot-grid unions totalsByPilot's keys with the pilot list);
//   - worse, a pilot who advances INTO the new heat (knockout brackets) silently
//     inherits their previous heat's bests and deltas. Before flying a lap they show
//     a 1-lap delta of 0.000 in the event-best tone, and a sector band from the old
//     heat, because `lastLapsByPilot` is only emitted `if (last)`.
// Both only show when a feed crosses a heat boundary.
//
// Only these leaf paths are replaced; every container above them still merges, so the
// partial patches elsewhere in the app (judging queue sync, capability flags) keep
// working. Add a path here only when its producer rebuilds the whole value each time.
const SNAPSHOT_PATHS = new Set([
  // The event's picked theme values, saved whole. Merged, a pick reset on the Colours view
  // would stay on every overlay.
  "event.overlayThemeValues",
  "totalsByPilot",
  "lastLapsByPilot",
  "standings.totalsByPilot",
  "standings.lastLapsByPilot",
  "derived.hasProgressByPilot",
  "derived.gapsByPilot",
  "derived.pilotBestConsecutive",
  "derived.pilotBest",
  "derived.pilotDelta",
  // The boards, rebuilt whole every tick with their rows, pace groups and consistency line.
  // Merged, a board dropped from the format would stay on air, and a board's rows would
  // keep a pilot who has left it.
  "derived.liveBoard",
  "derived.boards",
  "derived.brackets",
  "derived.teamBoards",
  "derived.seeding",
  // Replaced whole from the log each time.
  "derived.commentary",
  "derived.pilotFlags",
  "derived.calloutsByPilot",
  "derived.sectorBoard",
  "derived.lapProgressByPilot",
  // Both are full snapshots of the current race. Merging would leave a pilot who is
  // not in the new heat holding a stale marker position, and a pilot advancing into
  // it (knockout brackets) inheriting the previous heat's estimate before flying.
  "derived.paceByPilot",
  "derived.positionByPilot",
  // Full snapshot of the current heat's total race times (heads-up); a merge would keep
  // a pilot who dropped out of the new heat.
  "derived.totalRaceTimeByPilot",
  // The same for the gap graph's gaps: merged, a pilot who dropped out would keep their line.
  "derived.gapHistory",
  // Merged, the last heat's "Finished" panels would stay up on the next heat's tiles.
  "derived.finishByPilot",
  // Merged, a withdrawn penalty would stay on its pilot.
  "derived.adjustmentsByPilot",
  "derived.eventBest",
  // Rebuilt whole every tick alongside the benchmark they attribute. Merging would leave
  // the previous holder's lap breakdown behind a new holder's name the moment the new
  // record came from a source that publishes no lap list.
  "derived.eventRecords",
  // The same for sectors: a merged row array would keep a holder whose record has gone.
  "derived.sectorRecords",
  // A full snapshot of the current race's position fights. An array merged by index would
  // leave a battle for a place nobody is contesting any more, between two pilots who are
  // no longer in the heat.
  "derived.battles",
  // The next heat off the operator's draw, rebuilt whole each time and legitimately NULL --
  // no draw for this session, or a non-wrapping one that has run out. Merging would leave
  // the last answer on screen after it stopped being true, which is the one failure this
  // graphic must not have: it would put six wrong faces up during a staging gap.
  "derived.nextHeat",
  // Rebuilt whole every frame and null with no cut; merged, a pilot who moved up would keep a gap.
  "derived.throughGap",
  // The last finished heat, rebuilt whole by every producer. Merged, a field left out for one
  // heat would keep the previous heat's value.
  "derived.lastRace",
  // Race control's status for the race bar, rebuilt whole on every change. Merged, the race
  // staged before would stay on the bar once nothing is staged, and an attempt's end on the next.
  "raceControl",
]);

// Shallow-merge primitives/arrays; recursively merge plain objects; replace outright
// anything listed in SNAPSHOT_PATHS. `path` tracks position in the tree so the same
// key name can merge in one place and replace in another.
function mergeState(target, patch, path = "") {
  const next = { ...target };
  for (const [key, value] of Object.entries(patch || {})) {
    const keyPath = path ? `${path}.${key}` : key;
    if (SNAPSHOT_PATHS.has(keyPath)) {
      next[key] = value;
    } else if (isPlainObject(value) && isPlainObject(next[key])) {
      next[key] = mergeState(next[key], value, keyPath);
    } else {
      next[key] = value;
    }
  }
  return next;
}

function createStore(initialState = defaultState) {
  let state = cloneState(initialState);
  const emitter = new EventEmitter();
  let notifying = false;
  let changedDuringRound = false;

  // Tells every listener about the state, one round at a time. A change a listener makes is
  // applied at once but announced when the round in progress ends, so no listener is handed
  // an older state after a newer one; the changes made in one round share the next.
  function emit() {
    if (notifying) {
      changedDuringRound = true;
      return;
    }
    notifying = true;
    try {
      do {
        changedDuringRound = false;
        emitter.emit("change", state);
      } while (changedDuringRound);
    } finally {
      notifying = false;
    }
  }

  function getState() {
    return state;
  }

  // Merges each patch in turn, then tells listeners once, so parts built separately (the
  // database republish) reach them together rather than half applied.
  function setState(...patches) {
    state = patches.reduce((next, patch) => mergeState(next, patch), state);
    emit();
    return state;
  }

  function setStatus(statusPatch) {
    const now = Date.now();
    state = mergeState(state, {
      clock: { now },
      status: { ...state.status, ...statusPatch },
    });
    emit();
    return state;
  }

  // Back to the initial state with each patch merged in, as one change: a listener never
  // sees the store empty between the wipe and what is put back.
  function reset(...patches) {
    state = patches.reduce((next, patch) => mergeState(next, patch), cloneState(initialState));
    emit();
    return state;
  }

  function subscribe(cb) {
    emitter.on("change", cb);
    return () => emitter.off("change", cb);
  }

  return {
    getState,
    setState,
    setStatus,
    reset,
    subscribe,
  };
}

module.exports = {
  createStore,
  defaultState,
};
