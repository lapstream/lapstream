// Migration 103's reading of a draw's changes made by hand out of a saved format, kept apart from the engine, which goes
// on changing: a row for each pilot changed. `hand`, an early format's line-ups by pilot, counted only in a draw by hand,
// and behind `pins`.
function handChangesIn({ seeding, hand = {}, pins = {}, withdrawn = [], sinceDealt = {} }) {
  const drawn = seeding === "hand" ? Object.entries(hand).flatMap(([key, pilotIds]) => pilotIds.map((id) => [String(id), key])) : [];
  const lineupOf = { ...Object.fromEntries(drawn), ...pins };
  const out = new Set(withdrawn.map(String));
  return [...new Set([...Object.keys(lineupOf), ...out, ...Object.keys(sinceDealt)])].map((p) => ({
    pilotId: Number(p),
    lineupKey: lineupOf[p] ?? null,
    withdrawn: out.has(p) ? 1 : 0,
    seatDealt: sinceDealt[p] ? JSON.stringify(sinceDealt[p].seat) : null,
    placedAt: sinceDealt[p]?.placedAt ?? null,
  }));
}

module.exports = { handChangesIn };
