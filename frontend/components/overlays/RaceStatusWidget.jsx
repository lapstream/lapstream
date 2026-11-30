import { useEffect, useRef, useState } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { useRace } from "./RaceDataProvider";

// Where the race is up to: the flag state, and how long it has been running.
//
// The other half of what used to be the session ribbon. It is built as a stat card rather
// than as a strip because that is what it is now -- one fact, stated the same way the
// fastest lap and the battle cards state theirs, so a scene carrying two of them reads as
// one graphics package.
//
// STATE COMES FROM TWO FIELDS, not one. The ribbon read `raceFlags.state` alone, which is
// the flag the timing system is showing right now; that flag drops back to idle once a
// heat is packed up, so a finished race reported "idle" while `session.finished` was true.
// The flag wins when it says something definite and the session fills in the rest.
function resolveStatus(session, raceFlags) {
  const flag = raceFlags?.state || null;
  if (flag === "racing") return { key: "racing", label: "Racing" };
  if (flag === "arming") return { key: "arming", label: "Arming" };
  if (flag === "staging") return { key: "staging", label: "Staging" };
  if (flag === "finished") return { key: "finished", label: "Finished" };
  if (session?.finished) return { key: "finished", label: "Finished" };
  if (session?.inProgress) return { key: "racing", label: "Racing" };
  return { key: "idle", label: "Idle" };
}

// m:ss, which is how a race clock is read. Tenths would be a precision this number does
// not have -- it is wall clock against a start the timing system published, not a measured
// lap -- and a flickering tenth on a static graphic reads as noise.
function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

// The running clock.
//
// Ticks at 4Hz rather than per frame: the display only changes once a second, and a
// broadcast graphic redrawing 60 times a second to show the same digits is cost for
// nothing. Four is enough that a second never appears to hang.
//
// It FREEZES when the race is not running. There is no finish timestamp in the feed, so
// the last value seen while racing is held rather than letting the clock run on after the
// checkered flag, which would make a finished race look like it was still going.
//
// Elapsed runs on the server's clock (`serverNow`, from useRace): `session.startTime` is on
// it, and the PC drawing the overlays keeps its own.
function useElapsed(startTime, running, serverNow) {
  const [now, setNow] = useState(() => serverNow());
  const frozenRef = useRef(null);

  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(id);
  }, [running, serverNow]);

  if (!Number.isFinite(startTime)) {
    if (!running) return frozenRef.current;
    return null;
  }

  if (running) {
    frozenRef.current = now - startTime;
    return frozenRef.current;
  }
  return frozenRef.current;
}

export default function RaceStatusWidget({ showElapsed = true, className = "" }) {
  const { data, serverNow } = useRace();
  const normalized = data?.normalized || null;
  const session = normalized?.session || null;
  const status = resolveStatus(session, normalized?.raceFlags);

  const startTime = Number.isFinite(session?.startTime) ? session.startTime : null;
  const elapsedMs = useElapsed(startTime, status.key === "racing", serverNow);
  const elapsed = formatElapsed(elapsedMs);

  // Holding state before the first message, matching the other cards: the card renders at
  // its true size so an OBS transform lined up against it fits the live one.
  const isPlaceholder = !normalized;

  return (
    <div className={`overlay-widget overlay-widget--stat ${className}`.trim()}>
      <div
        className="stat-card stat-card--race-status"
        data-state={status.key}
        data-placeholder={isPlaceholder ? "on" : "off"}
      >
        <div className="overlay-eyebrow overlay-eyebrow--accent stat-card__label">Race Status</div>
        <div className="overlay-display stat-card__headline">{status.label}</div>
        {showElapsed && (
          <div className="stat-card__footer">
            {/* An em dash rather than a hidden row: the card must not change height when a
                race starts, or it would jump in the scene at the worst possible moment. */}
            <span className="stat-card__value">{elapsed || "--:--"}</span>
            <span className="overlay-eyebrow stat-card__meta">Elapsed</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function paramsToProps(params) {
  return { showElapsed: getBoolParam(params, "elapsed", true) };
}
