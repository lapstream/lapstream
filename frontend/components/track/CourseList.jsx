import { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, Lightbulb, Plus } from "lucide-react";
import { gateKey } from "@shared/leaderTrail.mjs";
import { openingCount, levelsFlown } from "@shared/openings.mjs";
import { Button } from "../ui/button";
import { ROW_BAR } from "../ui/row-bar";
import { gridOf, kindName, moveTarget, notFlown, obstacleOf, passName, withSwapped } from "./coursePlan";
import ObstacleIcon from "./ObstacleIcon";
import { ControlPointDetails, PassDetails, StandingDetails } from "./PassDetails";

// What Add offers, with the words for a click on the map while it is chosen.
const THINGS = [
  { kind: "gate", high: 1, label: "Gate", one: "a gate" },
  { kind: "gate", high: 2, label: "Two gates, stacked", one: "two stacked gates" },
  { kind: "gate", high: 3, label: "Three gates, stacked", one: "three stacked gates" },
  { kind: "flag", high: 1, label: "Flag", one: "a flag" },
  { kind: "tunnel", high: 1, label: "Tunnel", one: "a tunnel" },
  { kind: "dive", high: 1, label: "Dive gate", one: "a dive gate" },
  { kind: "controlPoint", label: "Control point", one: "a control point" },
  { kind: "timingPoint", label: "Timing point", one: "a timing point" },
  { kind: "grid", high: 1, label: "Starting grid" },
];

// The name of a light on one of the openings of `obstacle` at `levels`, of `lit`, the names by gateKey.
const lightAt = (lit, { id }, levels) => levels.map((level) => lit[gateKey({ obstacle: id, level })]).find(Boolean);

// What clicking the map does while `adding`, a thing of THINGS, and whether it goes on doing it (`keep`). `open` is
// what is open in the list, which a control point goes after.
function addingWords({ kind, one }, plan, { keep, open }) {
  const { course } = plan;
  if (kind === "grid") return "Click the map where the drones take off.";
  if (kind === "timingPoint") return `Click the line ${keep ? "at each place" : "where"} a split timer can stand between two obstacles.`;
  if (!course.length) return `Click the map where the lap starts${keep ? `, then go on round it in the order it is flown. Each click puts ${one} there` : ""}.`;
  if (kind !== "controlPoint") return `Click the line to put ${one} there, or anywhere else to add it to the end of the lap. Click a control point to put it there instead.`;
  const after = open?.index === undefined ? "at the end of the lap" : `after ${course[open.index].obstacle ? passName(plan, course[open.index]) : "the control point"} that is open below`;
  return `Click the line to put one there, or an obstacle to put it just before that in the lap. Anywhere else, it goes ${after}.`;
}

// The list's heading, which stays in view: Add, what it offers, and what to do once something is chosen.
function ListTop({ plan, editing: { adding, setAdding, keepAdding, setKeepAdding, selected, setSelected } }) {
  const choose = (thing) => {
    setAdding(thing);
    if (thing.kind !== "controlPoint") setSelected(null);
  };
  return (
    <div className="sticky top-0 z-10 grid gap-2 bg-card px-3 py-2.5 shadow-[0_1px_0_var(--secondary)]">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 font-cond text-lg font-semibold leading-tight">Course, in flying order</h2>
        <Button tone={adding ? "plain" : "primary"} aria-expanded={adding === "menu"} onClick={() => (adding ? setAdding(null) : setAdding("menu"))}>
          {adding ? (
            adding === "menu" || !keepAdding ? "Cancel" : "Done"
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
          {THINGS.filter(({ kind }) => kind !== "grid" || !gridOf(plan)).map((thing) => (
            <Button key={thing.label} className="h-auto min-h-9 justify-start whitespace-normal px-2 py-1 text-left leading-tight" onClick={() => choose(thing)}>
              <ObstacleIcon kind={thing.kind} high={thing.high} />
              {thing.label}
            </Button>
          ))}
        </div>
      )}
      {adding && adding !== "menu" && <p className="rounded-md bg-primary/25 px-2.5 py-2 text-sm">{addingWords(adding, plan, { keep: keepAdding, open: selected })}</p>}
      {adding && adding.kind !== "grid" && (
        <label className="flex cursor-pointer items-center gap-2.5 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-primary" checked={keepAdding} onChange={(e) => setKeepAdding(e.target.checked)} />
          Keep adding until I click Done
        </label>
      )}
    </div>
  );
}

// What the timing calls the place the pass at `index` is at, or null for nowhere a timer can stand.
function timedAs({ plan, line }, index) {
  if (index === 0) return "Start/finish line";
  const number = line.timingPoints.findIndex(({ id }) => id === plan.course[index].timingPoint) + 1;
  return number ? `Timing point ${number}` : null;
}

// Changes the entry `name` over with its neighbour `step` along, or is off where it can't.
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

// A row in the list for an obstacle or a control point (`thing`, its kind and how many high), and its `details` when it is
// the one open: `number` its place among the obstacles of the lap, `note` a line under its name and `light` the name of the LED light on it, for those that have one, and `children` more buttons.
function Row({ thing, name, number, note, light, open, onToggle, details, children }) {
  return (
    <li data-open={open || undefined} className={`shadow-[0_1px_0_var(--secondary)] ${open ? `bg-muted ${ROW_BAR}` : ""}`}>
      <div className="flex items-center pr-1.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="grid min-h-10 min-w-0 flex-1 grid-cols-[20px_28px_minmax(0,1fr)_auto] items-center gap-2 py-1 pl-2.5 pr-1.5 text-left hover:bg-secondary"
        >
          <span className="text-right text-sm text-muted-foreground">{number}</span>
          <ObstacleIcon kind={thing.kind} high={thing.high} className={open ? "text-selected" : ""} />
          <span>
            <span className="block font-cond text-base font-semibold leading-tight">{name}</span>
            {note && <span className="block text-xs leading-tight text-link">{note}</span>}
          </span>
          {light && (
            <span title={`It has an LED light, ${light}`}>
              <Lightbulb size={16} role="img" aria-label="Has an LED light" className="text-muted-foreground" />
            </span>
          )}
        </button>
        {children}
      </div>
      {open && details}
    </li>
  );
}

// What a row shows of the entry at `index` of the course, as Row's props. Control points have no number, as nobody flies
// through one.
function rowOf(track, index) {
  const { plan } = track;
  const entry = plan.course[index];
  const timed = timedAs(track, index);
  if (entry.controlPoint) {
    const height = entry.height === undefined ? null : `${entry.height.toFixed(1)} m up`;
    return { kind: "controlPoint", thing: { kind: "controlPoint" }, name: "Control point", note: [timed, height].filter(Boolean).join(", ") };
  }
  const number = plan.course.slice(0, index + 1).filter(({ obstacle }) => obstacle).length;
  return { kind: "pass", thing: obstacleOf(plan, entry), name: passName(plan, entry), number, note: timed };
}

// One entry of the lap, a pass or a control point.
function EntryRow({ track, editing, index, light }) {
  const { plan, change } = track;
  const { selected, setSelected } = editing;
  const { kind, ...row } = rowOf(track, index);
  const open = selected?.kind === kind && selected.index === index;
  const Details = kind === "pass" ? PassDetails : ControlPointDetails;
  // What is open stays open, wherever it goes.
  const onMove = (target) => {
    change(withSwapped(plan, index, target));
    const now = { [index]: target, [target]: index }[selected?.index];
    if (now !== undefined) setSelected({ ...selected, index: now });
  };
  return (
    <Row
      {...{ ...row, light, open }}
      onToggle={() => setSelected(open ? null : { kind, index })}
      details={<Details key={plan.course[index].obstacle} track={track} editing={editing} index={index} />}
    >
      {[-1, 1].map((step) => (
        <MoveButton key={step} step={step} name={row.name} target={moveTarget(plan, index, step)} onMove={onMove} />
      ))}
    </Row>
  );
}

// The starting grid, over the lap, as that is where a race begins.
function GridRow({ track, editing }) {
  const { selected, setSelected } = editing;
  const grid = gridOf(track.plan);
  if (!grid) return null;
  const open = selected?.kind === "obstacle" && selected.id === grid.id;
  return (
    <ul aria-label="Before the lap">
      <Row
        {...{ thing: grid, name: grid.name || kindName(grid), open }}
        onToggle={() => setSelected(open ? null : { kind: "obstacle", id: grid.id })}
        details={<StandingDetails track={track} editing={editing} obstacle={grid} />}
      />
    </ul>
  );
}

// The obstacles that only stand there, under the lap.
function Standing({ track, editing, lit }) {
  const { selected, setSelected } = editing;
  const standing = notFlown(track.plan);
  if (!standing.length) return null;
  return (
    <>
      <h3 className="px-3 pb-1 pt-4 text-sm font-semibold text-muted-foreground">Not part of the lap</h3>
      <ul aria-label="Not part of the lap">
        {standing.map((obstacle) => {
          const { id } = obstacle;
          const open = selected?.kind === "obstacle" && selected.id === id;
          const light = lightAt(lit, obstacle, Array.from({ length: openingCount(obstacle) }, (_, idx) => idx + 1));
          return (
            <Row
              key={id}
              {...{ thing: obstacle, name: obstacle.name || kindName(obstacle), light, open }}
              onToggle={() => setSelected(open ? null : { kind: "obstacle", id })}
              details={<StandingDetails track={track} editing={editing} obstacle={obstacle} />}
            />
          );
        })}
      </ul>
    </>
  );
}

// The side column: the lap in flying order, then what isn't part of it, one open at a time, and Add. `track` is useTrackEditor's and `editing` useCourseEditing's, and `lit` the names of the
// lights on its gates, by gateKey.
export default function CourseList({ track, editing, lit }) {
  const { plan } = track;
  const sideRef = useRef(null);
  const { kind, index: openIndex, id: openId } = editing.selected ?? {};

  // Brings the one opened from the map into view, scrolling this column and never the page.
  useEffect(() => {
    const side = sideRef.current;
    const row = side.querySelector("[data-open]");
    if (!row || side.scrollHeight <= side.clientHeight) return;
    const top = row.offsetTop - side.firstChild.offsetHeight;
    if (top < side.scrollTop || row.offsetTop + row.offsetHeight > side.scrollTop + side.clientHeight) side.scrollTop = top;
  }, [kind, openIndex, openId]);

  return (
    <div ref={sideRef} className="relative overscroll-contain bg-card roomy:overflow-y-auto">
      <ListTop plan={plan} editing={editing} />
      <GridRow track={track} editing={editing} />
      {plan.course.length > 0 ? (
        <ol>
          {plan.course.map((entry, index) => (
            <EntryRow key={index} track={track} editing={editing} index={index} light={entry.obstacle && lightAt(lit, obstacleOf(plan, entry), levelsFlown(obstacleOf(plan, entry), entry.level))} />
          ))}
        </ol>
      ) : (
        <p className="p-3 text-sm text-muted-foreground">
          Nothing is drawn yet. Click Add, and start with the gate on the start/finish line. If you have saved this track before, click Saved tracks at the top of the page.
        </p>
      )}
      <Standing track={track} editing={editing} lit={lit} />
    </div>
  );
}
