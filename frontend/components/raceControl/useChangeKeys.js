import { useEffect, useRef } from "react";
import { typesText } from "@/lib/raceBar";

// The keys that change the race in either layout, from anywhere on the page but a field being
// typed in, while it can be changed (`edits`, useRaceEdits): Del or Backspace takes the
// `selected` lap away, and Ctrl+Z undoes the last change. Each layout adds its own keys.
export default function useChangeKeys({ edits, selected }) {
  const latest = useRef(null);
  latest.current = { edits, selected };
  useEffect(() => {
    const onKey = (event) => {
      const { edits: changes, selected: lap } = latest.current;
      if (!changes.editable || typesText(event.target) || event.altKey || event.metaKey) return;
      const takeAway = ["Delete", "Backspace"].includes(event.key) && !event.ctrlKey && lap;
      const undo = event.ctrlKey && event.key.toLowerCase() === "z" && changes.canUndo;
      if (!takeAway && !undo) return;
      event.preventDefault();
      if (undo) changes.undo();
      else changes.remove(lap.timerSlot, lap.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
