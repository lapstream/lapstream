import { ChevronRight } from "lucide-react";
import { setSectionOpen, useSectionOpen } from "./openSections";

// A titled block of settings.
export default function Section({ title, children }) {
  return (
    <section className="flex flex-col gap-2 rounded-md bg-muted p-2.5">
      {title && <h3 className="text-sm font-semibold">{title}</h3>}
      {children}
    </section>
  );
}

// A block of settings that folds to one line, saying in `summary` what it is set to. `warn` draws
// that line in amber, so folding doesn't hide a problem. It stays open or folded from one node to the
// next of the same `kind`.
export function FoldingSection({ kind, title, summary, warn = false, children }) {
  const open = useSectionOpen(kind, title);
  return (
    <section className="rounded-md bg-muted">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setSectionOpen(kind, title, !open)}
          className="grid min-h-8 w-full grid-cols-[14px_84px_minmax(0,1fr)] items-baseline gap-1.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary"
        >
          <ChevronRight size={14} aria-hidden="true" className={`self-center text-muted-foreground ${open ? "rotate-90" : ""}`} />
          <span className="whitespace-nowrap font-semibold">{title}</span>
          {!open && <span className={`text-[13px] ${warn ? "text-warn" : "text-muted-foreground"}`}>{summary}</span>}
        </button>
      </h3>
      {open && <div className="flex flex-col gap-1 px-2 pb-2.5 pt-0.5">{children}</div>}
    </section>
  );
}
