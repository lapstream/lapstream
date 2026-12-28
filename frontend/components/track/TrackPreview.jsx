import { useEffect, useMemo, useRef } from "react";
import TrackLine, { START_REACH_PX } from "../overlays/TrackLine";
import useBoxSize from "@/hooks/useBoxSize";
import { drawingArea } from "./drawingArea";
import { fitOutline, pointAlong, trackOutline } from "@/lib/trackPath";

// One preview lap: quick, but slow enough to follow round a hairpin.
const LAP_MS = 8000;
// Clear space round the loop, on every side.
const PAD = { top: 48, right: 48, bottom: 48, left: 48 };

// The Track page's Preview: the line and its `timingPoints` as the overlay draws them
// (TrackLine), on a dark panel with no layout image. Each change of `run` sends a dot round once
// at a steady rate, which is how a marker moves between two crossings of the start/finish.
export default function TrackPreview({ points, timingPoints, aspect, run }) {
  const boxRef = useRef(null);
  const dotRef = useRef(null);
  const box = useBoxSize(boxRef);

  const outline = useMemo(() => trackOutline(points, aspect), [points, aspect]);
  const toPx = useMemo(() => {
    if (!outline || !box) return null;
    const start = pointAlong(outline, 0);
    return fitOutline(outline, box.w, box.h, PAD, [{ at: [start.x, start.y], radius: START_REACH_PX }]);
  }, [outline, box]);

  useEffect(() => {
    if (!run || !toPx) return undefined;
    let frame = null;
    const started = performance.now();
    const step = (now) => {
      const fraction = Math.min(1, (now - started) / LAP_MS);
      const at = pointAlong(outline, fraction);
      const [x, y] = toPx([at.x, at.y]);
      dotRef.current?.setAttribute("transform", `translate(${x} ${y})`);
      if (fraction < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [run, outline, toPx]);

  const origin = outline ? pointAlong(outline, 0) : null;
  const start = toPx ? toPx([origin.x, origin.y]) : [0, 0];

  return (
    <div ref={boxRef} className="relative mx-auto w-full overflow-hidden rounded-md bg-[#0f1626]" style={drawingArea(aspect)}>
      {toPx ? (
        <>
          <TrackLine className="absolute inset-0" outline={outline} toPx={toPx} box={box} timingPoints={timingPoints} />
          <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
            <g ref={dotRef} transform={`translate(${start[0]} ${start[1]})`}>
              <circle r={9} fill="#22d3ee" stroke="#0b1120" strokeWidth={3} />
            </g>
          </svg>
        </>
      ) : (
        <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
          Trace at least three points to see the track as it goes on air
        </div>
      )}
    </div>
  );
}
