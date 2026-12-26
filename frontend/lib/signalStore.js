// The Race control page's signal, which lib/raceTimeline.js draws: each reading's time and every
// timer slot's level, in time order. Kept in typed arrays that grow as readings come, so a
// 50-minute race (60,000 readings) draws without an object per reading.

// A LapRF has eight timer slots, and every reading has a level for each.
const TIMER_SLOTS = 8;

// A store of readings, each given as [atMs, level on timer slot 1, ..., timer slot 8] on the
// server's clock.
export function createSignalStore() {
  let size = 0;
  let times = new Float64Array(1024);
  let levels = new Float32Array(1024 * TIMER_SLOTS);

  // Room for `count` readings.
  function grow(count) {
    if (count <= times.length) return;
    const length = Math.max(count, times.length * 2);
    const moreTimes = new Float64Array(length);
    const moreLevels = new Float32Array(length * TIMER_SLOTS);
    moreTimes.set(times.subarray(0, size));
    moreLevels.set(levels.subarray(0, size * TIMER_SLOTS));
    times = moreTimes;
    levels = moreLevels;
  }

  // The first reading at or after `atMs`, or `size` with none.
  function indexAt(atMs) {
    let low = 0;
    let high = size;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (times[mid] < atMs) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  return {
    get size() {
      return size;
    },
    // Readings added in order. One no later than the last already here is a repeat (the history
    // and the live stream overlap) and is left out.
    add(readings) {
      grow(size + readings.length);
      for (const [atMs, ...rest] of readings) {
        if (size && atMs <= times[size - 1]) continue;
        times[size] = atMs;
        for (let column = 0; column < TIMER_SLOTS; column += 1) levels[size * TIMER_SLOTS + column] = rest[column] ?? NaN;
        size += 1;
      }
    },
    indexAt,
    timeAt: (idx) => times[idx],
    levelAt: (idx, column) => levels[idx * TIMER_SLOTS + column],
    lastAtMs: () => (size ? times[size - 1] : null),
    // The readings after `atMs`, in the shape `add` takes.
    since(atMs) {
      const readings = [];
      for (let idx = indexAt(atMs); idx < size; idx += 1) {
        if (times[idx] === atMs) continue;
        readings.push([times[idx], ...levels.subarray(idx * TIMER_SLOTS, (idx + 1) * TIMER_SLOTS)]);
      }
      return readings;
    },
  };
}

// The signal of every timer in a race: `of(split)` is a timer's store, 0 for the start/finish timer. `add`
// takes it as the server sends it, { readings, splits: [{ split, readings }] }, and `since(other)` gives, in
// the same shape, what is here after the last of each timer's in `other`.
export function createSignals() {
  const stores = new Map();
  const of = (split) => {
    if (!stores.has(split)) stores.set(split, createSignalStore());
    return stores.get(split);
  };
  return {
    of,
    add({ readings, splits }) {
      of(0).add(readings);
      splits.forEach((timer) => of(timer.split).add(timer.readings));
    },
    since(other) {
      const after = (split) => of(split).since(other.of(split).lastAtMs() ?? -Infinity);
      return { readings: after(0), splits: [...stores.keys()].filter((split) => split !== 0).map((split) => ({ split, readings: after(split) })) };
    },
  };
}
