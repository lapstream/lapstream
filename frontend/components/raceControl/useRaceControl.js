import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { nextClockOffset } from "@/lib/serverClock";
import { createSignals } from "@/lib/signalStore";

// How long the page waits before asking again for a stream that closed: race control not
// running, or the server restarting.
const RETRY_MS = 3000;

// The page's signal from a race's log, with what has come live since added after it.
async function withHistory(heatId, live) {
  const history = await api.get(`/api/race-control/races/${heatId}/signal`);
  const signals = createSignals();
  signals.add(history);
  signals.add(live.since(signals));
  return signals;
}

// The race the Race control page shows (`page`, server/services/timing/racePage.js), its signal
// (`signals`, lib/signalStore.js, every timer's), the server's clock (`serverNow`), and what stops it showing one
// (`problem`). With no `heatId`, the race race control is running, live: its stream sends the race
// on every change and the signal as it comes, and once the race has a heat the signal from before
// the page opened is read from its log. With a `heatId`, a race race control ran, read once; one
// still being run opens live instead.
export default function useRaceControl(heatId) {
  const [page, setPage] = useState(null);
  const [problem, setProblem] = useState(null);
  const [signals, setSignals] = useState(createSignals);
  const signalsRef = useRef(signals);
  const clockRef = useRef(null);
  const navigate = useNavigate();
  const serverNow = useCallback(() => Date.now() + (clockRef.current?.offsetMs ?? 0), []);
  const live = heatId === null;
  // Swapped at once, not at the next render, so a batch arriving in between isn't lost.
  const replaceSignals = useCallback((next) => {
    signalsRef.current = next;
    setSignals(next);
  }, []);

  useEffect(() => {
    if (!live) return undefined;
    let source = null;
    let retry = null;
    const open = () => {
      source = new EventSource("/api/race-control/stream");
      source.addEventListener("race", (event) => {
        setProblem(null);
        setPage(JSON.parse(event.data));
      });
      source.addEventListener("signal", (event) => {
        const batch = JSON.parse(event.data);
        signalsRef.current.add(batch);
        clockRef.current = nextClockOffset(clockRef.current, batch.readings.at(-1)?.[0], Date.now());
      });
      // A stream refused or ended: race control isn't running, or has stopped.
      source.onerror = () => {
        if (source.readyState !== EventSource.CLOSED) return;
        setProblem("The timers aren't running. On the Timing page, choose race control if another timing system is chosen, then start them.");
        retry = setTimeout(open, RETRY_MS);
      };
    };
    open();
    return () => {
      source?.close();
      clearTimeout(retry);
    };
  }, [live]);

  // A new race staged starts the signal afresh; the tone gives the race a heat, and its log the
  // signal from before the page opened.
  const liveSlot = live ? page?.race?.slotKey : null;
  const liveHeat = live ? page?.heatId : null;
  useEffect(() => {
    if (liveSlot) replaceSignals(createSignals());
  }, [liveSlot, replaceSignals]);
  useEffect(() => {
    if (!liveHeat) return;
    withHistory(liveHeat, signalsRef.current)
      .then(replaceSignals)
      .catch((error) => setProblem(error.message));
  }, [liveHeat, replaceSignals]);

  useEffect(() => {
    if (live) return;
    let current = true;
    Promise.all([api.get(`/api/race-control/races/${heatId}`), withHistory(heatId, createSignals())])
      .then(([race, signal]) => {
        if (!current) return;
        if (race.finalised === undefined) return navigate("/race-control", { replace: true });
        setPage(race);
        replaceSignals(signal);
      })
      .catch((error) => current && setProblem(error.message));
    return () => {
      current = false;
    };
  }, [live, heatId, navigate, replaceSignals]);

  return { page, signals, serverNow, problem, live, setPage };
}
