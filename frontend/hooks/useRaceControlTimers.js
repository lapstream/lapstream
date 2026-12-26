import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// Race control's timers as the server lists them (GET /api/race-control/timers): each in its place
// on the course, with its role and setup, the track map's timing points, and how long measuring the
// backgrounds takes. Read again whenever `timers`, the settings' list, or `track`, the feed's track map,
// changes. `setSetup(key, setup)` takes the setup a change
// to a timer's answered with, and `setStopped(keys)` which split timers are stopped by themselves. `list` is null until read, and `error` says why a read failed.
export default function useRaceControlTimers(timers, track) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const listed = JSON.stringify([timers, track?.timingPoints ?? null]);

  useEffect(() => {
    let live = true;
    api
      .get("/api/race-control/timers")
      .then((next) => {
        if (!live) return;
        setList(next);
        setError(null);
      })
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [listed]);

  const setSetup = useCallback((key, setup) => setList((was) => ({ ...was, timers: was.timers.map((timer) => (timer.key === key ? { ...timer, setup } : timer)) })), []);
  const setStopped = useCallback((keys) => setList((was) => ({ ...was, timers: was.timers.map((timer) => ({ ...timer, stopped: keys.includes(timer.key) })) })), []);
  return { list, error, setSetup, setStopped };
}
