import { useEffect, useState } from "react";

// Brings a race's chip in `container` into view when it is off the screen or under `cover` (the
// dry-run bar, which sticks to the top). Returns the function that asks for it, so only a press
// scrolls: the dry run also replays whenever the real format reloads, and that mustn't pull the
// page away from wherever the user is looking. Does nothing while `active` is false.
export default function useFollowNext(container, cover, active) {
  const [target, setTarget] = useState(null);
  useEffect(() => {
    if (!target || !active) return;
    const chip = container.current?.querySelector(`[data-slot="${CSS.escape(target.id)}"]`);
    if (!chip) return;
    const box = chip.getBoundingClientRect();
    const top = cover.current ? cover.current.getBoundingClientRect().bottom : 0;
    if (box.top >= top && box.bottom <= window.innerHeight) return;
    chip.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [target, active, container, cover]);
  // `at` makes a second press on the same race count as a new ask.
  return (id) => setTarget(id ? { id, at: Date.now() } : null);
}
