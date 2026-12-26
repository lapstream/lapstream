import { useState } from "react";

// What is selected or dragged, `held`, is `{ kind: "point", index }` or `{ kind: "timingPoint", id }`: a
// timing point dragged past another changes places with it, but never its id.
export const isHeld = (held, kind, key) => held?.kind === kind && (kind === "point" ? held.index : held.id) === key;

// `trace` with `held` at `spot`, [x, y], or taken out for a null one.
export function withHeld(trace, held, spot) {
  const change = (list, keyOf, moved) => list.flatMap((entry, idx) => (!isHeld(held, held.kind, keyOf(entry, idx)) ? [entry] : spot ? [moved(entry)] : []));
  if (held.kind === "point") return { ...trace, points: change(trace.points, (_, idx) => idx, () => spot) };
  return { ...trace, timingPoints: change(trace.timingPoints, ({ id }) => id, ({ id }) => ({ id, at: spot })) };
}

// The point or timing point selected on the canvas, for the canvas and the toolbar's Remove button.
// `number` is what the canvas calls it, null when none of the `tool` in use is selected; `remove` takes
// it out. `undo` lets go of it too, as the points an undo brings back may be numbered differently.
// `track` is useTrackEditor's.
export default function useTraceSelection(track, tool) {
  const [selected, setSelected] = useState(null);
  const list = tool === "point" ? track.trace.points : track.trace.timingPoints;
  const idx = list.findIndex((entry, at) => isHeld(selected, tool, tool === "point" ? at : entry.id));
  const number = idx === -1 ? null : idx + 1;
  const remove = () => {
    if (number === null) return;
    track.remember();
    track.edit(withHeld(track.trace, selected, null));
    setSelected(null);
  };
  const undo = () => {
    track.undo();
    setSelected(null);
  };
  return { selected, setSelected, number, remove, undo };
}
