import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

// What a page with a list is showing of it, kept in its address, so that Back from one thing in the list comes back to
// the same place. `usual`, a constant, is how the page opens, and is left out of the address. Answers what is shown
// with a function that takes the changes to it.
export default function useLooking(usual) {
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const [looking, setLooking] = useState(() => Object.fromEntries(Object.entries(usual).map(([key, value]) => [key, params.get(key) ?? value])));
  useEffect(() => {
    const next = new URLSearchParams(params);
    Object.entries(looking).forEach(([key, value]) => (value === usual[key] ? next.delete(key) : next.set(key, value)));
    // Left alone when it says so already, as when the page opens: Back pressed just then would be undone.
    if (next.toString() !== params.toString()) setParams(next, { replace: true, state });
    // Only `looking`, as the others are new at every change of address, which this makes.
  }, [looking]);
  return [looking, (changes) => setLooking((now) => ({ ...now, ...changes }))];
}
