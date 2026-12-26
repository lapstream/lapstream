// The timer's health as the timer pill, its panel and the Timing page's cards show it, so they never
// disagree: a look for each level the server gives (server/services/timing/timerHealth.js), green
// while records arrive, amber after a second without one (keep racing), red after fifteen (end the
// race); and when it was last heard, in words.
export const TIMER_LOOKS = {
  live: { dot: "bg-ok", pill: "bg-ok/15 text-foreground", word: "Working", text: "text-foreground" },
  slow: { dot: "bg-warn", pill: "bg-warn/20 text-warn", word: "Slow", text: "text-warn" },
  quiet: { dot: "bg-destructive", pill: "bg-destructive/25 text-destructive", word: "Quiet", text: "text-destructive" },
};

const STOPPED_LOOK = { dot: "bg-faint-foreground", pill: "bg-secondary text-muted-foreground", word: "Stopped" };

// The look of a timer from the feed, and its state in a word. A quiet split timer is amber: red is for laps
// being lost (docs/design/split-timing.md, 6).
export function timerLook({ stopped, level, lastHeardAtMs }, isSplit) {
  if (stopped) return STOPPED_LOOK;
  const { word } = TIMER_LOOKS[level];
  return { ...TIMER_LOOKS[isSplit && level === "quiet" ? "slow" : level], word: lastHeardAtMs === null ? "Not heard" : word };
}

// How far the timer's clock has drifted from this computer's (`clockDrift`, server/services/timing/timerHealth.js),
// in words. Null until it has been read for a minute.
export function driftText(drift) {
  if (!drift) return null;
  const minutes = Math.round(drift.overMs / 60000);
  const over = `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  if (drift.ms === 0) return `Its clock has kept the same time as this computer's for ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  return `Its clock has ${drift.ms > 0 ? "gained" : "lost"} ${Math.abs(drift.ms)} ms on this computer's ${over}.`;
}

export const secondsSince = (atMs, now) => Math.max(0, Math.floor((now - atMs) / 1000));

// When the timer (race control's, from the race bar's feed) was last heard from, at `now`:
// "Records arriving", "Nothing from it for 7 s".
export function heardText(timer, now) {
  if (timer.lastHeardAtMs === null) return "Nothing heard from it yet";
  if (timer.level === "live") return "Records arriving";
  return `Nothing from it for ${secondsSince(timer.lastHeardAtMs, now)} s`;
}
