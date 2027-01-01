import { useCallback, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import useDismiss from "../hooks/useDismiss";

// How long the mouse rests on an entry before its menu opens, so that one passing by opens nothing, and how long it may be
// off it before the menu closes, in ms.
const OPENS_AFTER = 90;
const CLOSES_AFTER = 250;

// Whether the menu is open, and the handlers that open it: a mouse by resting on it, a finger by tapping the word, and the
// keyboard by the arrow.
function useNavMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const arrow = useRef(null);
  const soon = useRef(null);
  const touched = useRef(false);
  const rested = useRef(false);
  const close = useCallback(() => {
    clearTimeout(soon.current);
    // Escape from inside leaves the keyboard where it was, not at the top of the page.
    if (box.current?.querySelector("[data-places]")?.contains(document.activeElement)) arrow.current.focus();
    setOpen(false);
  }, []);
  useDismiss(open, close, box);

  const whenMouse = (work) => (e) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(soon.current);
    work();
  };
  const entry = {
    onPointerEnter: whenMouse(() => {
      if (open) return;
      soon.current = setTimeout(() => {
        rested.current = true;
        setOpen(true);
      }, OPENS_AFTER);
    }),
    onPointerLeave: whenMouse(() => {
      soon.current = setTimeout(() => setOpen(false), CLOSES_AFTER);
    }),
    onBlur: (e) => e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && setOpen(false),
  };
  const word = {
    onPointerDown: (e) => {
      touched.current = e.pointerType !== "mouse";
    },
    onClick: (e) => {
      clearTimeout(soon.current);
      if (touched.current) e.preventDefault();
      setOpen(touched.current && !open);
      touched.current = false;
    },
  };
  const toggle = () => {
    // Resting the mouse has just opened it, so the first click on the arrow mustn't close it.
    if (open && rested.current) rested.current = false;
    else setOpen(!open);
  };
  return { open, close, toggle, box, arrow, entry, word };
}

// An entry of the top bar with pages under it. The word goes to `href`, and the menu lists the `places`, `{ href, label, about,
// here }`, `here` on the one that is open. `look` is the entry's classes, and `current` whether it is the page's own.
export default function NavMenu({ label, href, places, look, current }) {
  const { open, close, toggle, box, arrow, entry, word } = useNavMenu();
  const id = useId();
  return (
    <div ref={box} className={cn(look, "relative gap-0 px-0")} {...entry}>
      <Link to={href} aria-current={current ? "page" : undefined} className="flex h-full items-center rounded-md pl-3 pr-1" {...word}>
        {label}
      </Link>
      <button ref={arrow} type="button" aria-label={`Pages under ${label}`} aria-expanded={open} aria-controls={id} className="mr-1 grid w-5.5 place-items-center self-stretch rounded-sm" onClick={toggle}>
        <ChevronDown size={14} aria-hidden="true" className={cn("transition-transform duration-100 motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      {open && (
        // Its padding, not a margin, is the gap to the bar, so that the mouse crosses it without leaving.
        <div data-places className="absolute left-0 top-full z-50 w-[290px] max-w-[calc(100vw-32px)] whitespace-normal pt-1">
          <ul id={id} className="grid gap-0.5 rounded-lg bg-popover p-1 text-foreground shadow-[0_8px_24px_rgba(0,0,0,0.5)] ring-1 ring-secondary">
            {places.map((place) => (
              <li key={place.href}>
                <Link to={place.href} aria-current={place.here ? "page" : undefined} onClick={close} className={cn("block rounded-md px-3 py-2 hover:bg-button", place.here && "bg-secondary")}>
                  <span className="block text-[15px] font-semibold leading-tight">{place.label}</span>
                  <span className="block truncate text-[13px] font-normal leading-snug text-muted-foreground">{place.about}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
