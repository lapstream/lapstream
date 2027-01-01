import { dayOf, racedAt } from "@/lib/findByEvent";
import FindRows from "../FindRows";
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

// The formats to choose from, `groups` as findFormats lists them, each with its races (useRaceCounts' `countOf`).
export default function FormatRows({ groups, picked, eventId, countOf, onPick }) {
  return (
    <FindRows groups={groups} keyOf={({ format }) => keyOf(format)} picked={picked} onPick={onPick}>
      {(item) => (
        <>
          <span className="flex items-center gap-3">
            <span className="min-w-0 flex-1 truncate font-cond text-[16px] font-semibold leading-[1.3]">{titleOf(item.format)}</span>
            <span className="whitespace-nowrap text-[13px] text-muted-foreground">
              <RacesShort count={countOf(item.format)} />
            </span>
          </span>
          <span className="mt-px block truncate text-[13px] leading-snug text-muted-foreground">
            <Note item={item} eventId={eventId} />
          </span>
        </>
      )}
    </FindRows>
  );
}
