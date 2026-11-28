import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../Toast";
import { api } from "@/lib/api";

// The Format page's dry run (GET /api/events/:id/format/dry-run): the format played forward
// with made-up results, nothing saved. `dry` is null while none is on; otherwise how far it has
// played, its open-round limit and field size (null for the real entrants), and the view
// the server answered with, which the page shows in place of the real one.
export default function useDryRun(event, live) {
  const toast = useToast();
  const [dry, setDry] = useState(null);
  const asked = useRef(null);

  // Plays the dry run to `races` races, or on to the end of the round or format (`then`).
  const playDry = useCallback(
    async ({ races, rounds, field = null }, then = null) => {
      const query = new URLSearchParams({ races, rounds });
      if (field) query.set("field", field);
      if (then) query.set("then", then);
      const sent = query.toString();
      asked.current = sent;
      try {
        const data = await api.get(`/api/events/${event.id}/format/dry-run?${query}`);
        // A newer request, or leaving, wins over this answer.
        if (asked.current !== sent) return null;
        setDry({ races: data.dryRun.races, rounds, field, view: data });
        return data;
      } catch (error) {
        toast(error.message, "error");
        return null;
      }
    },
    [event, toast]
  );

  // The dry run starts from where the event really is, so it plays again when that moves on.
  const current = useRef(null);
  current.current = dry;
  useEffect(() => {
    if (current.current && event) playDry(current.current);
  }, [live, event, playDry]);

  // Ends the dry run, dropping any answer still on its way.
  const leaveDry = () => {
    asked.current = null;
    setDry(null);
  };

  return { dry, playDry, leaveDry };
}
