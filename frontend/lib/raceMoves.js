// Move…'s words (raceControl/MoveRace.jsx): which of a race's places a search keeps, and what
// the server's preview of a move says will change (PUT /api/heats/:id/slot, `preview`). The
// server works out every change; these only put them into sentences.

// Whether a place (GET /api/heats/:id/places) matches what was typed: its race's name, or the
// name of a pilot in its line-up. Case is ignored, and nothing typed keeps every place.
export function placeMatches(place, query, pilotName) {
  const text = query.trim().toLowerCase();
  if (!text) return true;
  return place.name.toLowerCase().includes(text) || place.lineup.some((id) => pilotName(id).toLowerCase().includes(text));
}

// One slot a move touches: the race counting there before and after (each `{ heatId, name }`,
// null for none).
function countingLine({ slot, before, after }) {
  if (before?.heatId === after?.heatId) return before ? `${slot.name}: ${before.name} still counts.` : null;
  if (!after) return `${slot.name}: ${before.name} stops counting, and no race is left.`;
  if (!before) return `${slot.name}: ${after.name} will count.`;
  return `${slot.name}: ${after.name} will count in place of ${before.name}.`;
}

// Where the running order goes on, before and after the move.
function nextLine({ before, after }) {
  if (before?.slotKey === after?.slotKey) return before ? `The next race stays ${before.name}.` : null;
  if (!after) return `No race will be next, was ${before.name}.`;
  return before ? `The next race becomes ${after.name}, was ${before.name}.` : `The next race becomes ${after.name}.`;
}

// The preview as sentences, in the order a race director checks them: the races moving, the
// race counting in each slot touched, where the running order goes on, and any pick by hand
// dropped because the slot joined has its own.
export function moveLines(preview) {
  const moves = preview.moves.map(({ race, from, to }) => `${race.name}: ${from ? from.name : "no slot"} → ${to.name}`);
  const counting = preview.slots.map(countingLine).filter(Boolean);
  const picks = preview.picksDropped.map((race) => {
    const to = preview.moves.find((move) => move.race.heatId === race.heatId)?.to;
    return `${race.name} loses its pick by hand, as ${to?.name ?? "its new slot"} has its own.`;
  });
  return [...moves, ...counting, nextLine(preview.next), ...picks].filter(Boolean);
}
