import { useEffect, useMemo, useRef } from "react";
import TrackLine, { START_REACH_PX } from "../overlays/TrackLine";
import useBoxSize from "@/hooks/useBoxSize";
import { fitOutline, pointAlong } from "@/lib/trackPath";

// One preview lap: quick, but slow enough to follow round a hairpin.
const LAP_MS = 8000;
// Clear space round the loop, with the buttons over its top.
const PAD = { top: 64, right: 48, bottom: 48, left: 48 };

// The Track page's Preview: `line` (courseLine's) and its timing points as the overlay draws them
// (TrackLine), on a dark panel with no layout image. While `running`, a dot goes round once at a steady
// rate, which is how a marker moves between two crossings of the start/finish, and then `onDone` is called.
export default function TrackPreview({ line: { outline, timingPoints }, running, onDone }) {
  const boxRef = useRef(null);
  const dotRef = useRef(null);
  const box = useBoxSize(boxRef);
  const done = useRef(onDone);
  done.current = onDone;

  const toPx = useMemo(() => {
    if (!outline || !box) return null;
    const start = pointAlong(outline, 0);
    return fitOutline(outline, box.w, box.h, PAD, [{ at: [start.x, start.y], radius: START_REACH_PX }]);
  }, [outline, box]);

  useEffect(() => {
    if (!running || !toPx) return undefined;
    let frame = null;
    const started = performance.now();
    const put = (fraction) => {
      const at = pointAlong(outline, fraction);
      const [x, y] = toPx([at.x, at.y]);
      dotRef.current?.setAttribute("transform", `translate(${x} ${y})`);
    };
    const step = (now) => {
      const fraction = Math.min(1, (now - started) / LAP_MS);
      put(fraction);
      if (fraction < 1) frame = requestAnimationFrame(step);
      else done.current();
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      put(0);
    };
  }, [running, outline, toPx]);

  const origin = outline ? pointAlong(outline, 0) : null;
  const start = toPx ? toPx([origin.x, origin.y]) : [0, 0];

  return (
    <div ref={boxRef} className="absolute inset-0 overflow-hidden bg-[#0f1626]">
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
          Once the line goes all the way round, this shows it as it goes on air
        </div>
      )}
    </div>
  );
}
