// The race timeline on the Race control page (docs/design/race-control.md, "The Race control
// page"; its design in the same doc, "The race timeline"): one lane per pilot
// on one time axis, each with its timer slot's signal, its threshold, the timer's detections and
// a flag on each pass that counts. Everything here is drawing: what counts, and every lap and
// result, is the server's (race control's status).

// The lanes' signal scale, in the timer's units (ADC codes on the LapRF): one scale for every
// lane, so the heights compare. The club V1's backgrounds sit near 850 to 1000,
// and a pass rises 1000 to 1700 above them.
const SIGNAL_RANGE = [700, 2900];
// A lane's rows: the flags' tabs above the plot, the lap times below it.
export const LANE_TABS = 26;
export const LANE_TIMES = 22;
// A lane's height: the mock-up's when there's room, shrinking to fit the screen down to the
// least that still shows the flags, a signal and the lap times, and past that the lanes scroll
//.
const LANE_HEIGHTS = [80, 134];
export const LANE_GAP = 6;
// Before the tone the lanes show the last 15 seconds, live, as the pilots power up on the pads.
const BEFORE_TONE_MS = 15000;
// The live view grows from a minute to two and a half, then scrolls.
const LIVE_SPAN_MS = 145000;
const LIVE_MIN_MS = 60000;
const AHEAD_MS = 5000;
// The time axis's tick steps, in seconds; the first that leaves 84 px between ticks is used.
const TICK_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
const TICK_ROOM_PX = 84;
// The narrowest view, so zooming in stops at a couple of seconds across.
const MIN_SPAN_MS = 2000;
// Readings further apart than this are a gap in the signal (the timer quiet), not a line.
const GAP_MS = 200;

// How tall each lane is for `count` lanes in `available` px, and whether the lanes must scroll.
export function laneHeight(count, available) {
  const [low, high] = LANE_HEIGHTS;
  if (!count) return { height: high, scrolls: false };
  const share = Math.floor((available - LANE_GAP * (count - 1)) / count);
  return { height: Math.min(high, Math.max(low, share)), scrolls: share < low };
}

// A race time as "1:05.3": `ms` from the tone, to `places` decimal places, "−" before it.
export function formatRaceTime(ms, places = 1) {
  const scale = 10 ** places;
  const whole = Math.round(Math.abs(ms) / 1000 * scale) / scale;
  const minutes = Math.floor(whole / 60);
  const seconds = (whole - minutes * 60).toFixed(places).padStart(places ? 3 + places : 2, "0");
  return `${ms < 0 && whole > 0 ? "−" : ""}${minutes}:${seconds}`;
}

// A lap or a gap between two flags: "31.25" under a minute, "1:02.50" over it.
export const formatSpan = (ms) => (ms < 60000 ? (ms / 1000).toFixed(2) : formatRaceTime(ms, 2));

// Where the race's time runs from, and to: from 15 seconds before the tone, to 5 seconds past
// the end, or past now while it is being raced (a minute at least). Before the tone, the last 15
// seconds. All times are on the server's clock, in ms.
export function extentOf({ toneAtMs, endAtMs, nowMs }) {
  if (toneAtMs === null) return [nowMs - BEFORE_TONE_MS, nowMs + 600];
  if (endAtMs !== null) return [toneAtMs - BEFORE_TONE_MS, endAtMs + AHEAD_MS];
  return [toneAtMs - BEFORE_TONE_MS, Math.max(nowMs + AHEAD_MS, toneAtMs + LIVE_MIN_MS)];
}

// The whole race, with a little either side: what Fit shows.
function fitView({ toneAtMs, endAtMs, nowMs }) {
  if (toneAtMs === null) return extentOf({ toneAtMs, endAtMs, nowMs });
  if (endAtMs !== null) return [toneAtMs - 3000, endAtMs + 3000];
  return [toneAtMs - 3000, Math.max(nowMs + AHEAD_MS, toneAtMs + 20000)];
}

// What following the race live shows: a minute from just before the tone, growing with the race
// to two and a half minutes, then the newest two and a half minutes. Once it has ended, all of it.
export function liveView({ toneAtMs, endAtMs, nowMs }) {
  if (toneAtMs === null || endAtMs !== null) return fitView({ toneAtMs, endAtMs, nowMs });
  const raced = nowMs - toneAtMs;
  if (raced < LIVE_SPAN_MS) return [toneAtMs - AHEAD_MS, toneAtMs + Math.max(LIVE_MIN_MS, raced + AHEAD_MS)];
  return [nowMs - LIVE_SPAN_MS, nowMs + AHEAD_MS];
}

// `view` kept inside `extent`, and no narrower than a couple of seconds.
export function clampView([from, to], [first, last]) {
  const span = Math.max(MIN_SPAN_MS, Math.min(to - from, last - first));
  const start = Math.min(Math.max(from, first), last - span);
  return [start, start + span];
}

// `view` zoomed by `factor` (under 1 zooms in) about `atMs`, kept inside `extent`.
export function zoomView([from, to], factor, atMs, extent) {
  const span = (to - from) * factor;
  const start = atMs - ((atMs - from) / (to - from)) * span;
  return clampView([start, start + span], extent);
}

// The step between the time axis's ticks for a view `spanMs` wide drawn `widthPx` across, in ms.
function tickStepMs(spanMs, widthPx) {
  const step = TICK_STEPS.find((seconds) => ((seconds * 1000) / spanMs) * widthPx >= TICK_ROOM_PX) ?? TICK_STEPS.at(-1);
  return step * 1000;
}

// Each tick on the axis for `view` drawn `widthPx` across, counted from `zeroMs` (the tone):
// [{ atMs, x, label }].
export function ticksOf([from, to], widthPx, zeroMs) {
  const step = tickStepMs(to - from, widthPx);
  const ticks = [];
  for (let at = Math.ceil((from - zeroMs) / step) * step; zeroMs + at <= to; at += step) {
    ticks.push({ atMs: zeroMs + at, x: ((zeroMs + at - from) / (to - from)) * widthPx, label: formatRaceTime(at, step < 1000 ? 1 : 0) });
  }
  return ticks;
}

// The height in a plot `plot` px tall, starting `top` px down, of a signal level.
export function levelY(level, top, plot) {
  const [low, high] = SIGNAL_RANGE;
  const share = (Math.min(high, Math.max(low, level)) - low) / (high - low);
  return top + plot * (1 - share);
}

// A peak the magnet takes stands this far above the background: the noise is about ±20.
const PEAK_MIN = 120;

// The top of a clear peak in timer slot `column`'s signal within `reachMs` of `atMs`, kept inside
// `range` ([from, to]), standing clear of its `background`; or null. The readings are smoothed over five, the highest taken, and a parabola
// through it and its neighbours finds the top between readings, finer than 50 ms. One at the
// edge of the window is the side of a bigger peak, so it isn't taken.
export function peakNear(store, column, { atMs, reachMs, range: [from, to], background }) {
  const first = store.indexAt(Math.max(atMs - reachMs, from));
  const last = store.indexAt(Math.min(atMs + reachMs, to)) - 1;
  if (last - first < 2 || background === null) return null;
  const smooth = (idx) => {
    let sum = 0;
    let count = 0;
    for (let near = Math.max(0, idx - 2); near <= Math.min(store.size - 1, idx + 2); near += 1) {
      sum += store.levelAt(near, column);
      count += 1;
    }
    return sum / count;
  };
  let top = first;
  for (let idx = first; idx <= last; idx += 1) if (smooth(idx) > smooth(top)) top = idx;
  if (top === first || top === last || smooth(top) < background + PEAK_MIN) return null;
  const [before, at, after] = [smooth(top - 1), smooth(top), smooth(top + 1)];
  const bend = before - 2 * at + after;
  const offset = bend < 0 ? (0.5 * (before - after)) / bend : 0;
  return store.timeAt(top) + (offset * (store.timeAt(top + 1) - store.timeAt(top - 1))) / 2;
}

// A lane's signal drawn across a view: an SVG path for its line and one for the area under it, or
// null with nothing to draw. `store` is the page's signal (signalStore.js), and `columnAt(atMs)`
// the timer slot's column, from 0, at each moment: one timer slot all race, or another from a swap
// on. Where readings are finer than the pixels, each pixel takes the top and bottom of the
// readings in its own slice of time, so a peak is never lost or moved; a gap in the readings, or
// a change of timer slot, breaks the line.
export function signalPaths(store, columnAt, [from, to], widthPx, { top, plot }) {
  const first = store.indexAt(from);
  const last = store.indexAt(to);
  if (last - first < 2) return null;
  const x = (atMs) => ((atMs - from) / (to - from)) * widthPx;
  const runs = [[]];
  const add = (point) => runs[runs.length - 1].push(point);
  const gap = () => runs[runs.length - 1].length && runs.push([]);
  const perPixel = (last - first) / widthPx;
  let previousMs = null;
  let previousColumn = null;
  for (let idx = first; idx < last; ) {
    const atMs = store.timeAt(idx);
    const column = columnAt(atMs);
    if (previousMs !== null && (atMs - previousMs > GAP_MS || column !== previousColumn)) gap();
    previousColumn = column;
    if (perPixel <= 1.5) {
      add([x(atMs), levelY(store.levelAt(idx, column), top, plot)]);
      previousMs = atMs;
      idx += 1;
      continue;
    }
    const pixel = Math.floor(x(atMs));
    const sliceEnd = from + ((pixel + 1) / widthPx) * (to - from);
    let low = Infinity;
    let high = -Infinity;
    // At least one reading each time round, as rounding can put a reading's time on its slice's end.
    do {
      const level = store.levelAt(idx, column);
      low = Math.min(low, level);
      high = Math.max(high, level);
      previousMs = store.timeAt(idx);
      idx += 1;
    } while (idx < last && store.timeAt(idx) < sliceEnd && columnAt(store.timeAt(idx)) === column);
    add([pixel, levelY(high, top, plot)]);
    add([pixel + 0.5, levelY(low, top, plot)]);
  }
  const drawn = runs.filter((run) => run.length > 1);
  if (!drawn.length) return null;
  const point = ([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`;
  const lines = drawn.map((run) => `M${run.map(point).join("L")}`);
  const foot = top + plot;
  const areas = drawn.map((run, idx) => `${lines[idx]}L${run.at(-1)[0].toFixed(1)},${foot}L${run[0][0].toFixed(1)},${foot}Z`);
  return { line: lines.join(""), area: areas.join("") };
}
