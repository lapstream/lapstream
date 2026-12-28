import { useRef } from "react";
import { pointAlong } from "@/lib/trackPath";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { STACKED, TURN_STEP, flownOptions, howFlown, kindName, levelName, obstacleOf, withEntry, withFlownAgain, withObstacle, withTimingPointAt } from "./coursePlan";

function Field({ label, children }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

// The most the height slider goes to, in metres: enough for a gate on a scaffold, and fine enough for one on a box.
const MOST_RAISED = 6;

const capital = (word) => word[0].toUpperCase() + word.slice(1);

// Which side of the pilot the flag is on as they pass it, at `along` round the line.
function flagSide({ outline }, along, [x, y]) {
  if (!outline) return "left";
  const at = pointAlong(outline, along);
  const cross = Math.cos(at.angle) * (y - at.y) - Math.sin(at.angle) * (x * outline.aspect - at.x);
  return cross > 0 ? "right" : "left";
}

// How many are stacked, and in a stack which of them this pass goes through. `obstacle` is a gate.
function StackFields({ track, index, entry, obstacle }) {
  const { plan, change } = track;
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <Field label="Stacked">
        <select className={inputClass} value={obstacle.high} onChange={(e) => change(withObstacle(plan, obstacle.id, { high: Number(e.target.value) }))}>
          {STACKED.map((high) => (
            <option key={high} value={high}>
              {high} high
            </option>
          ))}
        </select>
      </Field>
      {obstacle.high > 1 && (
        <Field label="Fly through">
          <select className={inputClass} value={entry.level} onChange={(e) => change(withEntry(plan, index, { level: Number(e.target.value) }))}>
            {STACKED.slice(0, obstacle.high).map((level) => (
              <option key={level} value={level}>
                {capital(levelName(level, obstacle.high))}
              </option>
            ))}
          </select>
        </Field>
      )}
    </div>
  );
}

// A slider for something of the obstacle's, `changes(value)` being what it is now: one Undo for each go at it.
function ObstacleSlider({ track, obstacle, label, value, max, step, changes }) {
  const held = useRef(false);
  const letGo = () => {
    held.current = false;
  };
  const slide = (next) => {
    if (!held.current) track.remember();
    held.current = true;
    track.edit(withObstacle(track.plan, obstacle.id, changes(next)));
  };
  return (
    <Field label={label}>
      <input
        type="range"
        min={0}
        max={max}
        step={step}
        value={value}
        onChange={(e) => slide(Number(e.target.value))}
        onPointerUp={letGo}
        onKeyUp={letGo}
        onBlur={letGo}
        className="w-full accent-primary"
      />
    </Field>
  );
}

// Which way the obstacle stands. Once turned by hand it stays that way, however the course round it is still being
// put down.
function Orientation({ track, editing, obstacle }) {
  const { id, kind, orientation } = obstacle;
  const changes = (next) => {
    editing.turning.current = editing.turning.current.filter((other) => other !== id);
    return { orientation: next };
  };
  return (
    <ObstacleSlider
      track={track}
      obstacle={obstacle}
      label={`${kind === "flag" ? "Side it is passed on" : "Orientation"}, ${orientation}°`}
      value={orientation}
      max={360 - TURN_STEP}
      step={TURN_STEP}
      changes={changes}
    />
  );
}

// The pass at `index` of the course, open in the list: its obstacle, which all its passes share, and how this one
// is flown. `track` is useTrackEditor's and `editing` useCourseEditing's.
export default function PassDetails({ track, editing, index }) {
  const { plan, line, change } = track;
  const entry = plan.course[index];
  const obstacle = obstacleOf(plan, entry);
  const ways = flownOptions(obstacle.kind);
  const rename = (name) => name !== obstacle.name && change(withObstacle(plan, obstacle.id, { name }));
  const flyAgain = () => {
    change(withFlownAgain(plan, index));
    editing.setSelected({ kind: "pass", index: plan.course.length });
  };
  return (
    <div className="grid gap-3 px-4 pb-4 pt-1">
      <p className="text-sm text-muted-foreground">{howFlown(plan, entry, flagSide(line, line.alongs[index], obstacle.at))}</p>
      <Field label="Name">
        <input
          key={obstacle.name}
          type="text"
          maxLength={60}
          className={inputClass}
          defaultValue={obstacle.name}
          placeholder={kindName(obstacle)}
          onBlur={(e) => rename(e.target.value.trim())}
          onKeyDown={(e) => e.key === "Enter" && e.target.blur()}
        />
      </Field>
      {obstacle.kind === "gate" && <StackFields track={track} index={index} entry={entry} obstacle={obstacle} />}
      {ways.length > 1 && (
        <Field label="Direction flown">
          <select className={inputClass} value={entry.flown} onChange={(e) => change(withEntry(plan, index, { flown: e.target.value }))}>
            {ways.map(([flown, words]) => (
              <option key={flown} value={flown}>
                {words}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Orientation track={track} editing={editing} obstacle={obstacle} />
      {editing.in3D && obstacle.kind === "gate" && (
        <ObstacleSlider
          track={track}
          obstacle={obstacle}
          label={`Height off the ground, ${obstacle.raised.toFixed(1)} m`}
          value={obstacle.raised}
          max={Math.max(MOST_RAISED, obstacle.raised)}
          step={0.1}
          changes={(raised) => ({ raised })}
        />
      )}
      {index > 0 && (
        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={Boolean(entry.timingPoint)} onChange={(e) => change(withTimingPointAt(plan, index, e.target.checked))} />
          <span>
            A split timer can stand here
            <span className="block text-xs text-faint-foreground">You choose which timer on the Timing page.</span>
          </span>
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={flyAgain}>Fly it again later in the lap</Button>
        <Button tone="danger" className="ml-auto" onClick={editing.remove}>
          Remove
        </Button>
      </div>
    </div>
  );
}
