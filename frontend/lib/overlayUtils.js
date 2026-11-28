import { formatMs } from "@/lib/timeUtils";

// Format a delta in ms to seconds with a sign; returns dash when missing.
export function formatDeltaMs(ms, { dashForNull = true } = {}) {
  if (!Number.isFinite(ms)) return dashForNull ? "-" : "";
  // Sign and magnitude are formatted separately: the number must be the ABSOLUTE value,
  // or a negative delta keeps its own minus and gets another one prefixed ("--2.000").
  // That went unnoticed because the deltas measured against the field's best are only
  // ever zero or positive; "TO PB" is the first row that routinely goes negative.
  const seconds = Math.abs(ms) / 1000;
  const sign = ms > 0 ? "+" : ms < 0 ? "-" : "";
  return `${sign}${seconds.toFixed(3)}`;
}

// Order entries by the server's receiver order; keeps unknown frequencies after known ones
// (input order).
export function orderEntriesByFrequencyOrder(
  frequencyOrder = [],
  entries = [],
  getFrequency = (e) => e.videoFrequency,
  getId = (e) => e.id
) {
  if (!Array.isArray(entries) || entries.length === 0 || !frequencyOrder.length) return entries;
  const entryMap = new Map();
  entries.forEach((entry) => {
    const freq = Number(getFrequency(entry));
    if (!Number.isFinite(freq) || entryMap.has(freq)) return;
    entryMap.set(freq, entry);
  });
  const ordered = frequencyOrder.map((freq) => entryMap.get(freq)).filter(Boolean);
  const orderedIds = new Set(ordered.map((entry) => String(getId(entry))));
  const extras = entries.filter((entry) => !orderedIds.has(String(getId(entry))));
  return [...ordered, ...extras];
}

// Order entries by race position, optionally falling back to frequency order for missing positions.
export function orderEntriesByRanking(
  entries = [],
  {
    frequencyOrder = [],
    getPosition = (e) => e.position,
    getHasProgress = (e) => e.hasProgress,
    getFrequency = (e) => e.videoFrequency,
    getId = (e) => e.id,
  } = {}
) {
  if (!Array.isArray(entries) || entries.length === 0) return entries;
  const withPosition = [];
  const withoutPosition = [];
  entries.forEach((entry) => {
    const hasProgress = getHasProgress(entry) || Number.isFinite(getPosition(entry));
    if (hasProgress && Number.isFinite(getPosition(entry))) {
      withPosition.push(entry);
    } else {
      withoutPosition.push(entry);
    }
  });
  withPosition.sort((a, b) => getPosition(a) - getPosition(b));
  const fallback = orderEntriesByFrequencyOrder(
    frequencyOrder,
    withoutPosition,
    getFrequency,
    getId
  );
  return [...withPosition, ...fallback];
}

// The most sectors that each get a pill with their own time. Past it the sector bands turn
// into a tone strip with one time, the freshest. Set by the six-pilot grid's tile, where a
// fifth 14px pill reaches the lap list; the pace cards switch at the same count so a scene
// showing both stays in step.
export const SECTOR_PILL_LIMIT = 4;

const SECTOR_TONES = { "event-record": "event", "pilot-best": "personal", regular: "regular" };

// A sector board split as the overlays draw it: the tone for the status the server gave it
// (`placeholder` when it has no time yet) and its time.
export function sectorDisplay(sector) {
  const tone = SECTOR_TONES[sector?.status] || "placeholder";
  if (tone === "placeholder") return { tone, timeDisplay: "" };
  return { tone, timeDisplay: formatMs(sector.sectorTimeMs) };
}

// How the overlays name the race on screen: its round and its heat. Every header that names
// them uses these, so the title block, the round-heat card and the line-up boards cannot
// disagree. Both come from the timing feed, not the database program -- see
// docs/normalized-schema.md.

// The round's number, or null when the feed gives none. No feed numbers a round 0.
export function roundNumber(round) {
  return Number.isInteger(round) && round > 0 ? round : null;
}

// "Round 6", or null.
export function roundLabel(round) {
  const number = roundNumber(round);
  return number === null ? null : `Round ${number}`;
}

// The heat as a phrase of its own: "Heat 6/6" in qualifying, "Bracket (Winners) 1-1" in a
// knockout. The feed's `Race.Information` wins because it carries the bracket identity, the
// one thing telling two otherwise identical semi-finals apart. The heat number is only the
// fallback: some sources number heats across the session, so it can read "Heat 902". Never
// `session.name`, which is the class ("Pro"), not the heat.
export function heatLabel(session) {
  if (session?.information) return session.information;
  return Number.isFinite(session?.heat) ? `Heat ${session.heat}` : null;
}

// The heat under a label that already says "Heat": "6/6", not "HEAT" over "HEAT 6/6".
export function heatIdentity(session) {
  return heatLabel(session)?.replace(/^\s*heats?\s+/i, "") ?? null;
}
