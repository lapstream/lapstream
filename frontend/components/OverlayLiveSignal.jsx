// Signal-strength indicator showing how fresh the race data is.
//
// Reads like phone signal bars on purpose: viewers already know what falling bars
// mean, so it needs no legend, and a drop to red is understood without explanation.
//
// It reports the age of the DATA, not the health of the connection. Those are two
// different failures and only one of them is obvious: the WebSocket dying is easy to
// spot, but the server staying happily connected while the upstream feed stops is what
// actually caused a debugging session to run long -- every overlay sat there looking
// correct, just frozen. `ageMs` comes from `status.lastUpdateMs` on the server (see
// broadcastNormalized in server/index.js) and keeps counting up client-side between
// messages, so a dead socket also drives the bars down rather than freezing them.
//
// Thresholds are deliberately loose at the top end. A polled feed refreshes roughly once a
// second and `useRaceData` re-bases the age on each message, so a healthy feed still
// oscillates by a second or so; anything tighter than ~2.5s for "full bars" would make
// the icon flicker constantly on a perfectly good feed.
const BAR_COUNT = 4;

// Age bands, worst first. `level` is how many bars stay lit.
const LEVELS = [
  { maxAgeMs: 2500, level: 4, tone: "live" },
  { maxAgeMs: 5000, level: 3, tone: "live" },
  { maxAgeMs: 10000, level: 2, tone: "warn" },
  { maxAgeMs: 20000, level: 1, tone: "stale" },
];

// Resolve age + socket state to a bar count and a tone class.
function signalLevel(ageMs, connection) {
  if (connection === "disconnected" || connection === "error") {
    return { level: 0, tone: "lost", label: "No connection to server" };
  }
  if (!Number.isFinite(ageMs)) {
    return { level: 0, tone: "idle", label: "Waiting for data" };
  }
  const band = LEVELS.find((entry) => ageMs < entry.maxAgeMs);
  if (!band) {
    return { level: 0, tone: "stale", label: `Source stalled - ${Math.round(ageMs / 1000)}s old` };
  }
  return { level: band.level, tone: band.tone, label: `Data ${(ageMs / 1000).toFixed(1)}s old` };
}

// Render the bars. Unlit bars stay drawn but faint so the icon keeps its silhouette --
// an icon that loses its shape reads as a rendering fault rather than a signal drop.
// No-signal is drawn as empty bars, deliberately WITHOUT a slash: a slash is not part of
// the visual language of this icon and reads as a broken render rather than a state.
export default function OverlayLiveSignal({ ageMs, connection, className = "" }) {
  const { level, tone, label } = signalLevel(ageMs, connection);

  return (
    <div
      className={`live-signal live-signal--${tone} ${className}`.trim()}
      title={label}
      aria-label={label}
      role="img"
    >
      <svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true">
        {Array.from({ length: BAR_COUNT }).map((_, idx) => {
          const height = 3 + idx * 3.4;
          return (
            <rect
              key={idx}
              x={idx * 4.6}
              y={14 - height}
              width="3.2"
              height={height}
              rx="1"
              className={`live-signal__bar${idx < level ? " live-signal__bar--on" : ""}`}
            />
          );
        })}
      </svg>
    </div>
  );
}
