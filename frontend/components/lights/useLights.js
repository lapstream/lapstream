import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// The server asks each light every 5 seconds, so no sooner would show anything new.
const READ_EVERY_MS = 3000;

// The club's lights, `lights`, null until they are read, each with the gate it is on at the event, kept up to date
// while the page is open; and what is done to them. `found` is what the last search found that isn't in the list, null before one, and `searching` whether
// one is going on. Each action resolves to whether it went through, and says so where it didn't.
export default function useLights(eventId, toast) {
  const at = useCallback((path = "") => `/api/lights${path}?event=${eventId}`, [eventId]);
  const [lights, setLights] = useState(null);
  const [found, setFound] = useState(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let live = true;
    const read = () =>
      api
        .get(at())
        .then((next) => live && setLights(next.lights))
        // The race bar says when the server has gone; this only waits for it to come back.
        .catch(() => {});
    read();
    const timer = setInterval(read, READ_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [at]);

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

  // With the last one gone there is nothing left to say, not even that none were found.
  const noLongerFound = ({ id: gone }) => setFound((list) => (list?.some(({ id }) => id !== gone) ? list.filter(({ id }) => id !== gone) : null));

  // Everything nearby, or only what is at `address`.
  const search = async (address) => {
    setSearching(true);
    const answer = await act(() => api.post(at("/search"), address ? { address } : {}));
    if (answer) setFound(answer.found);
    setSearching(false);
    return Boolean(answer);
  };
  const add = async (light) => {
    const added = await act(() => api.post(at(), { address: light.address }));
    if (added) noLongerFound(light);
    return Boolean(added);
  };

  return {
    lights,
    found,
    searching,
    search,
    add,
    // One in the list by its `id`, or one just found by its `address`.
    flash: ({ id, address }, isFound) => act(() => api.post(at("/flash"), isFound ? { address } : { id })),
    // `gate` is the one it is on, `{ obstacle, level }`, for one on the course.
    place: ({ id }, place, gate = null) => act(() => api.put(at(`/${id}`), { place, at: gate })),
    // Has `spare`, from the list or one just found, take the light's place.
    replace: async ({ id }, spare, isFound) => {
      const done = await act(() => api.post(at(`/${id}/replace`), isFound ? { address: spare.address } : { by: spare.id }));
      if (done && isFound) noLongerFound(spare);
      return Boolean(done);
    },
    remove: ({ id }) => act(() => api.del(at(`/${id}`))),
    preview: useCallback((wanted) => act(() => api.put(at("/preview"), wanted)), [act, at]),
    // Kept going as the page closes. Nothing waits for it, and the lights come back by themselves without it.
    endPreview: useCallback(() => void fetch(at("/preview"), { method: "DELETE", keepalive: true }).catch(() => {}), [at]),
  };
}
