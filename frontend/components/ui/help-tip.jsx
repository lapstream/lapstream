import { useId, useState } from "react";
import { Info } from "lucide-react";

// A small info mark that shows a bubble of help on hover or keyboard focus, for a field whose
// label alone doesn't say enough. `label` names it for screen readers ("About Accent"); the
// bubble is its description. Escape closes it. In a narrow panel, `overRow` spreads the bubble over
// the width of the nearest positioned parent, so it isn't cut off at the panel's edge.
export function HelpTip({ label, children, overRow = false, className = "" }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className={`inline-flex ${overRow ? "" : "relative"} ${className}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-faint-foreground hover:text-foreground focus-visible:text-foreground"
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      >
        <Info size={14} aria-hidden="true" />
      </button>
      {open && (
        <span
          id={id}
          role="tooltip"
          className={`absolute bottom-[calc(100%+6px)] z-50 rounded-lg bg-popover p-2.5 text-xs leading-snug text-foreground shadow-2xl ring-1 ring-secondary ${overRow ? "inset-x-0" : "left-1/2 w-64 -translate-x-1/2"}`}
        >
          {children}
        </span>
      )}
    </span>
  );
}
