import { useRef } from "react";
import { REACH, SAMPLES_PER_PLACE, nearestOnOutline, wayThrough } from "@shared/trackLine.mjs";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { lineHeights } from "./courseHeights";
import {
  STACKED, TURN_STEP, WAYS_ROUND, facingTheLap, howFlown, indexOnLine, kindName, levelName, obstacleOf, turnedAt, withEntry, withFlownAgain, withObstacle, withPassAt, withTimingPointAt, withoutPasses,
} from "./coursePlan";

function Field({ label, children }) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Tick({ label, hint, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-sm">
      <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        <span className="block text-xs text-faint-foreground">{hint}</span>
      </span>
    </label>
  );
}

// The most the height slider goes to, in metres: enough for a gate on a scaffold, and fine enough for one on a box.
const MOST_RAISED = 6;

// The heights a flag can be, in metres: the usual sizes, from an indoor one to the tallest feather flag.
const FLAG_HEIGHTS = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 6];

const capital = (word) => word[0].toUpperCase() + word.slice(1);

// How many are stacked, and in a stack which of them the pass `entry` goes through, if it is one that is open.
// `obstacle` is a gate.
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
      {entry && obstacle.high > 1 && (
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

// How tall a flag is. One nobody has given a height goes by the gates.
function FlagHeight({ track, obstacle }) {
  const { plan, size, change } = track;
  const { id, tall } = obstacle;
  const heights = FLAG_HEIGHTS.includes(tall) || !tall ? FLAG_HEIGHTS : [...FLAG_HEIGHTS, tall].sort((a, b) => a - b);
  return (
    <Field label="Height of the flag">
      <select className={inputClass} value={tall ?? ""} onChange={(e) => change(withObstacle(plan, id, { tall: Number(e.target.value) || undefined }))}>
        <option value="">Twice as tall as a gate ({(size.gate * 2).toFixed(1)} m)</option>
        {heights.map((height) => (
          <option key={height} value={height}>
            {height} m
          </option>
        ))}
      </select>
    </Field>
  );
}

// A slider for something of the course's, `changed(value)` being the plan with it there: one Undo for each go at it.
function PlanSlider({ track, label, value, min = 0, max, step, changed }) {
  const held = useRef(false);
  const letGo = () => {
    held.current = false;
  };
  const slide = (next) => {
    if (!held.current) track.remember();
    held.current = true;
    track.edit(changed(next));
  };
  return (
    <Field label={label}>
      <input
        type="range"
        min={min}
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

// How far from the flag the pass `entry` at `index` goes round it, from nearly touching to as wide as a loop gets. In metres
// once the track has a size.
function FlagDistance({ track, index, entry }) {
  const { plan, size, aspect } = track;
  const reach = entry.reach ?? REACH.flag;
  const metres = size && `, ${(reach * Math.min(size.width, size.width / aspect)).toFixed(1)} m`;
  return (
    <PlanSlider
      track={track}
      label={`Distance from the flag${metres ?? ""}`}
      value={reach}
      min={0.01}
      max={Math.max(0.12, reach)}
      step={0.002}
      changed={(next) => withEntry(plan, index, { reach: next })}
    />
  );
}

// Keeps the obstacle `id` as it has been set by hand, however the course round it is still being put down.
function setByHand({ turning }, id) {
  turning.current = turning.current.filter((other) => other !== id);
}

// How the pass `entry` at `index` goes round its flag. Whether that is all the way can't be told from where things stand:
// the same places are right for a line that only goes by.
function RoundTheFlag({ track, editing, index, entry }) {
  const { plan, change } = track;
  const set = (changes) => {
    setByHand(editing, entry.obstacle);
    change(withEntry(plan, index, changes));
  };
  return (
    <>
      <Field label="Keep the flag">
        <select className={inputClass} value={entry.flown} onChange={(e) => set({ flown: e.target.value })}>
          {WAYS_ROUND.map(([flown, words]) => (
            <option key={flown} value={flown}>
              {words}
            </option>
          ))}
        </select>
      </Field>
      <Tick label="Go all the way round it" hint="Untick this to go past it by the shortest way." checked={Boolean(entry.round)} onChange={(wanted) => set({ round: wanted || undefined })} />
      <FlagDistance track={track} index={index} entry={entry} />
    </>
  );
}

// Which way the obstacle stands.
function Orientation({ track, editing, obstacle }) {
  const { id, orientation } = obstacle;
  const changed = (next) => {
    setByHand(editing, id);
    return withObstacle(track.plan, id, { orientation: next });
  };
  return (
    <PlanSlider
      track={track}
      label={`Orientation, ${orientation}°`}
      value={orientation}
      max={360 - TURN_STEP}
      step={TURN_STEP}
      changed={changed}
    />
  );
}

// What is set of an obstacle itself, for all its passes. `entry`, at `index` of the course, is the pass that is open, if
// it has one, and `children` what is set of that.
function ObstacleFields({ track, editing, obstacle, entry, index, children }) {
  const { plan, change } = track;
  const rename = (name) => name !== obstacle.name && change(withObstacle(plan, obstacle.id, { name }));
  return (
    <>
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
      {children}
      {!(obstacle.kind === "flag" && entry) && <Orientation track={track} editing={editing} obstacle={obstacle} />}
      {editing.in3D && track.size && obstacle.kind === "flag" && <FlagHeight track={track} obstacle={obstacle} />}
      {editing.in3D && obstacle.kind === "gate" && (
        <PlanSlider
          track={track}
          label={`Height off the ground, ${obstacle.raised.toFixed(1)} m`}
          value={obstacle.raised}
          max={Math.max(MOST_RAISED, obstacle.raised)}
          step={0.1}
          changed={(raised) => withObstacle(plan, obstacle.id, { raised })}
        />
      )}
    </>
  );
}

// Whether the lap flies the obstacle at all. One put back goes in where the line runs nearest to it.
function PartOfTheLap({ track, editing, obstacle, flown }) {
  const { plan, line, aspect, change } = track;
  const { turning, setSelected } = editing;
  const { id, kind, at } = obstacle;
  const leave = () => {
    setByHand(editing, id);
    const index = plan.course.findIndex((entry) => entry.obstacle === id);
    const next = withoutPasses(plan, id);
    change(facingTheLap(next, turnedAt(next, index, turning.current), aspect));
    setSelected({ kind: "obstacle", id });
  };
  const join = () => {
    const index = line.outline ? indexOnLine(line, nearestOnOutline(line.outline, [at[0] * aspect, at[1]])) : plan.course.length;
    const joined = withPassAt(plan, id, index);
    change(kind === "flag" ? facingTheLap(joined, [id], aspect) : joined);
    setSelected({ kind: "pass", index });
  };
  return (
    <Tick
      label="Part of the lap"
      hint={flown ? "Untick this if it only marks the way, and the line shouldn't go to it." : "Tick this to have the line go to it."}
      checked={flown}
      onChange={(wanted) => (wanted ? join() : leave())}
    />
  );
}

// The pass at `index` of the course, open in the list: its obstacle, which all its passes share, and how this one
// is flown. `track` is useTrackEditor's and `editing` useCourseEditing's.
export function PassDetails({ track, editing, index }) {
  const { plan, aspect, change } = track;
  const entry = plan.course[index];
  const obstacle = obstacleOf(plan, entry);
  const flyAgain = () => {
    change(withFlownAgain(plan, index));
    editing.setSelected({ kind: "pass", index: plan.course.length });
  };
  return (
    <div className="grid gap-3 px-4 pb-4 pt-1">
      <p className="text-sm text-muted-foreground">{howFlown(plan, index)}</p>
      <ObstacleFields track={track} editing={editing} obstacle={obstacle} entry={entry} index={index}>
        {obstacle.kind === "flag" && <RoundTheFlag track={track} editing={editing} index={index} entry={entry} />}
        {obstacle.kind !== "flag" && !wayThrough(plan, index, aspect) && (
          <Tick
            label="Flown the other way"
            hint="The course could go through it either way here."
            checked={entry.flown === "back"}
            onChange={(back) => change(withEntry(plan, index, { flown: back ? "back" : "through" }))}
          />
        )}
      </ObstacleFields>
      <PartOfTheLap track={track} editing={editing} obstacle={obstacle} flown />
      {index > 0 && (
        <Tick
          label="A split timer can stand here"
          hint="You choose which timer on the Timing page."
          checked={Boolean(entry.timingPoint)}
          onChange={(wanted) => change(withTimingPointAt(plan, index, wanted))}
        />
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

// An obstacle that isn't part of the lap, or the starting grid, open in the list.
export function StandingDetails({ track, editing, obstacle }) {
  const isGrid = obstacle.kind === "grid";
  return (
    <div className="grid gap-3 px-4 pb-4 pt-1">
      <p className="text-sm text-muted-foreground">{isGrid ? "The drones take off from here, the way the arrow points." : "It stands on the track, but the line doesn't go to it."}</p>
      <ObstacleFields track={track} editing={editing} obstacle={obstacle} />
      {!isGrid && <PartOfTheLap track={track} editing={editing} obstacle={obstacle} flown={false} />}
      <Button tone="danger" className="justify-self-end" onClick={editing.remove}>
        Remove
      </Button>
    </div>
  );
}

// The most the slider goes to for a control point, in metres: over a tall flag, or a stack of outdoor gates.
const MOST_UP = 12;

// How high the line is at the control point `entry`, at `index`: a slider in 3D, where it can be seen. Until it is moved the
// line is as high there as what it is between makes it.
function PointHeight({ track, index, entry }) {
  const { plan, line, size, change } = track;
  const height = entry.height ?? (line.outline ? lineHeights(plan, line, size.gate)[line.marks[index] * SAMPLES_PER_PLACE] : 0);
  return (
    <>
      <PlanSlider
        track={track}
        label={`Height, ${height.toFixed(1)} m`}
        value={height}
        max={Math.max(MOST_UP, height)}
        step={0.1}
        changed={(next) => withEntry(plan, index, { height: next })}
      />
      {entry.height !== undefined && (
        <Button className="justify-self-start" onClick={() => change(withEntry(plan, index, { height: undefined }))}>
          Let the line set the height
        </Button>
      )}
    </>
  );
}

// The control point at `index` of the course, open in the list.
export function ControlPointDetails({ track, editing, index }) {
  const entry = track.plan.course[index];
  const in3D = editing.in3D && track.size;
  return (
    <div className="grid gap-3 px-4 pb-4 pt-1">
      <p className="text-sm text-muted-foreground">The line goes through this point. Drag it on the map to move it{in3D ? "" : ", and use 3D to set its height"}.</p>
      {in3D && <PointHeight track={track} index={index} entry={entry} />}
      <Button tone="danger" className="justify-self-end" onClick={editing.remove}>
        Remove
      </Button>
    </div>
  );
}
