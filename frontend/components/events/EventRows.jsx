import { cn } from "@/lib/utils";
import { dayOf } from "@/lib/findByEvent";
import FindRows from "../FindRows";

// "24 pilots", or nothing for none.
const counted = (number, what) => number > 0 && `${number} ${number === 1 ? what : `${what}s`}`;

// What a row says after the event's name. A column each where there is room, and otherwise one line with dots between.
const details = ({ lastRaceAt, createdAt, location, pilots, races }) => [
  { key: "when", text: lastRaceAt ? dayOf(lastRaceAt) : `Made ${dayOf(createdAt)}` },
  { key: "where", text: location },
  { key: "pilots", text: counted(pilots, "pilot"), isNumber: true },
  { key: "races", text: counted(races, "race"), isNumber: true },
];

// The events to choose from, `groups` as findEvents lists them.
export default function EventRows({ groups, picked, onPick }) {
  return (
    <FindRows groups={groups} keyOf={({ id }) => String(id)} picked={picked} onPick={onPick}>
      {(event) => (
        <span className="block max-w-[1040px] items-baseline gap-x-4 roomy:grid roomy:grid-cols-[minmax(0,5fr)_110px_minmax(0,3fr)_76px_76px]">
          <span className="block truncate font-cond text-[16px] font-semibold leading-[1.3]">{event.name}</span>
          <span className="mt-px block truncate text-[13px] leading-snug text-muted-foreground roomy:contents">
            {details(event).map(({ key, text, isNumber }, i) => (
              <span key={key} className={cn("roomy:truncate", isNumber && "roomy:text-right roomy:tabular-nums")}>
                {i > 0 && text && <span className="roomy:hidden"> · </span>}
                {text}
              </span>
            ))}
          </span>
        </span>
      )}
    </FindRows>
  );
}
