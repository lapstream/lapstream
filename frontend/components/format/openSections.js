import { useSyncExternalStore } from "react";

// Which folding sections are open: a settings panel's by "<kind of node>/<section>", and a draw's
// line-ups on Preview by "lineups/<draw>". Held outside the panels, as each node clicked draws a new
// one, and a link can open a section (`/format?node=<id>&section=Race control`). A reload folds them
// all again.
let open = new Set();
const listeners = new Set();
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function setSectionOpen(kind, title, isOpen) {
  open = new Set(open);
  open[isOpen ? "add" : "delete"](`${kind}/${title}`);
  listeners.forEach((listener) => listener());
}

export const useSectionOpen = (kind, title) => useSyncExternalStore(subscribe, () => open.has(`${kind}/${title}`));
