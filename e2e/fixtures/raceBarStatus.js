// Race control's status for the race bar, as raceControlSource.js publishes it (`raceControl` on
// the feed): a race staged with three pilots, nothing to look at, and a virtual LapRF whose
// records are arriving. `fields` replace any of it.
const SEATS = [
  { pilotId: 100, timerSlot: 1, frequencyMhz: 5658, callsign: "KPV", name: "KPV" },
  { pilotId: 101, timerSlot: 2, frequencyMhz: 5695, callsign: "Vortex", name: "Vortex" },
  { pilotId: 102, timerSlot: 3, frequencyMhz: 5732, callsign: "Ghost", name: "Ghost" },
];

// The timer as the pill shows it (timerHealth.js), for `seats`' timer slots, heard just now.
function timerStatus(seats = SEATS, fields = {}) {
  const now = Date.now();
  return {
    key: "virtual",
    name: "Virtual LapRF",
    level: "live",
    lastHeardAtMs: now,
    connected: true,
    failure: null,
    firmware: "6.0.0.1",
    switchedOnAtMs: now - 38 * 60_000,
    lastClockAtMs: now - 4000,
    clockDrift: { ms: 14, overMs: 10 * 60_000 },
    missing: 0,
    stoppedTiming: false,
    setupProblems: [],
    passings: 0,
    timerSlots: seats.map(({ timerSlot, frequencyMhz }) => ({ timerSlot, frequencyMhz, background: 900, threshold: 800 })),
    ...fields,
  };
}

// Split timer `split` as the panel shows it (splitTimers.js), heard just now.
const splitStatus = (split, fields = {}) => ({ ...timerStatus(), key: `virtual ${split + 1}`, name: `Virtual LapRF ${split + 1}`, split, stopped: false, pilotsWithoutTimes: [], ...fields });

function controlStatus(fields = {}) {
  return {
    state: "staged",
    attempt: 1,
    toneAtMs: null,
    ended: null,
    finaliseFromMs: null,
    lapsMayBeMissing: false,
    heatId: null,
    race: { slotKey: "group:1:0", name: "R2 H3", roundNumber: 2, rulesNode: { id: "qualifying", title: "Qualifying" }, countdown: "random", seats: SEATS },
    checks: [],
    allSeen: null,
    timer: timerStatus(),
    splits: [],
    sounds: [],
    problem: null,
    nextSession: null,
    ...fields,
  };
}

module.exports = { controlStatus, splitStatus, timerStatus };
