import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { keyOf, sourceOf } from "./findFormats";

// What tells one from another: for a file, all that is in it.
const idOf = (format) => format.text ?? keyOf(format);

const ask = (format, pilots) =>
  format.text === undefined
    ? api.get(`/api/formats/races?${new URLSearchParams({ ...sourceOf(format), pilots })}`)
    : api.post("/api/saved-formats/file/races", { file: format.text, pilots });

// How many races `formats`, in the list or files, make for `pilots` of them: a function that gives one's count, as the
// server answers it, or `{ problem }` where it couldn't, and undefined until it is in. They are asked for one at a
// time, as the server's race timing waits while it counts one, starting with the one `chosen`.
export default function useRaceCounts(formats, pilots, chosen = null) {
  const [counts, setCounts] = useState({ pilots: null, byId: new Map() });
  const chosenNow = useRef(null);
  useEffect(() => {
    chosenNow.current = chosen && idOf(chosen);
  }, [chosen]);

  useEffect(() => {
    let isWanted = true;
    const left = new Map(formats.map((format) => [idOf(format), format]));
    const countAll = async () => {
      while (left.size && isWanted) {
        const id = left.has(chosenNow.current) ? chosenNow.current : left.keys().next().value;
        const count = await ask(left.get(id), pilots).catch(({ message }) => ({ problem: message }));
        left.delete(id);
        if (isWanted) setCounts((now) => ({ pilots, byId: new Map(now.pilots === pilots ? now.byId : []).set(id, count) }));
      }
    };
    countAll();
    return () => {
      isWanted = false;
    };
  }, [formats, pilots]);

  return (format) => (counts.pilots === pilots ? counts.byId.get(idOf(format)) : undefined);
}
