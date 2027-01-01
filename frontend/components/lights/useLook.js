import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// How often it is saved while it changes: a few times a second as someone drags through colours, for the lights to follow, and
// not hundreds.
const SAVE_EVERY_MS = 300;

// The event's look (server/shared/looks.mjs), null until it is read and with no event, saved as it changes: `change(look)` replaces
// it, `reload()` reads it again, and `saved` is whether the server has it as it is here.
export default function useLook(eventId, toast) {
  const [look, setLook] = useState(null);
  const [saved, setSaved] = useState(true);
  // What is still to be saved, or null, and whether a save is due or going on.
  const unsaved = useRef(null);
  const saving = useRef(false);
  const path = `/api/events/${eventId}/look`;

  const reload = useCallback(
    () =>
      eventId &&
      api
        .get(path)
        .then(setLook)
        .catch((error) => toast(error.message, "error")),
    [eventId, path, toast]
  );
  useEffect(() => {
    reload();
  }, [reload]);

  const change = useCallback(
    (next) => {
      setLook(next);
      setSaved(false);
      unsaved.current = next;
      if (saving.current) return;
      saving.current = true;
      // One at a time, so that an older one can't land on top of the latest.
      const save = async () => {
        const latest = unsaved.current;
        unsaved.current = null;
        try {
          await api.put(path, latest);
          if (!unsaved.current) setSaved(true);
        } catch (error) {
          toast(error.message, "error");
        }
        if (unsaved.current) setTimeout(save, SAVE_EVERY_MS);
        else saving.current = false;
      };
      setTimeout(save, SAVE_EVERY_MS);
    },
    [path, toast]
  );

  return { look, saved, change, reload };
}
