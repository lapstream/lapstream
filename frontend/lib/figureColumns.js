// The figure columns of an overlay's table: which of its figures it shows, in the order the
// operator picked, never more than the overlay's cap. The cap is what keeps a table's width
// designable -- each overlay is measured at its maximum -- so a pick past it is cut, not
// squeezed in. The URL carries the pick as `cols=score,behind`.

// The keys a `cols` value names, in its order. Absent, the overlay's `defaults`; empty
// (`cols=`), none.
export function parseColumns(raw, defaults) {
  if (raw === null || raw === undefined) return defaults;
  return raw.split(",").map((key) => key.trim()).filter(Boolean);
}

// The `cols` value a configurator writes for a pick, or null when it is the overlay's default,
// so an untouched copy is a bare URL.
export function columnsParam(picked, defaults) {
  const value = picked.join(",");
  return value === defaults.join(",") ? null : value;
}

// The figures (`{ key, ... }`) a pick of keys names, in its order: known keys only, each once,
// at most `max`.
export function pickFigures(figures, keys, max) {
  return [...new Set(keys)]
    .map((key) => figures.find((figure) => figure.key === key))
    .filter(Boolean)
    .slice(0, max);
}

// A top speed as the overlays print it, in whole kph ("142 kph"): a decimal is false precision
// at stream size. Null for no reading.
export function formatTopSpeed(kph) {
  return Number.isFinite(kph) ? `${Math.round(kph)} kph` : null;
}

// A pilot's pit stops as count and total time ("2 · 14.3s"), the time in tenths as the pit
// stop callout words one. The count alone when no stop had a time; null with no stops.
export function formatPitStops(count, ms) {
  if (!(count > 0)) return null;
  return ms > 0 ? `${count} · ${(ms / 1000).toFixed(1)}s` : String(count);
}
