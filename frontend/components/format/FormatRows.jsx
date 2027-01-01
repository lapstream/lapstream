import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { dayOf, racedAt } from "@/lib/findByEvent";
import { RacesShort } from "./RaceCounts";
import { isAt, keyOf, kindOf, titleOf } from "./findFormats";

// The line under a format's name: the event the search found it by, or what helps to tell it from the others.
function Note({ item: { format, by }, eventId }) {
  const [last] = racedAt(format);
  if (by && format.name) {
    return (
      <>
        <span className="text-link">{by.lastRaceAt ? dayOf(by.lastRaceAt) : "Not raced yet"}</span> · {by.name}
      </>
    );
  }
  if (isAt(format, eventId)) return <span className="text-ok">This event&apos;s format now</span>;
  const kind = kindOf(format);
  if (kind === "builtin") return format.description;
  if (kind === "event") return [last ? dayOf(last.lastRaceAt) : "Not raced yet", format.startedFrom && `Started from ${format.startedFrom}`].filter(Boolean).join(" · ");
  if (last) return `Last used ${dayOf(last.lastRaceAt)}`;
  return format.events.length ? "Not raced yet" : "Not used yet";
}

// The formats to choose from, `groups` as findFormats lists them, each with its races (useRaceCounts' `countOf`). The
// up and down arrow keys go from one to the next, choosing it.
export default function FormatRows({ groups, picked, eventId, countOf, onPick }) {
  const list = useRef(null);
  const moveBy = (e) => {
    const way = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!way) return;
    e.preventDefault();
    const rows = [...list.current.querySelectorAll("[data-format]")];
    const next = rows[rows.indexOf(e.target.closest("[data-format]")) + way];
    if (!next) return;
    next.focus();
    onPick(next.dataset.format);
  };
  // The one chosen may be a long way off when somebody comes back to the page, or has just saved it under a name.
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
              const key = keyOf(item.format);
              return (
                <li key={key}>
                  <button
                    type="button"
                    data-format={key}
                    aria-pressed={key === picked}
                    onClick={() => onPick(key)}
                    className={cn(
                      // Clear of the heading when it is scrolled to, and on a small screen of the one chosen, at its
                      // foot.
                      "block w-full scroll-mt-10 scroll-mb-[44vh] rounded-md roomy:scroll-mb-0 px-2.5 py-[7px] text-left hover:bg-muted",
                      key === picked && "bg-secondary outline-2 -outline-offset-2 outline-selected hover:bg-secondary"
                    )}
                  >
                    <span className="flex items-center gap-3">
                      <span className="min-w-0 flex-1 truncate font-cond text-[16px] font-semibold leading-[1.3]">{titleOf(item.format)}</span>
                      <span className="whitespace-nowrap text-[13px] text-muted-foreground">
                        <RacesShort count={countOf(item.format)} />
                      </span>
                    </span>
                    <span className="mt-px block truncate text-[13px] leading-snug text-muted-foreground">
                      <Note item={item} eventId={eventId} />
                    </span>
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
