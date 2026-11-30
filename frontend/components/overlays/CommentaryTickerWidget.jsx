import { useEffect, useState } from "react";
import { getNumberParam } from "@/lib/overlayParams";
import { advance, changesAt, receive } from "@/lib/ticker";
import { useRace } from "./RaceDataProvider";

// How long the ticker stays up with nothing new, unless the URL says otherwise.
const DEFAULT_CLEAR_S = 20;

// One line of the commentary. No mark for a result that can still change, as the Commentary panel
// has: the line says so in its own words, and the two read "PROVISIONAL Provisional results"
//. An earlier line, above the current one, is one row, cut short if longer.
function TickerLine({ line, earlier }) {
  return <div className={`commentary-ticker__line${earlier ? " commentary-ticker__line--earlier" : ""}`}>{line.text}</div>;
}

// The race commentary as a lower third (docs/design/race-commentary-log.md, "The ticker
// overlay"): the newest line, or with `count` 3 the two before it too, swapped rather than
// scrolled. Lines that arrive together wait their turn, each up long enough to read
// (lib/ticker.js), and the band clears `clearMs` after the last line went up (0: never).
// Nothing is shown until a line is: the band is not drawn empty.
export default function CommentaryTickerWidget({ count = 1, clearMs = DEFAULT_CLEAR_S * 1000, className = "" }) {
  const { data, serverNow } = useRace();
  const latest = data?.normalized?.derived?.commentary?.lines;
  const [ticker, setTicker] = useState(null);
  // Bumped by each timer, so the next one is set even when the timer changed nothing (a timer
  // that fires early on a clock the server has just corrected).
  const [wake, setWake] = useState(0);

  useEffect(() => {
    if (!Array.isArray(latest)) return;
    const now = serverNow();
    setTicker((state) => advance(receive(state, latest, now, clearMs || DEFAULT_CLEAR_S * 1000), now, { count, clearMs }));
  }, [latest, serverNow, count, clearMs]);

  useEffect(() => {
    const at = changesAt(ticker, { clearMs });
    if (at === null) return undefined;
    const timer = setTimeout(() => {
      setTicker((state) => advance(state, serverNow(), { count, clearMs }));
      setWake((n) => n + 1);
    }, Math.max(0, at - serverNow()));
    return () => clearTimeout(timer);
  }, [ticker, wake, serverNow, count, clearMs]);

  const shown = ticker?.shown || [];
  return (
    <div className={`overlay-widget overlay-widget--commentary-ticker ${className}`.trim()}>
      {shown.length > 0 && (
        <div className="overlay-panel commentary-ticker">
          {shown.map((line, i) => (
            <TickerLine key={line.id} line={line} earlier={i < shown.length - 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function paramsToProps(params) {
  const clear = getNumberParam(params, "clear");
  return {
    count: getNumberParam(params, "lines") === 3 ? 3 : 1,
    clearMs: clear === null ? DEFAULT_CLEAR_S * 1000 : Math.max(0, clear) * 1000,
  };
}
