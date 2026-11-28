import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { nextClockOffset } from "@/lib/serverClock";
import { createSignalStore } from "@/lib/signalStore";

// How long the page waits before asking again for a stream that closed: race control not
// running, or the server restarting.
const RETRY_MS = 3000;

// The page's signal from a race's log, with what has come live since added after it.
async function withHistory(heatId, live) {
  const { readings } = await api.get(`/api/race-control/races/${heatId}/signal`);
  const store = createSignalStore();
  store.add(readings);
  store.add(live.since(store.lastAtMs() ?? -Infinity));
  return store;
}

// The race the Race control page shows (`page`, server/services/timing/racePage.js), its signal
// (`store`, lib/signalStore.js), the server's clock (`serverNow`), and what stops it showing one
// (`problem`). With no `heatId`, the race race control is running, live: its stream sends the race
// on every change and the signal as it comes, and once the race has a heat the signal from before
// the page opened is read from its log. With a `heatId`, a race race control ran, read once; one
// still being run opens live instead.
export default function useRaceControl(heatId) {
  const [page, setPage] = useState(null);
  const [problem, setProblem] = useState(null);
  const [store, setStore] = useState(createSignalStore);
  const storeRef = useRef(store);
  const clockRef = useRef(null);
  const navigate = useNavigate();
  const serverNow = useCallback(() => Date.now() + (clockRef.current?.offsetMs ?? 0), []);
  const live = heatId === null;
  // Swapped at once, not at the next render, so a batch arriving in between isn't lost.
  const replaceStore = useCallback((next) => {
    storeRef.current = next;
    setStore(next);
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
        const { readings } = JSON.parse(event.data);
        storeRef.current.add(readings);
        clockRef.current = nextClockOffset(clockRef.current, readings.at(-1)?.[0], Date.now());
      });
      // A stream refused or ended: race control isn't running, or has stopped.
      source.onerror = () => {
        if (source.readyState !== EventSource.CLOSED) return;
        setProblem("Race control isn't running. Choose it as the source on the Timing page and start it.");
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
    if (liveSlot) replaceStore(createSignalStore());
  }, [liveSlot, replaceStore]);
  useEffect(() => {
    if (!liveHeat) return;
    withHistory(liveHeat, storeRef.current)
      .then(replaceStore)
      .catch((error) => setProblem(error.message));
  }, [liveHeat, replaceStore]);

  useEffect(() => {
    if (live) return;
    let current = true;
    Promise.all([api.get(`/api/race-control/races/${heatId}`), withHistory(heatId, createSignalStore())])
      .then(([race, signal]) => {
        if (!current) return;
        if (race.finalised === undefined) return navigate("/race-control", { replace: true });
        setPage(race);
        replaceStore(signal);
      })
      .catch((error) => current && setProblem(error.message));
    return () => {
      current = false;
    };
  }, [live, heatId, navigate, replaceStore]);

  return { page, store, serverNow, problem, live, setPage };
}
