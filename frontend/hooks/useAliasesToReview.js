import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// How often the count is read again: a new name from the feed appears within a race or two.
const EVERY_MS = 30000;

// How many feed names wait to be matched to a pilot (the Aliases page's "needs review"), for the
// navigation to show, so a new one from another timing system isn't missed. Read only for an
// admin (`on`), the only one who can match them; null until read.
export default function useAliasesToReview(on) {
  const [count, setCount] = useState(null);
  useEffect(() => {
    if (!on) return undefined;
    const load = () =>
      api
        .get("/api/pilot-aliases?needsReview=true")
        .then((aliases) => setCount((aliases || []).length))
        .catch(() => {});
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => clearInterval(timer);
  }, [on]);
  return count;
}
