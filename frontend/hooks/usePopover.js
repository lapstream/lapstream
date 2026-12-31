import { useCallback, useRef, useState } from "react";
import useDismiss from "./useDismiss";

// A button's panel that Escape or a press elsewhere closes: `box` is the ref for the element holding both.
export default function usePopover() {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  const toggle = () => setOpen(!open);
  useDismiss(open, close, box);
  return { open, toggle, close, box };
}
