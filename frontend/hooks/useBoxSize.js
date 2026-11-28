import { useEffect, useState } from "react";

// The width and height in px ({ w, h }) of the element `ref` points at, kept current as it
// resizes; null until it is first measured. The element must be mounted with the component.
export default function useBoxSize(ref) {
  const [box, setBox] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setBox({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref]);
  return box;
}
