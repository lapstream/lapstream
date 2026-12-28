import { useCallback, useEffect, useState } from "react";
import { START_MS } from "@shared/looks.mjs";

// A race made short enough to watch: each moment, how long it lasts, and what is happening.
const SAMPLE = [
  ["ready", 3000, "The race is staged."],
  ["countdown", 3000, "Counting down."],
  ["start", START_MS, "The tone has sounded."],
  ["racing", 7000, "The pilots are racing."],
  ["finish", 5000, "The race has ended."],
];

// Plays the moments of a race in turn: `moment` and its `words` while one is going, null otherwise.
export default function useSampleRace() {
  const [at, setAt] = useState(null);
  useEffect(() => {
    if (at === null) return undefined;
    const timer = setTimeout(() => setAt(at + 1 < SAMPLE.length ? at + 1 : null), SAMPLE[at][1]);
    return () => clearTimeout(timer);
  }, [at]);
  const [moment, , words] = SAMPLE[at] ?? [null, 0, null];
  return { moment, words, start: useCallback(() => setAt(0), []), stop: useCallback(() => setAt(null), []) };
}
