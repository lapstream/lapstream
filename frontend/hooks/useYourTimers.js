import { useCallback, useEffect, useState } from "react";
import { useToast } from "../components/Toast";
import { api } from "@/lib/api";

// Your timers, as the server lists them for every event (GET /api/timers): `{ timers, types }`, null until read.
// `remove(timer)` deletes one, or says why it can't.
export default function useYourTimers() {
  const toast = useToast();
  const [yours, setYours] = useState(null);
  const read = useCallback(() => api.get("/api/timers").then(setYours).catch((err) => toast(err.message, "error")), [toast]);
  useEffect(() => {
    read();
  }, [read]);
  const remove = async ({ id, name }) => {
    try {
      await api.del(`/api/timers/${id}`);
      toast(`${name} is no longer in your list of timers.`, "success");
    } catch (err) {
      toast(err.message, "error");
    }
    read();
  };
  return { yours, remove };
}
