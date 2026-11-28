import { useEffect } from "react";

// While `open`, Escape or a press outside `ref`'s element calls `close`: for a popover or menu
// that closes when you click away. Listens in the capture phase, so a press the page stops (the
// format canvas does) still closes it.
export default function useDismiss(open, close, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => {
      if (ref.current && !ref.current.contains(event.target)) close();
    };
    const escape = (event) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", escape);
    };
  }, [open, close, ref]);
}
