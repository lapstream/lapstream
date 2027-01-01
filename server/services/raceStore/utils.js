function toSafeNumber(value, fallback = null) {
  if (value === undefined || value === null) return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeToken(value) {
  if (!value || typeof value !== "string") return "";
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Lap rows (`{ heatId, pilotId, lapNumber, lapTime }`, seconds, as `v_laps` gives them) grouped
// by `"heatId:pilotId"`, in lap order, each with `lapTimeMs` and `timed`: a credited lap has
// no time, counts toward the lap count and nothing else.
function lapsByHeatPilot(rows) {
  const byKey = new Map();
  rows.forEach((row) => {
    const key = `${row.heatId}:${row.pilotId}`;
    if (!byKey.has(key)) byKey.set(key, []);
    const lapTimeMs = Number.isFinite(row.lapTime) ? row.lapTime * 1000 : null;
    byKey.get(key).push({ ...row, lapNumber: toSafeNumber(row.lapNumber, null), lapTimeMs, timed: lapTimeMs !== null });
  });
  byKey.forEach((laps) => laps.sort((a, b) => (a.lapNumber || 0) - (b.lapNumber || 0)));
  return byKey;
}

// The WHERE terms and parameters of a list read for one event, narrowed by whichever of the
// `ids` columns (numbers) and `text` columns the filters give.
function eventListFilter(eventId, filters, { ids = [], text = [] } = {}) {
  const where = ["eventId = @eventId"];
  const params = { eventId };
  ids.forEach((col) => {
    if (filters[col] === undefined || filters[col] === null) return;
    where.push(`${col} = @${col}`);
    params[col] = toSafeNumber(filters[col], null);
  });
  text.forEach((col) => {
    if (!filters[col]) return;
    where.push(`${col} = @${col}`);
    params[col] = String(filters[col]);
  });
  return { where, params };
}

// A race that was flown, as a condition on `heats` under `alias`: timed, not typed in, and not
// marked Not a race (test laps and the like, which nothing that lists races reads).
const flownRace = (alias) => `${alias}.source IS NOT 'manual' AND ${alias}.notARace = 0`;

// When the event whose id is in `column` last finished a race, in SQL: by the finish, as the start can come from another
// timing system's clock, and not counting one marked Not a race.
const lastRaceAt = (column) => `(SELECT MAX(h.finishedAt) FROM heats h WHERE h.eventId = ${column} AND h.notARace = 0)`;

// Events by when they last raced, the latest first, and those that haven't raced after them, the newest first.
const byLastRace = (a, b) => (b.lastRaceAt ?? "").localeCompare(a.lastRaceAt ?? "") || b.id - a.id;

module.exports = {
  byLastRace,
  flownRace,
  lastRaceAt,
  toSafeNumber,
  eventListFilter,
  normalizeToken,
  lapsByHeatPilot,
};
