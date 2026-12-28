import { useEffect, useRef, useState } from "react";

// A flash lasts 3 seconds on the server, so one asked for this often goes on until the next light's turn, and ends by
// itself if the page is closed.
const FLASH_AGAIN_MS = 2500;

// Going through the lights on the course one at a time, flashing each until someone says which gate it is on.
// `lights` is useLights'. `light` is the one flashing, null while nobody is matching, and `number` of `count` it is;
// `put(at)` says it is on the gate `at`, and `skip()` leaves it where it was. `onEnd` is called after the last.
export default function useMatching(lights, onEnd) {
  const [turn, setTurn] = useState(null);
  const id = turn?.ids[turn.at] ?? null;
  const light = lights.lights?.find((each) => each.id === id) ?? null;
  const flash = useRef(null);
  flash.current = () => lights.flash({ id });

  useEffect(() => {
    if (!id) return undefined;
    flash.current();
    const timer = setInterval(() => flash.current(), FLASH_AGAIN_MS);
    return () => clearInterval(timer);
  }, [id]);
  useEffect(() => {
    if (!id) return undefined;
    const onKey = (e) => e.key === "Escape" && setTurn(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id]);

  const next = () => {
    if (turn.at + 1 < turn.ids.length) return setTurn({ ...turn, at: turn.at + 1 });
    setTurn(null);
    return onEnd();
  };
  return {
    light,
    number: (turn?.at ?? 0) + 1,
    count: turn?.ids.length ?? 0,
    start: () => setTurn({ ids: lights.lights.filter(({ place, answering }) => place === "course" && answering !== false).map((each) => each.id), at: 0 }),
    put: async (at) => {
      if (await lights.place(light, "course", at)) next();
    },
    skip: next,
    stop: () => setTurn(null),
  };
}
