import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// Race control's timers as the server lists them (GET /api/race-control/timers): each in its place
// on the course, with its role and setup, the profile their levels are from, the track map's timing points, and how long
// measuring the backgrounds takes. Read again whenever `timers`, the settings' list, `profile`, theirs, or `track`, the
// feed's track map, changes. `setSetup(key, setup, measureAgain)` takes the setup a change to a timer's answered with, and
// whether its backgrounds need measuring again, and `setStopped(keys)` which split timers are stopped by themselves. `list` is null until read, and `error` says why a read failed.
export default function useRaceControlTimers(timers, profile, track) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const listed = JSON.stringify([timers, profile, track?.timingPoints ?? null]);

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

  const setSetup = useCallback((key, setup, measureAgain) => setList((was) => ({ ...was, timers: was.timers.map((timer) => (timer.key === key ? { ...timer, setup, measureAgain } : timer)) })), []);
  const setStopped = useCallback((keys) => setList((was) => ({ ...was, timers: was.timers.map((timer) => ({ ...timer, stopped: keys.includes(timer.key) })) })), []);
  return { list, error, setSetup, setStopped };
}
