import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// The rows to choose from on a page that lists everything of one kind (FindPage.jsx), `groups` of `{ heading, items }`.
// `keyOf(item)` tells one from another, and `children(item)` is what its row says. The up and down arrow keys go from
// one to the next, choosing it.
export default function FindRows({ groups, keyOf, picked, onPick, children }) {
  const list = useRef(null);
  const moveBy = (e) => {
    const way = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!way) return;
    e.preventDefault();
    const rows = [...list.current.querySelectorAll("[data-row]")];
    const next = rows[rows.indexOf(e.target.closest("[data-row]")) + way];
    if (!next) return;
    next.focus();
    onPick(next.dataset.row);
  };
  // The one chosen may be a long way off when somebody comes back to the page, or has just made it.
  useEffect(() => {
    list.current.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" });
  }, [picked]);

  return (
    <div ref={list} onKeyDown={moveBy}>
      {groups.map(({ heading, items }) => (
        <section key={heading} aria-label={heading}>
          <h2 className="sticky top-0 z-2 -mx-2 bg-card px-4.5 pb-1 pt-3 font-cond text-sm font-semibold text-muted-foreground">{heading}</h2>
          <ul>
            {items.map((item) => {
              const key = keyOf(item);
              return (
                <li key={key}>
                  <button
                    type="button"
                    data-row={key}
                    aria-pressed={key === picked}
                    onClick={() => onPick(key)}
                    className={cn(
                      // Clear of the heading when it is scrolled to, and on a small screen of the one chosen, at its
                      // foot.
                      "block w-full scroll-mt-10 scroll-mb-[44vh] rounded-md roomy:scroll-mb-0 px-2.5 py-[7px] text-left hover:bg-muted",
                      key === picked && "bg-secondary outline-2 -outline-offset-2 outline-selected hover:bg-secondary"
                    )}
                  >
                    {children(item)}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
