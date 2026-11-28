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
// by `"race:pilotId"`, in lap order, each with `lapTimeMs` and `timed`: a credited lap has
// no time, counts toward the lap count and nothing else. A row's race is its heat id unless
// `raceOf` says otherwise.
function lapsByHeatPilot(rows, raceOf = (row) => row.heatId) {
  const byKey = new Map();
  rows.forEach((row) => {
    const key = `${raceOf(row)}:${row.pilotId}`;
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

module.exports = {
  toSafeNumber,
  eventListFilter,
  normalizeToken,
  lapsByHeatPilot,
};
