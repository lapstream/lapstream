// How the Program tree names, files and orders a session's heats.

// The round the heat came in on, now that rounds are just a label.
export function heatRoundLabel(heat) {
  if (heat.roundName) return heat.roundName;
  if (heat.roundNumber != null && heat.roundNumber !== "") return `Round ${heat.roundNumber}`;
  return null;
}

// The round a heat is FILED under, for the filter: its round NUMBER when it has one, so
// "Round 3" and "Qualifier Round 3" are the same round; its round name otherwise.
export const heatRoundKey = (heat) => (heat.roundNumber != null ? `n:${heat.roundNumber}` : `name:${heat.roundName || ""}`);

// The distinct rounds in a session, in round order, each with the name its first heat carries.
export function sessionRounds(session) {
  const byKey = new Map();
  (session.heats || []).forEach((heat) => {
    const key = heatRoundKey(heat);
    if (!byKey.has(key)) {
      byKey.set(key, {
        key,
        label: heat.roundNumber != null ? `Round ${heat.roundNumber}` : heat.roundName || "No round",
        order: heat.roundNumber ?? Number.MAX_SAFE_INTEGER,
      });
    }
  });
  return [...byKey.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
}

// The heat's number within its round -- part of its identity, set when the heat is created
// (migration 31). Older unkeyed heats fall back to their sort slot.
const heatPosition = (heat) => heat.heatInRound ?? heat.sortOrder ?? heat.heatNumber ?? 0;
const runPosition = (heat) => heat.runNumber ?? 1;
// Rounds themselves go by the round's own number, not by whichever id a round's heats
// happened to be created under.
const roundPosition = (heat) => (Number.isFinite(heat.roundNumber) ? heat.roundNumber : 0);

// A session's heats in running order: by round, then heat number, then run.
export function orderedHeats(session) {
  return [...session.heats].sort(
    (a, b) => roundPosition(a) - roundPosition(b) || heatPosition(a) - heatPosition(b) || runPosition(a) - runPosition(b)
  );
}
