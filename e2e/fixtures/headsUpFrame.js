// A feed frame for a heads-up race, for the gap graph: real lap times from two captured races,
// run through the server's own crossings, pace and gap functions, so the graph is fed exactly
// what the server would publish for them.
const { buildCrossingsByPilot } = require("../../server/services/lapModel");
const {
  computeDisplayOrder,
  computeGapHistory,
  computePaceByPilot,
  resolveDisplayDistance,
  resolveTrackAxis,
} = require("../../server/services/raceDeltas");
const { colorForFrequency } = require("../../server/services/channelColor");

// Lap times in seconds, as the feed reported them, on Raceband 2, 4, 5 and 6.
const RACES = {
  // MultiGP Dr Ox, 30 Aug 2026, Bracket (Winners) 3-1, 3 laps: a close fight for the lead,
  // one pilot out after a lap, and one who crashed and finished well over a lap down.
  bracket: {
    information: "Bracket (Winners) 3-1",
    raceDistance: 3,
    entrants: [
      ["KING ROBBO", [22.4, 20.2, 20.3]],
      ["NINE_LIVES", [23.0, 21.1, 24.7]],
      ["FPV_MIKEY", [65.4, 32.6, 52.9]],
      ["THECOOK", [27.9]],
    ],
  },
  // GOTF team relay, 22 Dec 2025, Bracket (Winners) 2-1: four teams, ~50 laps, every pilot
  // swap a slow lap through the pits.
  relay: {
    information: "Bracket (Winners) 2-1",
    raceDistance: null,
    entrants: [
      ["Team Tempest", [27.7, 21.8, 21.7, 21.1, 21.2, 21.0, 21.6, 43.8, 20.7, 20.5, 21.4, 20.9, 19.5, 19.4, 18.9, 19.4, 41.9, 20.0, 20.0, 19.0, 19.0, 19.1, 19.8, 19.7, 20.8, 57.6, 22.4, 22.8, 24.3, 24.2, 23.2, 22.8, 22.1, 22.8, 22.6, 22.2, 22.0, 22.3, 42.8, 23.0, 22.2, 21.4, 76.2, 21.6, 22.0, 21.8, 20.4, 20.2, 39.6, 41.2, 19.0, 17.9]],
      ["Apex Drone League", [25.6, 22.3, 21.8, 21.5, 20.7, 21.7, 21.7, 22.0, 21.4, 21.4, 20.3, 21.4, 50.1, 20.7, 21.5, 21.4, 55.1, 22.1, 21.9, 21.6, 21.3, 21.0, 20.7, 20.9, 20.7, 20.5, 81.1, 23.6, 21.7, 21.7, 22.0, 22.0, 21.2, 21.6, 21.1, 21.4, 21.1, 21.0, 20.7, 21.2, 22.0, 52.8, 23.2, 22.5, 21.8, 21.7, 21.8, 23.1, 59.0, 20.4, 37.6, 29.3]],
      ["Rotor Racing One", [23.5, 19.7, 20.0, 19.8, 19.7, 19.5, 19.6, 19.3, 19.8, 19.9, 20.8, 20.7, 40.2, 19.0, 19.2, 19.6, 18.3, 18.8, 19.4, 20.0, 19.7, 19.8, 19.8, 20.2, 21.3, 101.8, 20.9, 36.7, 21.4, 21.3, 20.9, 20.7, 21.4, 21.2, 21.3, 20.7, 21.3, 21.3, 21.5, 21.3, 21.4, 43.3, 22.3, 22.5, 22.6, 22.3, 47.2, 22.6, 22.5, 22.4, 22.1]],
      ["Team QRX", [22.5, 19.8, 19.6, 19.9, 19.9, 19.5, 19.4, 19.3, 19.7, 20.0, 20.0, 19.2, 46.8, 20.4, 20.2, 19.2, 19.1, 19.2, 19.4, 20.8, 20.0, 19.6, 20.0, 19.8, 19.4, 62.3, 19.4, 19.6, 20.4, 20.0, 22.6, 23.3, 20.0, 19.9, 20.1, 22.2, 21.7, 22.1, 46.3, 20.1, 19.6, 19.7, 21.1, 21.1, 21.3, 23.9, 20.5, 20.6, 21.0, 20.8]],
    ],
  },
};

const FREQUENCIES = [5695, 5769, 5806, 5843];

// Each lap's share of its time spent in each sector, for a race given sector timing. Made up:
// no capture has sector timing.
const SECTOR_SHARES = [0.3, 0.35, 0.35];

// One entrant's laps as the race stood `atMs` after the tone: the laps finished by then, and
// with sectors, the sector timers of the lap in progress already passed.
function lapsAt(seconds, atMs, sectors) {
  const laps = [];
  let elapsed = 0;
  for (const [i, s] of seconds.entries()) {
    const ms = Math.round(s * 1000);
    const done = elapsed + ms <= atMs;
    const passed = [];
    let into = 0;
    for (const [idx, share] of (sectors ? SECTOR_SHARES : []).entries()) {
      const split = Math.round(ms * share);
      into += split;
      if (!done && elapsed + into > atMs) break;
      passed.push({ idx: idx + 1, sectorTimeMs: split });
    }
    if (!done && !passed.length) break;
    laps.push({ idx: i + 1, lapTimeMs: done ? ms : null, sectors: passed });
    if (!done) break;
    elapsed += ms;
  }
  return laps;
}

// A heads-up frame for `race` ("bracket" or "relay") as it stood `atMs` after the tone (the
// whole race by default), with or without sector timing.
function buildHeadsUpFrame({ race = "bracket", atMs = Infinity, sectors = false } = {}) {
  const { information, raceDistance, entrants } = RACES[race];
  const pilots = entrants.map(([name], idx) => ({
    id: String(idx + 1),
    name,
    nickname: name,
    videoFrequency: FREQUENCIES[idx],
    teamColor: null,
    color: colorForFrequency(FREQUENCIES[idx]),
    display: {},
  }));
  const lapsByPilot = Object.fromEntries(entrants.map(([, seconds], idx) => [String(idx + 1), lapsAt(seconds, atMs, sectors)]));
  const crossingsByPilot = buildCrossingsByPilot(lapsByPilot);
  const timed = (laps) => laps.filter((lap) => lap.lapTimeMs !== null).map((lap) => lap.lapTimeMs);
  const paceByPilot = computePaceByPilot({
    pilotIds: pilots.map((p) => p.id),
    raceLapsByPilot: lapsByPilot,
  });
  const gapHistory = computeGapHistory({
    crossingsByPilot,
    startType: "heads_up",
    sectorCount: sectors ? SECTOR_SHARES.length : 0,
    paceByPilot,
  });
  const leaderLaps = Math.max(...Object.values(lapsByPilot).map((laps) => timed(laps).length));
  const trackLaps = resolveDisplayDistance({ raceDistance, scoringLaps: 3, leaderLaps });

  return {
    normalized: {
      pilots,
      event: { name: "Regional Qualifier", organiser: null, location: null, judgingEnabled: false },
      session: {
        rankingMode: "race_result",
        startType: "heads_up",
        raceDistance,
        distanceOpen: raceDistance === null,
        lapCount: raceDistance,
        trackLaps,
        trackAxis: resolveTrackAxis(trackLaps),
        information,
        inProgress: atMs !== Infinity,
        finished: atMs === Infinity,
      },
      derived: { displayOrder: computeDisplayOrder(pilots), gapHistory },
      raceFlags: { state: atMs === Infinity ? "finished" : "racing" },
    },
    status: { ageMs: 0 },
    stats: null,
  };
}

module.exports = { buildHeadsUpFrame };
