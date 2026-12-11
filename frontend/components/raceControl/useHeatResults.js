import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// A race's results as GET /api/heats/:id/results gives them (`data`, `error`, `loading`), and
// `reload` after a change; nothing for no `heatId`. An answer for a race no longer asked for is
// dropped, so going quickly through the strip never shows the race before.
export default function useHeatResults(heatId) {
  const [answer, setAnswer] = useState({ heatId: null, data: null, error: null });
  const load = useCallback(() => {
    if (heatId == null) return undefined;
    let current = true;
    api
      .get(`/api/heats/${heatId}/results`)
      .then((data) => current && setAnswer({ heatId, data, error: null }))
      .catch((error) => current && setAnswer({ heatId, data: null, error: error.message }));
    return () => {
      current = false;
    };
  }, [heatId]);
  useEffect(load, [load]);
  const fresh = heatId != null && answer.heatId === heatId;
  return { data: fresh ? answer.data : null, error: fresh ? answer.error : null, loading: heatId != null && !fresh, reload: load };
}
