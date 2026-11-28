import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// How often the status is read again.
const EVERY_MS = 5000;

// The server's /api/status, read now and every few seconds: the source's state (a race frame
// file it can't find) and the recording pipeline's. Null until read; a failed read keeps the last
// one.
export default function useServerStatus() {
  const [status, setStatus] = useState(null);
  useEffect(() => {
    const load = () =>
      api
        .get("/api/status")
        .then(setStatus)
        .catch(() => {});
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => clearInterval(timer);
  }, []);
  return status;
}
