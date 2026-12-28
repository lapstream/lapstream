import { useCallback, useEffect, useRef, useState } from "react";
import { withoutEntry, withoutObstacle, withoutTimingPoint } from "./coursePlan";

// `plan` without what is `selected`.
function without(plan, selected) {
  if (selected.kind === "timingPoint") return withoutTimingPoint(plan, selected.id);
  return selected.kind === "obstacle" ? withoutObstacle(plan, selected.id) : withoutEntry(plan, selected.index);
}

// Typing in one of these keeps the page's keys to itself; a slider or a tick box has no use for them.
const isTyping = (el) => ["TEXTAREA", "SELECT"].includes(el.tagName) || (el.tagName === "INPUT" && !["range", "checkbox"].includes(el.type));

// What is chosen on the Track page, for the map and the side column together. `track` is useTrackEditor's, and `in3D`
// whether that is the view, where heights show.
//   - `selected` is an entry of the course, `{ kind: "pass" | "controlPoint", index }`, a timing point on the line by
//     itself, `{ kind: "timingPoint", id }`, or an obstacle that isn't part of the lap, `{ kind: "obstacle", id }`;
//     `remove` takes it out.
//   - `adding` is what a click on the map puts there, `{ kind, high }`, "menu" while that is being chosen, or
//     null. `added` is called once a click has, and ends it unless `keepAdding`.
//   - `turning` (a ref) holds the obstacles put at the end of the lap and not yet turned by hand: which way one
//     faces isn't known until the next is there, so the map turns it then.
// Its keys are Delete or Backspace, Ctrl+Z and Escape, which stops adding first.
export default function useCourseEditing(track, in3D) {
  const [selected, setSelected] = useState(null);
  const [adding, setAdding] = useState(null);
  const [keepAdding, setKeepAdding] = useState(false);
  const turning = useRef([]);
  const { plan, change, undo: takeBack } = track;

  const remove = useCallback(() => {
    if (!selected) return;
    change(without(plan, selected));
    setSelected(null);
  }, [change, plan, selected]);

  // Lets go of what is selected, as the entries an undo brings back may be numbered differently.
  const undo = useCallback(() => {
    takeBack();
    setSelected(null);
  }, [takeBack]);

  useEffect(() => {
    const onKey = (e) => {
      if (isTyping(e.target) || document.querySelector("[role=dialog]")) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        remove();
      } else if (e.key === "z" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        undo();
      } else if (e.key === "Escape") {
        if (adding) setAdding(null);
        else setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [adding, remove, undo]);

  const added = () => {
    if (!keepAdding || adding?.kind === "grid") setAdding(null);
  };
  return { in3D, selected, setSelected, adding, setAdding, keepAdding, setKeepAdding, added, turning, remove, undo };
}
