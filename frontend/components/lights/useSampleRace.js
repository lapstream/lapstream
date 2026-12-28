import { useCallback, useEffect, useState } from "react";
import { sampleAt } from "./sampleRace";

const EVERY_MS = 100;
const NONE = { moment: null, words: null, held: {} };

// Plays a race made up for the lights to follow on `course` (sampleRace.js): its `moment`, `words` and `held` while
// it is going, and the first two null otherwise.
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
  return { ...(now ?? NONE), start, stop: useCallback(() => setRun(null), []) };
}
