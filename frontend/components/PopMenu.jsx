import { useLayoutEffect, useRef, useState } from "react";
import { MENU_MARGIN, menuPlace } from "@/lib/menuPlace";
import { cn } from "@/lib/utils";

const beside = (button, size, room) => menuPlace(button.getBoundingClientRect(), size, room);

// What a button opens over the page, named `label`: beside `anchor`, the button's ref, unless `place(button, size, room)` puts it
// elsewhere (lib/menuPlace.js), and kept on the screen: scrolled or resized, it stays by it. It opens on what is in use, so a
// stray Space or Enter changes nothing, and keeps its keys from the page, where Space starts the race.
export default function PopMenu({ anchor, label, place = beside, onClose, className, children }) {
  const box = useRef(null);
  const [at, setAt] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const put = () => {
      const { offsetWidth: width, offsetHeight: height } = box.current;
      setAt(place(anchor.current, { width, height }, { width: window.innerWidth, height: window.innerHeight }));
    };
    put();
    (box.current.querySelector("[aria-pressed='true']") ?? box.current).focus();
    window.addEventListener("resize", put);
    window.addEventListener("scroll", put, true);
    return () => {
      window.removeEventListener("resize", put);
      window.removeEventListener("scroll", put, true);
    };
  }, [anchor, place]);
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
      className={cn("fixed z-50 flex flex-col gap-3 overflow-y-auto overscroll-contain rounded-lg bg-popover p-3 shadow-2xl ring-1 ring-secondary outline-none", className)}
      style={{ ...at, maxHeight: `calc(100vh - ${2 * MENU_MARGIN}px)` }}
    >
      {children}
    </div>
  );
}
