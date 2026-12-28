import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// How long after the last change it is saved, so that dragging through colours is a few saves and not hundreds.
const SAVE_DELAY_MS = 300;

// The event's look (server/shared/looks.mjs), null until it is read, saved as it changes: `change(look)` replaces
// it, `reload()` reads it again, and `saved` is whether the server has it as it is here.
export default function useLook(eventId, toast) {
  const [look, setLook] = useState(null);
  const [saved, setSaved] = useState(true);
  const timer = useRef(null);
  const path = `/api/events/${eventId}/look`;

  const reload = useCallback(
    () =>
      api
        .get(path)
        .then(setLook)
        .catch((error) => toast(error.message, "error")),
    [path, toast]
  );
  useEffect(() => {
    reload();
  }, [reload]);

  const change = useCallback(
    (next) => {
      setLook(next);
      setSaved(false);
      clearTimeout(timer.current);
      const mine = setTimeout(async () => {
        try {
          await api.put(path, next);
          if (timer.current === mine) setSaved(true);
        } catch (error) {
          toast(error.message, "error");
        }
      }, SAVE_DELAY_MS);
      timer.current = mine;
    },
    [path, toast]
  );

  return { look, saved, change, reload };
}
