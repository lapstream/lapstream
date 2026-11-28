import { useEffect, useState } from "react";

// The server's clock now (`serverNow()`), read again every `everyMs` while `ticking`, so a race
// clock or a live view moves on its own.
export default function useServerNow(serverNow, ticking, everyMs = 100) {
  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    setNow(serverNow());
    if (!ticking) return undefined;
    const id = setInterval(() => setNow(serverNow()), everyMs);
    return () => clearInterval(id);
  }, [serverNow, ticking, everyMs]);
  return now;
}
