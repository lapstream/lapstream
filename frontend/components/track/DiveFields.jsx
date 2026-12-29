import { inputClass } from "../ui/input";
import { USUAL_GATE, diveHeight, heightStep, usualRise } from "./courseHeights";
import { comingTo, withDiveFlown, withObstacle } from "./coursePlan";
import { sidesOf } from "./diveGate";
import { Field, PlanSlider } from "./planFields";

// What is set of a dive gate, for the side column. `track` is useTrackEditor's.

// The most the height sliders go to, in metres.
const MOST_TALL = 6;

function Choice({ label, value, options, onChange }) {
  return (
    <Field label={label}>
      <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([option, words]) => (
          <option key={option} value={option}>
            {words}
          </option>
        ))}
      </select>
    </Field>
  );
}

// How the pass `entry` at `index` goes through the dive gate `obstacle`: which way, and by which side.
export function FlownThrough({ track, index, entry, obstacle }) {
  const { plan, aspect, change } = track;
  const { id, side } = obstacle;
  const { flown } = entry;
  const setSide = (value) => change(withObstacle(plan, id, { side: value === "" ? undefined : Number(value) }));
  return (
    <>
      <Choice
        label="Flown"
        value={flown}
        options={[
          ["down", "Down, in through the top"],
          ["up", "Up, out through the top"],
        ]}
        onChange={(next) => change(withDiveFlown(plan, index, next))}
      />
      <Choice label={flown === "down" ? "Leave through" : "Enter through"} value={side ?? ""} options={[["", "Any side"], ...sidesOf(obstacle, flown, comingTo(plan, index, aspect))]} onChange={setSide} />
      <TopShape track={track} obstacle={obstacle} />
    </>
  );
}

// Whether its top is flat. A sloped one is nearly always flown by the tall opening under its high side, so it starts with that.
function TopShape({ track, obstacle }) {
  const { plan, size, change } = track;
  const { id, rise } = obstacle;
  const shape = (value) => (value === "flat" ? { rise: undefined } : { rise: usualRise(size?.gate ?? USUAL_GATE), side: 0 });
  return (
    <Choice
      label="Top"
      value={rise ? "sloped" : "flat"}
      options={[
        ["flat", "Flat"],
        ["sloped", "Sloped, with one side higher"],
      ]}
      onChange={(value) => change(withObstacle(plan, id, shape(value)))}
    />
  );
}

// How high its top is, on a track with a size, and its high side if it has one, which goes up and down with it.
export function DiveHeights({ track, obstacle }) {
  const { plan, size } = track;
  const { id, rise } = obstacle;
  const step = heightStep(size.gate);
  const tall = diveHeight(obstacle, size.gate);
  const most = Math.max(MOST_TALL, tall + (rise ?? 0));
  const slider = (label, value, changes) => (
    <PlanSlider track={track} label={`${label}, ${value.toFixed(1)} m`} value={value} min={step} max={most} step={step} changed={(next) => withObstacle(plan, id, changes(next))} />
  );
  return (
    <>
      {slider(rise ? "Height of the low side" : "Height of the top", tall, (next) => ({ tall: next }))}
      {rise && slider("Height of the high side", tall + rise, (next) => ({ tall, rise: Math.max(step, Number((next - tall).toFixed(2))) }))}
    </>
  );
}
