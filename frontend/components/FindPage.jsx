import { useId } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { inputClass } from "./ui/input";

// The parts of a page that lists everything of one kind, to find one and look at it: All events, All tracks and All
// formats. The tools for finding it stand over the list, and what is chosen beside them, or at the foot of a small
// screen (ChosenPanel.jsx).

export const PAGE_TITLE = "font-cond text-[26px] font-bold leading-tight";

// The search. `what` is one of the things it finds.
export function FindBox({ what, placeholder, value, onChange, className }) {
  const id = useId();
  return (
    <div className={cn("relative", className)}>
      <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2 text-faint-foreground" />
      <input id={id} aria-label={`Find ${/^[aeiou]/.test(what) ? "an" : "a"} ${what}`} placeholder={placeholder} autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} className={cn(inputClass, "px-8")} />
      {value && (
        <button
          type="button"
          aria-label="Clear the search"
          title="Clear the search"
          className="absolute right-1 top-1 grid size-6 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground"
          onClick={() => {
            onChange("");
            document.getElementById(id).focus();
          }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

// The page under its `title`, with `found` of its `all` things, each a `what`, in the list (`children`). `columns` are
// the widths of the list and of what is `chosen`, where there is room for both, and `action` stands at the end of the
// title.
export default function FindPage({ title, what, found, all, action = null, columns, tools, chosen, listClass, children }) {
  const count = `${all} ${all === 1 ? what : `${what}s`}`;
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pb-2">
        <h1 className={PAGE_TITLE}>{title}</h1>
        <p className="text-sm text-muted-foreground">{found === all ? count : `${found} of ${count}`}</p>
        {action && <div className="ml-auto">{action}</div>}
      </header>
      <section aria-label={`${what[0].toUpperCase()}${what.slice(1)}s`} className={cn("grid grid-cols-[minmax(0,1fr)] rounded-lg bg-card roomy:min-h-0 roomy:flex-1 roomy:grid-rows-[auto_minmax(0,1fr)] roomy:overflow-hidden", columns)}>
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 shadow-[inset_0_-1px_0_var(--secondary)]">{tools}</div>
        <div className={cn("overscroll-contain roomy:overflow-y-auto", listClass)}>{children}</div>
        {chosen}
      </section>
    </>
  );
}
