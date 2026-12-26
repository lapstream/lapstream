import { cn } from "@/lib/utils";
import { timerColours } from "@/lib/raceTimers";

// Which of the race's `timers` (lib/raceTimers.js) is worked on, `chosen`, above the lanes of the race
// timeline: a button each, in course order, with its colour and its type; and what changes to its crossings alter,
// said for every timer so that choosing one doesn't move the lanes.
export default function TimerButtons({ timers, chosen, onChoose }) {
  return (
    <div role="group" aria-label="The timer to work on" className="flex flex-wrap items-center gap-2 px-3 pb-2">
      {timers.map(({ split, name, type }) => {
        const on = split === chosen.split;
        const colours = timerColours(split);
        return (
          <button
            key={split}
            type="button"
            aria-pressed={on}
            onClick={() => onChoose(split)}
            className={cn("flex items-center gap-2.5 rounded-md py-1.5 pr-3.5 pl-3 text-left leading-tight", on ? colours.chosen : "bg-secondary hover:bg-accent")}
          >
            <span className={cn("size-2.5 shrink-0 rounded-full", colours.dot)} aria-hidden="true" />
            <span className="flex flex-col">
              <span className="text-sm font-semibold">{name}</span>
              {type && <span className={cn("text-[13px]", !on && "text-muted-foreground")}>{type}</span>}
            </span>
          </button>
        );
      })}
      <p className="ml-auto text-[13px] text-muted-foreground">{chosen.split ? `Changes on ${chosen.name} alter only sector times.` : "Changes on the start/finish timer alter laps and results."}</p>
    </div>
  );
}
