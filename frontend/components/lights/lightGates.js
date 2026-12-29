import { gateKey } from "@shared/leaderTrail.mjs";
import { openingCount } from "@shared/openings.mjs";
import { numbersOn, openingName, withoutGrid } from "../track/coursePlan";

// Every gate of the course a light can be on, in flying order: `{ key, at, label }`, `at` which gate, of which level
// of a stack or opening of a dive gate, and `label` its numbers in the lap, as Layout's list has them, and its name. One nobody flies through is last.
export function lightGates(plan) {
  const gates = withoutGrid(plan).flatMap((obstacle) =>
    Array.from({ length: openingCount(obstacle) }, (_, idx) => {
      const at = { obstacle: obstacle.id, level: idx + 1 };
      const numbers = numbersOn(plan, at.obstacle, at.level);
      const name = openingName(plan, at);
      return { key: gateKey(at), at, first: numbers[0] ?? Infinity, label: numbers.length ? `${numbers.join(", ")}. ${name}` : name };
    })
  );
  return gates.sort((a, b) => a.first - b.first);
}

// The gate a light is on, one of `gates`, or undefined for none, or one no longer on the course.
export const gateOf = (gates, { place, at }) => (place === "course" && at ? gates.find(({ key }) => key === gateKey(at)) : undefined);
