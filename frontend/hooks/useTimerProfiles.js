import { useCallback, useEffect, useState } from "react";
import { useToast } from "../components/Toast";
import { api } from "@/lib/api";

const PATH = "/api/timer-profiles";

// The profiles, as the server lists them (GET /api/timer-profiles): `profiles`, null until read, and `current`, the one the
// active event is on. Each change takes the list the server answers with, and resolves to whether it went through, the
// server's reason shown when it didn't: `make(name)` a copy of the current one, which the event is then on, `use(id)`,
// `rename(id, name)`, and `remove(profile, instead)`, the events on it going to profile `instead`. `onUse()` follows a
// change of the event's.
export default function useTimerProfiles(onUse) {
  const toast = useToast();
  const [profiles, setProfiles] = useState(null);
  useEffect(() => {
    api
      .get(PATH)
      .then(setProfiles)
      .catch((err) => toast(err.message, "error"));
  }, [toast]);

  const change = useCallback(
    async (request, said) => {
      try {
        const list = await request();
        setProfiles(list);
        toast(said(list), "success");
        return true;
      } catch (err) {
        toast(err.message, "error");
        return false;
      }
    },
    [toast]
  );
  const currentOf = (list) => list?.find(({ inUse }) => inUse) ?? null;
  const nowUsing = (list) => `The timers are now using the ${currentOf(list).name} profile.`;
  const changeCurrent = async (request) => {
    const changed = await change(request, nowUsing);
    if (changed) await onUse();
    return changed;
  };

  return {
    profiles,
    current: currentOf(profiles),
    make: (name) => changeCurrent(() => api.post(PATH, { name })),
    use: (id) => changeCurrent(() => api.post(`${PATH}/${id}/use`)),
    rename: (id, name) => change(() => api.patch(`${PATH}/${id}`, { name }), () => `The profile is now called ${name.trim()}.`),
    remove: ({ id, name }, instead) => change(() => api.del(`${PATH}/${id}${instead ? `?instead=${instead}` : ""}`), () => `Deleted the ${name} profile.`),
  };
}
