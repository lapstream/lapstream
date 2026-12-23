const path = require("path");
const { raceFromLog, statusOf } = require("../services/timing/raceFromLog");
const { openRaceLog, readRaceLog } = require("../services/timing/raceLog");
const { resolvedRaceOf, stagedFrom } = require("../services/timing/resolvedRace");

const TONE = Date.parse("2026-11-16T10:00:00Z");

// A race flown in `round` of handDrawnFormat's first line-up, run by session `sessionId`, and
// finalised, without race control: recorded in the store, with its log in `logDir` as race control
// writes one. Answers its heat id. `rules` are what it was scored by (scoreRace.js), `passes` each
// pilot's by id, in seconds from the tone, and `endedAt` when End Race was pressed, if it was.
function flownRace({ raceStore, logDir, sessionId, round, rules, passes, endedAt = null }) {
  const slotKey = `group:${round}:0`;
  const lineup = Object.keys(passes).map((id, idx) => ({ pilotId: Number(id), timerSlot: idx + 1, frequencyMhz: 5658 + idx * 37 }));
  const race = { id: `r${round}`, slotKey, sessionId, roundNumber: round, heatInRound: 1, name: `R${round}`, label: "Heat 1", rulesNode: { id: "group", title: "Group" }, startType: "lap_only", lineup, spares: [], rules, countdown: "beeps" };
  const toneAtMs = TONE + round * 600000;
  const heat = raceStore.startControlledRun({ sessionId, slotKey, seats: lineup, roundNumber: round, heatInRound: 1, className: null, startedAtMs: toneAtMs, raceLog: `r${round}.ndjson` });
  const log = openRaceLog(path.join(logDir, `r${round}.ndjson`));
  const at = (seconds) => toneAtMs + seconds * 1000;
  log.write({ kind: "race", race, atMs: at(-20) });
  log.write({ kind: "state", state: "staged", attempt: 1, atMs: at(-20) });
  lineup.forEach(({ pilotId, timerSlot }) => log.write({ kind: "seat", pilotId, timerSlot, atMs: at(-20) }));
  log.write({ kind: "state", state: "racing", attempt: 1, toneAtMs, atMs: toneAtMs });
  lineup
    .flatMap(({ pilotId, timerSlot }) => passes[pilotId].map((sec) => ({ kind: "crossing", timerSlot, crossedAtMs: at(sec), peak: 1500, atMs: at(sec) })))
    .sort((a, b) => a.atMs - b.atMs)
    .forEach((line) => log.write(line));
  log.write({ kind: "state", state: "ended", attempt: 1, endedBy: endedAt === null ? "window" : "end-race", atMs: at(endedAt ?? 60) });
  log.write({ kind: "finalised", atMs: at(80) });
  log.close();
  const read = raceFromLog(readRaceLog(path.join(logDir, `r${round}.ndjson`)).lines);
  raceStore.recordRaceFinish(resolvedRaceOf({ staged: stagedFrom(read.race, raceStore.getPilot), status: statusOf(read), heatId: heat.id }));
  return heat.id;
}

module.exports = { flownRace };
