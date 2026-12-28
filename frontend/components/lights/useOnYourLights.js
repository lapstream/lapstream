import { useEffect, useRef, useState } from "react";

// How often the server is told that the page is still there, or it would give the lights back.
const STILL_HERE_MS = 5000;

// Whether the club's real lights show what the page does, `on`, off until someone asks: the lights are out on the course, where
// opening a page shouldn't change them. `moment` is the one open, and `race` the sample race that is going, `{ began }`, or null.
// It ends with the page, or as a race starts, which `lights.preview` (useLights) says.
export default function useOnYourLights({ lights, moment, race }) {
  const [on, setOn] = useState(false);
  const { preview, endPreview } = lights;
  const send = useRef(null);
  send.current = async () => {
    if (!(await preview({ moment, sampleMs: race ? Math.round(performance.now() - race.began) : null }))) setOn(false);
  };

  useEffect(() => {
    if (!on) return undefined;
    send.current();
    const timer = setInterval(() => send.current(), STILL_HERE_MS);
    return () => clearInterval(timer);
  }, [on, moment, race?.began]);
  useEffect(() => {
    if (!on) return undefined;
    window.addEventListener("pagehide", endPreview);
    return () => {
      window.removeEventListener("pagehide", endPreview);
      endPreview();
    };
  }, [on, endPreview]);

  return { on, toggle: () => setOn(!on) };
}
