import { useCallback, useEffect, useState } from "react";
import { dronesAt, sampleAt } from "@shared/sampleRace.mjs";

const EVERY_MS = 100;
const NONE = { moment: null, words: null, held: {}, race: null };

// Plays a race made up for the lights to follow on `course` (sampleRace.mjs): its `moment`, `words` and `held` while
// it is going, and the first two null otherwise. `race` is `{ began }`, by performance.now(), or null. `drones()` is where its drones are at that very moment (dronesAt), which a
// picture asks for as it draws, or null when none is going.
export default function useSampleRace(course) {
  const [run, setRun] = useState(null);
  const now = run ? sampleAt(run.now - run.began, course) : null;
  const going = Boolean(now);
  useEffect(() => {
    if (!going) return undefined;
    const timer = setInterval(() => setRun((was) => was && { ...was, now: performance.now() }), EVERY_MS);
    return () => clearInterval(timer);
  }, [going]);
  const start = useCallback(() => {
    const began = performance.now();
    setRun({ began, now: began });
  }, []);
  const began = going ? run.began : null;
  const drones = useCallback(() => (began === null ? null : dronesAt(performance.now() - began)), [began]);
  return { ...(now ? { ...now, race: run } : NONE), drones, start, stop: useCallback(() => setRun(null), []) };
}
