import { useId, useState } from "react";
import { Info } from "lucide-react";

// A small info mark that shows a bubble of help on hover or keyboard focus, for a field whose
// label alone doesn't say enough. `label` names it for screen readers ("About Accent"); the
// bubble is its description. Escape closes it.
export function HelpTip({ label, children, className = "" }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <span className={`relative inline-flex ${className}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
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
          className="absolute bottom-[calc(100%+6px)] left-1/2 z-50 w-64 -translate-x-1/2 rounded-lg bg-popover p-2.5 text-xs leading-snug text-foreground shadow-2xl ring-1 ring-secondary"
        >
          {children}
        </span>
      )}
    </span>
  );
}
