// A stand-in raceStore for the mock adapter's tests, so they touch no database: the calls the
// mock and the frame ingest it hands its frames to make, answered from `store`, which each test
// sets up (mockAdapter.test.js). raceStoreSurface.test.js checks the real store has every one.
// `progress` and `finishes` hold the resolved races recorded: matched entrants carry `pilotId`.
//
// `store.lineups` are the races the running order offers, in order: the next race is the one
// after the races finished so far. A race's heat is found by its number, and is a new run once
// the last has finished, as the feed's is.

// The next race as the store's getNextHeat answers it, or null once the line-ups run out.
function nextHeat(store) {
  const n = store.finishes.length;
  const pilots = store.lineups[n];
  if (!pilots) return null;
  return {
    slot: `group:${n + 1}:0`,
    name: `R1 H${n + 1}`,
    fullName: `Round 1, Heat ${n + 1}`,
    nameInRound: `Heat ${n + 1}`,
    roundNumber: 1,
    heatInRound: n + 1,
    pilots: pilots.map((id) => ({ id, pilotId: id })),
  };
}

// The stub, over `store`: `{ activeEvent, sessionId, pilots, standings, boardInputs,
// timingPoints, lineups, heats, progress, finishes }`. `standings` serve as the race's rules too.
function createRaceStoreStub(store) {
  const heatOf = (race) => store.heats.findLast((heat) => heat.roundNumber === race.ref.round && heat.heatInRound === race.ref.heat) || null;
  const standings = () => ({ eventId: store.activeEvent?.id ?? null, ...store.standings });
  return {
    getActiveEvent: () => store.activeEvent,
    resolveActiveSessionId: () => store.sessionId,
    getSession: (id) => (id ? { id, eventId: store.activeEvent?.id ?? null } : null),
    getActiveSession: () => (store.sessionId ? { id: store.sessionId } : null),
    activeSessionIds: () => (store.sessionId ? [store.sessionId] : []),
    sessionForFeedRace: () => store.sessionId,
    getEvent: () => store.activeEvent,
    getNextHeat: () => nextHeat(store),
    getPilot: (id) => store.pilots[id] || null,
    resolveSessionFormat: standings,
    getStandings: standings,
    getBoardInputs: () => store.boardInputs,
    timingPointIds: () => store.timingPoints,
    getMovementHeatId: (heatId) => heatId,
    listPenalties: () => [],
    getLastRaceRecap: () => ({ heatId: store.finishes.at(-1)?.heat.id ?? null }),
    // By callsign, as the real store matches a timing system's entrants.
    syncLivePilots: (frame) =>
      new Map(
        frame.entrants.flatMap((entrant) => {
          const pilot = Object.values(store.pilots).find((p) => p.nickname === entrant.callsign);
          return pilot ? [[Number(entrant.ref), pilot]] : [];
        })
      ),
    startHeatRun: (race) => {
      const latest = heatOf(race);
      if (latest && !latest.finishedAt) return latest;
      const heat = { id: 1000 + store.heats.length, sessionId: store.sessionId, roundNumber: race.ref.round, heatInRound: race.ref.heat, label: race.label, finishedAt: null };
      store.heats.push(heat);
      return heat;
    },
    resolveHeatForLive: heatOf,
    // The format isn't modelled here: a finished race fills no slot.
    slotForFeedRace: () => null,
    recordRaceProgress: (race) => {
      if (race.race.heatId) store.progress.push({ heatId: race.race.heatId, state: race.race.state, entrants: race.entrants });
    },
    recordRaceFinish: (race) => {
      const heat = store.heats.find((h) => h.id === race.race.heatId);
      heat.finishedAt = Date.now();
      store.finishes.push({ heat, entrants: race.entrants });
      return heat;
    },
  };
}

module.exports = { createRaceStoreStub };
