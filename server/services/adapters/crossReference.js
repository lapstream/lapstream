const { lapsFlown } = require("../raceIngest");

// The race a frame belongs to, as far as pilot matching is concerned; null when the source
// numbers neither its round nor the race.
function buildSyncKey(raceFrame) {
  const { round = null, heat = null } = raceFrame?.race?.ref || {};
  if (round === null && heat === null) return null;
  return `${round ?? ""}-${heat ?? ""}`;
}

// Whether a frame's race is being recorded: while racing, once laps are flown, and at the finish
// (`finishing`), which needs the race's heat and slot whatever the frame shows.
const isRecording = (raceFrame, finishing) => finishing || raceFrame.race.state === "racing" || lapsFlown(raceFrame.entrants);

// An entrant with our pilot id. The source's own id stays only on an entrant nobody matched,
// whom the figures still name by it.
function withPilot(entrant, pilotId) {
  if (pilotId == null) return { ...entrant, pilotId: null };
  const { ref, ...rest } = entrant;
  return { ...rest, pilotId };
}

// Our pilots among a race's entrants, by id.
const pilotsIn = (entrants) => entrants.filter((entrant) => entrant.pilotId != null).map((entrant) => entrant.pilotId);

// Delegated timing (docs/design/timing-paths.md): what a race system's
// frame means in our terms, as a resolved race. Every step is an inference from the source's own
// names and numbers: entrants matched to our pilots by callsign or an alias settled by hand, the
// race found among our heats by its start and its round and heat numbers, a green flag read as a
// fresh start, a false start or a restart, and at the finish the slot it fills, from the pilots
// who flew it. Our own race control knows all of these and never comes here. One per adapter: it
// holds the last match and flag across frames.
function createCrossReference({ raceStore }) {
  let lastSyncKey = null;
  let pilotMap = null;
  let lastState = null;

  // Our pilot id for each entrant. Matched when the race changes, and again on every frame that
  // records, so an alias settled during a race counts from the next frame. The map survives a
  // stop: it is keyed by the race.
  function matchPilots(raceFrame, recording) {
    const syncKey = buildSyncKey(raceFrame);
    if (recording || (syncKey && syncKey !== lastSyncKey)) {
      pilotMap = raceStore.syncLivePilots(raceFrame) || pilotMap;
      if (syncKey) lastSyncKey = syncKey;
    }
    return (entrant) => pilotMap?.get(Number(entrant.ref))?.id ?? null;
  }

  // The heat this frame is a run of, or null for a frame that records nothing (staging, idle).
  // A green flag's leading edge starts a run: one that already has laps is us joining a race
  // part way through (a restart of the server), not a new start -- see startHeatRun in
  // raceStore/heats.js.
  function resolveHeat(raceFrame, recording, pilotIds) {
    const state = raceFrame.race.state;
    if (state === "racing" && lastState !== "racing") {
      raceStore.startHeatRun(raceFrame.race, { inProgress: lapsFlown(raceFrame.entrants), pilotIds });
    }
    lastState = state;
    return recording ? raceStore.resolveHeatForLive(raceFrame.race, { pilotIds }) : null;
  }

  // The slot a finished race fills (raceStore.slotForFeedRace), from the pilots who flew it, as
  // the live race was placed. Never lets the format stop the race being recorded: a race that
  // fills no slot shows in the format's checks, for the operator to place by hand.
  function slotOf(heat, entrants) {
    try {
      return raceStore.slotForFeedRace(heat, pilotsIn(entrants));
    } catch (error) {
      console.warn("[format] could not find the race's slot:", error.message);
      return null;
    }
  }

  // A frame as a resolved race, or null for none. `finishing` is the finish being recorded,
  // which needs the race's heat and slot whatever the frame shows.
  function resolve(raceFrame, { finishing = false } = {}) {
    if (!raceFrame) {
      lastState = "idle";
      return null;
    }
    const recording = isRecording(raceFrame, finishing);
    const pilotIdOf = matchPilots(raceFrame, recording);
    const entrants = raceFrame.entrants.map((entrant) => withPilot(entrant, pilotIdOf(entrant)));
    const heat = resolveHeat(raceFrame, recording, pilotsIn(entrants));
    const { ref, ...race } = raceFrame.race;
    return {
      source: raceFrame.source,
      race: {
        ...race,
        roundNumber: ref.round ?? null,
        heatInRound: ref.heat ?? null,
        heatId: heat?.id ?? null,
        sessionId: heat?.sessionId ?? null,
        slotKey: finishing && heat ? slotOf(heat, entrants) : null,
      },
      entrants,
    };
  }

  // The source stopped: the next green flag is a fresh edge.
  function stop() {
    lastState = null;
  }

  return { resolve, stop };
}

module.exports = { createCrossReference, isRecording };
