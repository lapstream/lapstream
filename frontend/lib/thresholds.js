// A pilot's threshold as the panel in their lane moves it. `own` is what the server says of it on one timer
// (server/services/timing/customThresholds.js): the default there, the range a custom one takes, theirs, and whether it is on.

// The threshold a pilot has now, on the timer or for the next race.
export const thresholdNow = ({ defaultThreshold, custom, on }) => (on ? custom : defaultThreshold);

// `value` a step down or up (`direction`, -1 or 1), stopping on the default on the way past it, or a pilot whose threshold isn't a
// whole number of steps from it could never be put back on it.
export function stepped(value, direction, step, { defaultThreshold, lowest, highest }) {
  const next = value + direction * step;
  const past = (value - defaultThreshold) * (next - defaultThreshold) < 0;
  return Math.min(highest, Math.max(lowest, past ? defaultThreshold : next));
}

// The slider's { min, max, step } for a pilot at `value`: finer than − and +, landing on the default, which is in the middle
// unless theirs is far above it.
export function sliderOf(value, step, { defaultThreshold, lowest, highest }) {
  const fine = Math.max(1, Math.round(step / 5));
  const below = Math.floor((defaultThreshold - lowest) / fine) * fine;
  return { min: defaultThreshold - below, max: Math.min(highest, Math.max(defaultThreshold + below, value)), step: fine };
}

// The thresholds a race was flown at on a timer slot, of all it had (`thresholds`, { atMs, value } in order), each once in a row: from the one it
// had at the start tone, as those tried before it judged no lap.
export function flownAt(thresholds, toneAtMs) {
  const atTone = thresholds.findLastIndex(({ atMs }) => toneAtMs === null || atMs <= toneAtMs);
  return thresholds
    .slice(Math.max(0, atTone))
    .map(({ value }) => value)
    .filter((value, idx, all) => value !== all[idx - 1]);
}
