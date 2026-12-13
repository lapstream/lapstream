import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// Race control's timers as the server lists them (GET /api/race-control/timers): each in its place
// on the course, with its role and setup, and how long measuring the backgrounds takes. Read again
// whenever `timers`, the settings' list, changes. `setSetup(key, setup)` takes the setup a change
// to a timer's answered with. `list` is null until read, and `error` says why a read failed.
export default function useRaceControlTimers(timers) {
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const listed = JSON.stringify(timers);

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
  return { list, error, setSetup };
}
