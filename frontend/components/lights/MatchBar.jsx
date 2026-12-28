import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { gateOf } from "./lightGates";
import { lightName } from "./words";

// Over the picture while lights are being matched to `gates` (lightGates.js): which one is flashing, and saying
// which gate it is on without the picture. `matching` is useMatching's.
export default function MatchBar({ matching, gates }) {
  const { light, number, count } = matching;
  const now = gateOf(gates, light);
  return (
    <section aria-label="Matching lights to gates" className="grid w-full max-w-xl gap-2 rounded-lg bg-popover p-3 text-sm shadow-2xl ring-1 ring-secondary">
      <p>
        <b>{lightName(light)} is flashing.</b> Look for it on the course, then click its gate here in the picture. ({number} of {count})
        {now && <span className="block text-muted-foreground">Last matched to: {now.label}</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Or choose its gate from a list" className={`${inputClass} max-w-60 flex-1`} value="" onChange={(e) => matching.put(gates.find(({ key }) => key === e.target.value).at)}>
          <option value="">Or choose it from a list</option>
          {gates.map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <Button onClick={matching.skip}>Skip this light</Button>
        <Button className="ml-auto" onClick={matching.stop}>
          Stop matching
        </Button>
      </div>
    </section>
  );
}
