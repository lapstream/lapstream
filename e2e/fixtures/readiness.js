// The server's readiness summary (GET /api/readiness) for a made-up event, as the Dashboard reads
// it: every area's line, two things needing attention, the five setup steps with timing current,
// and race control's timer slots. `over` replaces any top-level key.
function readinessSummary(over = {}) {
  return {
    event: { id: 3, name: "BDRA Champs", organiser: "BDRA", location: "Buckminster" },
    attention: [
      { key: "aliases", level: "warn", page: "aliases", text: "2 names from the timing feed need matching to a pilot" },
      { key: "flags", level: "warn", page: "judging", text: "3 flags waiting for the head judge" },
    ],
    ready: [
      { key: "format", label: "Format", level: "ok", page: "format", text: "Passes its checks" },
      { key: "pilots", label: "Pilots", level: "ok", page: "pilots", text: "24 entered" },
      { key: "track", label: "Track map", level: "warn", page: "track", text: "The timing has 4 sectors, so it needs 3 sector timers for markers to move sector by sector; it has 1" },
      { key: "timing", label: "Timing", level: "ok", page: "timing", text: "Race control on the LapRF at 192.168.1.10, running" },
      { key: "timer", label: "Timer", level: "bad", page: "timing", text: "Backgrounds not measured yet" },
      { key: "judging", label: "Judging", level: "ok", page: "judging-setup", text: "8 penalties on the list; races aren't recorded" },
      { key: "commentary", label: "Commentary", level: "off", page: "commentary", text: "No voice is listening" },
    ],
    steps: [
      { key: "event", title: "The event", state: "done", text: "BDRA, Buckminster", detail: null, page: "events", next: null },
      { key: "pilots", title: "Pilots", state: "done", text: "24 pilots in the list", detail: null, page: "pilots", next: null },
      { key: "format", title: "Format", state: "done", text: "24 entered; passes its checks", detail: "Qualifying → Finals", page: "format", next: null },
      { key: "timing", title: "Timing", state: "current", text: "Race control on the LapRF at 192.168.1.10, running", detail: "Backgrounds not measured yet", page: "timing", next: "Measure the timer's backgrounds" },
      { key: "race", title: "First race", state: "todo", text: "First up: R1 H1", detail: "VOLT, NOVA, ORBIT, RAZR", page: "race-control", next: null },
    ],
    timerSlots: [843, 969, 908, null, 859, 954, 1009, 947].map((background, idx) => ({ inUse: idx !== 6, background })),
    ...over,
  };
}

// The event's progress (GET /api/event-progress): open qualifying three races into round 2, and a
// bracket to come. `over` replaces any top-level key; `phase` is setup unless given.
function progressSummary(over = {}) {
  const races = (states) => states.split("").map((s, i) => ({ code: `H${i + 1}`, state: { r: "run", n: "next", t: "todo", m: "maybe" }[s] }));
  return {
    phase: "setup",
    racesRun: 0,
    lapsFlown: 0,
    sessions: [
      { name: "Qualifying", open: true, shape: "4 races a round, until it is stopped", run: 0, state: "now", rows: [{ label: "Round 1", races: races("ntt" + "t") }] },
      { name: "Finals", open: false, shape: "6 races, and up to 1 more if needed", run: 0, state: "todo", rows: [{ label: "Winners round 1", races: races("tt") }, { label: "Final", races: races("ttttm") }] },
    ],
    ...over,
  };
}

// The same event once racing: round 1 run, round 2 half way.
function racingProgress() {
  const races = (states) => states.split("").map((s, i) => ({ code: `H${i + 1}`, state: { r: "run", n: "next", t: "todo" }[s] }));
  const setup = progressSummary();
  return {
    ...setup,
    phase: "racing",
    racesRun: 6,
    lapsFlown: 132,
    sessions: [
      { ...setup.sessions[0], run: 6, rows: [{ label: "Round 1", races: races("rrrr") }, { label: "Round 2", races: races("rrnt") }] },
      setup.sessions[1],
    ],
  };
}

module.exports = { readinessSummary, progressSummary, racingProgress };
