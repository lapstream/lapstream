// The running order as Preview and Race control's strip lay it out: the sessions that run together, and their races in rows.

// `sessions` as the blocks they run in, each a list: those taking turns together, any other on its own.
export function sessionBlocks(sessions) {
  const isFirst = (session) => !session.turns || session.turns.sessions[0] === session.frame;
  const withTurns = (session) => (session.turns ? sessions.filter((other) => session.turns.sessions.includes(other.frame)) : [session]);
  return sessions.filter(isFirst).map(withTurns);
}

// Whether `session` is marked as active. One with no races left gives the mark up where it takes turns, as the others may
// still be racing.
export const isMarkedActive = (session) => session.active && !(session.turns && (session.resultsLockable || session.resultsLocked));

// The races of one block, `slots`, by round (qualifying and finals) or stage (brackets), each row `{ label, slots }`. The
// server names each, and those of sessions taking turns by whose they are, so a row starts where the name changes.
export function rowsOf(slots) {
  const rows = [];
  const nameOf = (slot) => (slot.inTurns ? `${slot.inTurns.turn}|${slot.inTurns.row}` : slot.label);
  slots.forEach((slot, i) => {
    if (i && nameOf(slots[i - 1]) === nameOf(slot)) rows.at(-1).slots.push(slot);
    else rows.push({ label: slot.inTurns?.row ?? slot.label, slots: [slot] });
  });
  return rows;
}
