import { Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { TimerArt } from "./TimingSteps";
import { TIMER_TYPES } from "./timerTypes";

// Where a timer already is at this event, in words, or null.
function placeInWords(id, course) {
  const at = course.findIndex((timer) => timer.id === id);
  if (at === -1) return null;
  return at === 0 ? "Already on the start/finish line" : `Already at split ${at}`;
}

// Your timers in the timer picker, to put one on the course (`onPick(timer)`) or take it out of the list for good
// (`onRemove(timer)`), which only one that no event uses can be. `course` is this event's timers, which can't be
// picked again.
export default function YourTimers({ timers, course, onPick, onRemove }) {
  const remove = (timer) => {
    if (window.confirm(`Delete ${timer.name} from your list of timers? Its settings go too.`)) onRemove(timer);
  };
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-3.5">
      {timers.map((timer) => {
        const { id, name, type, address, events } = timer;
        const place = placeInWords(id, course);
        return (
          <li key={id} className="relative flex">
            <button
              type="button"
              disabled={place !== null}
              onClick={() => onPick(timer)}
              className="flex flex-1 items-center gap-3.5 rounded-[10px] bg-card p-3.5 pr-14 text-left ring-1 ring-secondary ring-inset enabled:hover:bg-muted enabled:hover:ring-2 enabled:hover:ring-primary disabled:text-faint-foreground"
            >
              <span className="h-[62px] w-[92px] flex-none">
                <TimerArt type={type} greyed={place !== null} />
              </span>
              <span className="min-w-0">
                <strong className="block font-cond text-[21px] leading-tight font-bold break-words">{name}</strong>
                <span className="block text-sm leading-snug text-faint-foreground">{TIMER_TYPES[type].name}</span>
                <span className="block text-sm leading-snug break-words text-faint-foreground">{address}</span>
                {place && <span className="block text-sm leading-snug">{place}</span>}
              </span>
            </button>
            {events.length === 0 && (
              <Button tone="danger" size="icon" className="absolute top-3.5 right-3.5" title={`Delete ${name}`} aria-label={`Delete ${name}`} onClick={() => remove(timer)}>
                <Trash2 size={14} aria-hidden="true" />
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
