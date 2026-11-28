import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import useCloseOnEscape from "../hooks/useCloseOnEscape";

// A count beside a menu's name or entry: how many things there wait for someone.
export function CountBadge({ count, what }) {
  if (!count) return null;
  return (
    <span className="rounded-full bg-warn/15 px-1.5 text-xs leading-5 text-warn" aria-label={`${count} ${what}`}>
      {count}
    </span>
  );
}

// A group of pages in the top bar, as one button whose menu lists them (`entry`: { label, items:
// [{ href, label, count, countWhat }] }). Lit while one of its pages is open (`active`); its
// badge totals its items' counts. `tabClasses` is the bar's own look for a tab.
export default function NavMenu({ entry, active, tabClasses }) {
  const [open, setOpen] = useState(false);
  const total = entry.items.reduce((sum, item) => sum + (item.count || 0), 0);

  useCloseOnEscape(open, () => setOpen(false));

  return (
    <div className="relative">
      <button type="button" className={tabClasses(active)} onClick={() => setOpen((isOpen) => !isOpen)} aria-haspopup="menu" aria-expanded={open}>
        {entry.label}
        <CountBadge count={total} what={entry.items.find((item) => item.count)?.countWhat} />
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <>
          {/* Catches a click anywhere else, which closes the menu. */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" aria-label={entry.label} className="absolute left-0 top-full z-50 mt-1 min-w-[160px] rounded-md bg-popover p-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)]">
            {entry.items.map((item) => (
              <Link
                key={item.href}
                to={item.href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex h-8 items-center justify-between gap-3 rounded-md px-3 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                {item.label}
                <CountBadge count={item.count} what={item.countWhat} />
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
