import { useEffect, useRef } from "react";
import { panned, timesFor, zoomed } from "./mapZoom";
import { DRAG_FROM_PX, markAt } from "./useMapPointer";

// Looking round the 2D map in `stageRef`: scrolling or pinching zooms to the pointer, and dragging empty ground, or
// anything with the middle button, moves it. `setLook` changes how it is seen (mapZoom.js), `pointerAt` gives an event's place as
// fractions of the drawing area, `size` is how big that is on the screen, in px, and `putting` whether a click puts something
// down. `onGround(e)` is told of a click on empty ground: a drag there leaves what is selected as it was.
export default function useMapView({ stageRef, setLook, pointerAt, size, putting, onGround }) {
  const drag = useRef(null);
  const place = useRef(pointerAt);
  place.current = pointerAt;

  // Not onWheel, whose listener can't stop the page from scrolling as well.
  useEffect(() => {
    const stage = stageRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const at = place.current(e);
      setLook((look) => zoomed(look, timesFor(e), at));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [stageRef, setLook]);

  return {
    // Before the map's own, which would take the press for one on what is under it.
    onPointerDownCapture: (e) => {
      const onEmpty = e.button === 0 && !putting && !markAt(e.target);
      if (!onEmpty && e.button !== 1) return;
      // Or the browser's own scrolling starts.
      if (e.button === 1) e.preventDefault();
      e.stopPropagation();
      drag.current = { from: [e.clientX, e.clientY], last: [e.clientX, e.clientY], moving: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e) => {
      const held = drag.current;
      if (!held) return;
      if (!held.moving && Math.hypot(e.clientX - held.from[0], e.clientY - held.from[1]) < DRAG_FROM_PX) return;
      const by = [(held.last[0] - e.clientX) / size.w, (held.last[1] - e.clientY) / size.h];
      Object.assign(held, { moving: true, last: [e.clientX, e.clientY] });
      setLook((look) => panned(look, by));
    },
    onPointerUp: (e) => {
      const held = drag.current;
      drag.current = null;
      if (held && !held.moving && e.button === 0) onGround(e);
    },
    onPointerCancel: () => {
      drag.current = null;
    },
  };
}
