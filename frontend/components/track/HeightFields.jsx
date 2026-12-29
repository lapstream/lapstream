import { inputClass } from "../ui/input";
import { FLAG_HEIGHTS, flagHeight, heightStep } from "./courseHeights";
import { withObstacle } from "./coursePlan";
import { Field, PlanSlider } from "./planFields";

// How high things are, for the side column. `track` is useTrackEditor's, with its size given.

// The most the height slider goes to, in metres: enough for a gate on a scaffold.
const MOST_RAISED = 6;

const STANDS = [
  ["legs", "Legs"],
  ["block", "Something solid, such as pallets or a lorry"],
  ["hung", "Cables, hung from above"],
];

// In their place on a track nobody has given a size.
export const NoHeights = () => <p className="text-xs text-faint-foreground">To set heights, open 3D and say how big the track is.</p>;

// How tall a flag is.
export function FlagHeight({ track, obstacle }) {
  const { plan, size, change } = track;
  const tall = flagHeight(obstacle, size.gate);
  const heights = FLAG_HEIGHTS.includes(tall) ? FLAG_HEIGHTS : [...FLAG_HEIGHTS, tall].sort((a, b) => a - b);
  return (
    <Field label="Height of the flag">
      <select className={inputClass} value={tall} onChange={(e) => change(withObstacle(plan, obstacle.id, { tall: Number(e.target.value) }))}>
        {heights.map((height) => (
          <option key={height} value={height}>
            {height} m
          </option>
        ))}
      </select>
    </Field>
  );
}

// How far off the ground a gate, a tunnel or a flag is, and what holds it there. A flag is always on something solid.
export function RaisedFields({ track, obstacle }) {
  const { plan, size, change } = track;
  const { id, kind, raised, stand } = obstacle;
  return (
    <>
      <PlanSlider
        track={track}
        label={`Height off the ground, ${raised.toFixed(1)} m`}
        value={raised}
        max={Math.max(MOST_RAISED, raised)}
        step={heightStep(size.gate)}
        changed={(next) => withObstacle(plan, id, { raised: next })}
      />
      {raised > 0 && kind !== "flag" && (
        <Field label="Held up by">
          <select className={inputClass} value={stand ?? "legs"} onChange={(e) => change(withObstacle(plan, id, { stand: e.target.value === "legs" ? undefined : e.target.value }))}>
            {STANDS.map(([value, words]) => (
              <option key={value} value={value}>
                {words}
              </option>
            ))}
          </select>
        </Field>
      )}
    </>
  );
}
