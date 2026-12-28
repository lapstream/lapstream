import { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, Lightbulb, Plus } from "lucide-react";
import { gateKey } from "@shared/leaderTrail.mjs";
import { Button } from "../ui/button";
import { moveTarget, obstacleOf, passIndexes, passName, withSwapped } from "./coursePlan";
import ObstacleIcon from "./ObstacleIcon";
import PassDetails from "./PassDetails";

// What Add offers, with the words for a click on the map while it is chosen.
const THINGS = [
  { kind: "gate", high: 1, label: "Gate", one: "a gate" },
  { kind: "gate", high: 2, label: "Two gates, stacked", one: "two stacked gates" },
  { kind: "gate", high: 3, label: "Three gates, stacked", one: "three stacked gates" },
  { kind: "flag", high: 1, label: "Flag", one: "a flag" },
  { kind: "tunnel", high: 1, label: "Tunnel", one: "a tunnel" },
  { kind: "bend", label: "Bend in the line", one: "a bend" },
  { kind: "timingPoint", label: "Timing point", one: "a timing point" },
];

// What clicking the map does while `adding`, a thing of THINGS.
function addingWords({ kind, one }, { course }) {
  if (kind === "timingPoint") return "Click the line at each place a split timer can stand between two obstacles.";
  if (!course.length) return `Click the map where the lap starts, then go on round it in the order it is flown. Each click puts ${one} there.`;
  const bend = kind === "bend" ? "" : " Click a bend to put it there instead.";
  return `Click the line to put ${one} there, or anywhere else to add it to the end of the lap.${bend}`;
}

// The list's heading, which stays in view: Add, what it offers, and what to do once something is chosen.
function ListTop({ plan, editing: { adding, setAdding, setSelected } }) {
  const choose = (thing) => {
    setAdding(thing);
    setSelected(null);
  };
  return (
    <div className="sticky top-0 z-10 grid gap-2 bg-card px-3 py-2.5 shadow-[0_1px_0_var(--secondary)]">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-cond text-lg font-semibold leading-tight">Course, in flying order</h2>
        <Button tone={adding ? "plain" : "primary"} aria-expanded={adding === "menu"} onClick={() => (adding ? setAdding(null) : setAdding("menu"))}>
          {adding ? (
            adding === "menu" ? "Cancel" : "Done"
          ) : (
            <>
              <Plus size={14} aria-hidden="true" />
              Add
            </>
          )}
        </Button>
      </div>
      {adding === "menu" && (
        <div className="grid grid-cols-2 gap-1.5">
          {THINGS.map((thing) => (
            <Button key={thing.label} className="h-auto min-h-9 justify-start whitespace-normal px-2 py-1 text-left leading-tight" onClick={() => choose(thing)}>
              <ObstacleIcon kind={thing.kind} high={thing.high} />
              {thing.label}
            </Button>
          ))}
        </div>
      )}
      {adding && adding !== "menu" && <p className="rounded-md bg-primary/25 px-2.5 py-2 text-sm">{addingWords(adding, plan)}</p>}
    </div>
  );
}

// What the timing calls the place the pass at `index` is at, or null for nowhere a timer can stand.
function timedAs({ plan, line }, index) {
  if (index === 0) return "Start/finish line";
  const number = line.timingPoints.findIndex(({ id }) => id === plan.course[index].timingPoint) + 1;
  return number ? `Timing point ${number}` : null;
}

// Changes the pass `name` over with its neighbour `step` along, or is off where it can't.
function MoveButton({ step, name, target, onMove }) {
  const Icon = step < 0 ? ChevronUp : ChevronDown;
  const words = step < 0 ? "earlier" : "later";
  return (
    <button
      type="button"
      title={`Fly it ${words}`}
      aria-label={`Fly ${name} ${words}`}
      disabled={target === null}
      onClick={() => onMove(target)}
      className="inline-flex h-9 w-7 items-center justify-center rounded-md hover:bg-secondary disabled:opacity-20"
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

// One pass, `number` in the lap: its row, and its details when it is the one open. `light` is the name of the LED
// light on its gate, if there is one.
function PassRow({ track, editing, index, number, light }) {
  const { plan, change } = track;
  const { selected, setSelected } = editing;
  const open = selected?.kind === "pass" && selected.index === index;
  const entry = plan.course[index];
  const obstacle = obstacleOf(plan, entry);
  const name = passName(plan, entry);
  const timed = timedAs(track, index);
  const onMove = (target) => {
    change(withSwapped(plan, index, target));
    if (open) setSelected({ kind: "pass", index: target });
    else if (selected?.index === target) setSelected({ kind: "pass", index });
  };
  return (
    <li data-open={open || undefined} className={`shadow-[0_1px_0_var(--secondary)] ${open ? "bg-muted shadow-[inset_3px_0_0_var(--selected)]" : ""}`}>
      <div className="flex items-center pr-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setSelected(open ? null : { kind: "pass", index })}
          className="grid min-h-10 min-w-0 flex-1 grid-cols-[20px_28px_minmax(0,1fr)_auto] items-center gap-2 py-1 pl-2.5 pr-1.5 text-left hover:bg-secondary"
        >
          <span className="text-right text-sm text-muted-foreground">{number}</span>
          <ObstacleIcon kind={obstacle.kind} high={obstacle.high} className={open ? "text-selected" : ""} />
          <span>
            <span className="block font-cond text-base font-semibold leading-tight">{name}</span>
            {timed && <span className="block text-xs leading-tight text-link">{timed}</span>}
          </span>
          {light && (
            <span title={`It has an LED light, ${light}`}>
              <Lightbulb size={16} role="img" aria-label="Has an LED light" className="text-muted-foreground" />
            </span>
          )}
        </button>
        {[-1, 1].map((step) => (
          <MoveButton key={step} step={step} name={name} target={moveTarget(plan, index, step)} onMove={onMove} />
        ))}
      </div>
      {open && <PassDetails key={entry.obstacle} track={track} editing={editing} index={index} />}
    </li>
  );
}

// The side column: the passes in flying order, one open at a time, and Add. Bends aren't in it, as nobody
// flies through one. `track` is useTrackEditor's and `editing` useCourseEditing's, and `lit` the names of the
// lights on its gates, by gateKey.
export default function CourseList({ track, editing, lit }) {
  const { plan } = track;
  const passes = passIndexes(plan);
  const sideRef = useRef(null);
  const openIndex = editing.selected?.kind === "pass" ? editing.selected.index : null;

  // Brings the pass opened from the map into view, scrolling this column and never the page.
  useEffect(() => {
    const side = sideRef.current;
    const row = side.querySelector("[data-open]");
    if (!row || side.scrollHeight <= side.clientHeight) return;
    const top = row.offsetTop - side.firstChild.offsetHeight;
    if (top < side.scrollTop || row.offsetTop + row.offsetHeight > side.scrollTop + side.clientHeight) side.scrollTop = top;
  }, [openIndex]);

  return (
    <div ref={sideRef} className="relative overscroll-contain bg-card roomy:overflow-y-auto">
      <ListTop plan={plan} editing={editing} />
      {passes.length > 0 ? (
        <ol>
          {passes.map((index, at) => (
            <PassRow key={index} track={track} editing={editing} index={index} number={at + 1} light={lit[gateKey(plan.course[index])]} />
          ))}
        </ol>
      ) : (
        <p className="p-3 text-sm text-muted-foreground">
          {plan.course.length ? "The line is drawn, with nothing on it to fly through yet. Click Add to put the gates, flags and tunnels on it." : "Nothing is drawn yet. Click Add, and start with the gate on the start/finish line. If you have saved this track before, click Saved tracks at the top of the page."}
        </p>
      )}
    </div>
  );
}
