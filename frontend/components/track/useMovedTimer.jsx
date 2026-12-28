import { useState } from "react";
import { withTimersMoved } from "@shared/timingPoints.mjs";
import { timingPointsWith } from "./coursePlan";
import MovedTimer from "./MovedTimer";

// Asks whether the timer has moved too, when a timing point races have been timed at is dragged, by itself or
// with its obstacle. Gives the question to draw, or null, and the end of a drag for useMapPointer.
export default function useMovedTimer({ plan, line, timedPoints, edit }, { selected, setSelected, undo }) {
  const [asking, setAsking] = useState(null);
  const onMoved = (held) => {
    const timed = timingPointsWith(plan, held).filter((id) => timedPoints.includes(id));
    if (timed.length) setAsking(timed);
    else edit(plan);
  };
  const onAnswer = (moved) => {
    setAsking(null);
    if (moved === null) return undo();
    if (!moved) return edit(plan);
    const { plan: next, now } = withTimersMoved(plan, asking);
    if (now.has(selected?.id)) setSelected({ ...selected, id: now.get(selected.id) });
    return edit(next);
  };
  const numbers = asking?.map((id) => line.timingPoints.findIndex((point) => point.id === id) + 1);
  return { onMoved, question: asking && <MovedTimer numbers={numbers} onAnswer={onAnswer} /> };
}
