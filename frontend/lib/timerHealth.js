// The timer's health as the timer pill and the Timing page's cards show it, so the two never
// disagree: a look for each level the server gives (server/services/timing/timerHealth.js), green
// while records arrive, amber after a second without one (keep racing), red after fifteen (end the
// race); and when it was last heard, in words.
export const TIMER_LOOKS = {
  live: { dot: "bg-ok", pill: "bg-ok/15 text-foreground", text: "text-foreground" },
  slow: { dot: "bg-warn", pill: "bg-warn/20 text-warn", text: "text-warn" },
  quiet: { dot: "bg-destructive", pill: "animate-pulse bg-destructive/25 text-destructive motion-reduce:animate-none", text: "text-destructive" },
};

export const secondsSince = (atMs, now) => Math.max(0, Math.floor((now - atMs) / 1000));

// When the timer (race control's, from the race bar's feed) was last heard from, at `now`:
// "Records arriving", "Nothing from it for 7 s".
export function heardText(timer, now) {
  if (timer.lastHeardAtMs === null) return "Nothing heard from it yet";
  if (timer.level === "live") return "Records arriving";
  return `Nothing from it for ${secondsSince(timer.lastHeardAtMs, now)} s`;
}
