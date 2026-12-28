import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// The server asks each light every 5 seconds, so no sooner would show anything new.
const READ_EVERY_MS = 3000;

// The club's lights, `lights`, null until they are read, kept up to date while the page is open; and what is done
// to them. `found` is what the last search found that isn't in the list, null before one, and `searching` whether
// one is going on. Each action resolves to whether it went through, and says so where it didn't.
export default function useLights(toast) {
  const [lights, setLights] = useState(null);
  const [found, setFound] = useState(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let live = true;
    const read = () =>
      api
        .get("/api/lights")
        .then((next) => live && setLights(next.lights))
        // The race bar says when the server has gone; this only waits for it to come back.
        .catch(() => {});
    read();
    const timer = setInterval(read, READ_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);

  const act = useCallback(
    async (request) => {
      try {
        const answer = await request();
        setLights(answer.lights);
        return answer;
      } catch (error) {
        toast(error.message, "error");
        return null;
      }
    },
    [toast]
  );

  // Everything nearby, or only what is at `address`.
  const search = async (address) => {
    setSearching(true);
    const answer = await act(() => api.post("/api/lights/search", address ? { address } : {}));
    if (answer) setFound(answer.found);
    setSearching(false);
    return Boolean(answer);
  };
  const add = async (light) => {
    const added = await act(() => api.post("/api/lights", { address: light.address }));
    // With the last one added there is nothing left to say, not even that none were found.
    if (added) setFound((list) => (list.length > 1 ? list.filter(({ id }) => id !== light.id) : null));
    return Boolean(added);
  };

  return {
    lights,
    found,
    searching,
    search,
    add,
    // One in the list by its `id`, or one just found by its `address`.
    flash: ({ id, address }, isFound) => act(() => api.post("/api/lights/flash", isFound ? { address } : { id })),
    place: ({ id }, place) => act(() => api.put(`/api/lights/${id}`, { place })),
    remove: ({ id }) => act(() => api.del(`/api/lights/${id}`)),
    show: (eventId, moment) => act(() => api.post("/api/lights/show", { eventId, moment })),
  };
}
