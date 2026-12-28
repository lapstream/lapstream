import { useEffect, useRef, useState } from "react";
import { createCourseScene } from "./courseScene";

// What useScene gives where the browser can't do 3D.
export const NO_3D = "none";

// The 3D scene in `surfaceRef` (courseScene.js), for as long as the view is there: null before it is made, or
// NO_3D. `onDraw` is called with it each time it draws.
export default function useScene(surfaceRef, onDraw) {
  const [scene, setScene] = useState(null);
  const draw = useRef(onDraw);
  draw.current = onDraw;
  useEffect(() => {
    let made = null;
    try {
      made = createCourseScene({ surface: surfaceRef.current, onDraw: () => draw.current?.(made) });
    } catch {
      setScene(NO_3D);
      return undefined;
    }
    setScene(made);
    return () => made.dispose();
  }, [surfaceRef]);
  return scene;
}
