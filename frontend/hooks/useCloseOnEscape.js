import { useEffect } from "react";

// While `open`, Escape anywhere calls `close`: for a menu in the top bar.
export default function useCloseOnEscape(open, close) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
}
