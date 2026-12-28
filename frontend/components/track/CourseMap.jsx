import { useRef } from "react";
import useBoxSize from "@/hooks/useBoxSize";
import { outlinePath } from "@/lib/trackPath";
import { Chevrons, TimingPoints } from "../overlays/TrackLine";
import { ControlPointMarks, ObstacleMarks, TimingPointHandles } from "./CourseMarks";
import { nearestOnOutline } from "@shared/trackLine.mjs";
import { asTheyStand, numbersOn, selectedObstacle } from "./coursePlan";
import useMapPointer, { clamp01, markAt } from "./useMapPointer";
import useMapView from "./useMapView";
import useMovedTimer from "./useMovedTimer";

// Marks along the line saying which way round the race goes, as fractions of a lap.
const ARROWS = Array.from({ length: 8 }, (_, i) => (i + 0.5) / 8);
const GRID_PX = 40;
// The plain grid drawn on when there is no layout image.
const GRID = {
  backgroundImage:
    "linear-gradient(to right, rgb(255 255 255 / 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.06) 1px, transparent 1px)",
};

// The line, `toPx` mapping it onto the map: a halo so it shows on any layout, the line itself, its timing points
// as the overlay draws them, arrows for the direction, and a wide invisible copy that a click on the line
// lands on.
function CourseLine({ line, toPx, adding }) {
  const { outline, timingPoints } = line;
  const d = outlinePath(outline, toPx);
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} stroke="rgb(0 0 0 / 0.55)" strokeWidth={7} />
      <path d={d} className="stroke-primary" strokeWidth={3} />
      <TimingPoints outline={outline} toPx={toPx} timingPoints={timingPoints} />
      <Chevrons outline={outline} toPx={toPx} fractions={ARROWS} d="M-4 -5L2 0L-4 5" stroke="#ffffff" strokeWidth={2} />
      <path data-role="line" d={d} stroke="transparent" strokeWidth={24} pointerEvents="stroke" className={adding ? "cursor-copy" : ""} />
    </g>
  );
}

// The course from above, to draw and change: the layout image, faded to `fade`, under the line and what is on
// it, as big as fits its box at first, and then as `look` says (mapZoom.js), which `onLook` sets. `track` is useTrackEditor's and
// `editing` useCourseEditing's.
export default function CourseMap({ track, editing, fade, look, onLook }) {
  const { plan, line, aspect, layoutUrl } = track;
  const { selected, adding } = editing;
  const stageRef = useRef(null);
  const areaRef = useRef(null);
  const stage = useBoxSize(stageRef) || { w: 0, h: 0 };
  const whole = Math.min(stage.w, stage.h * aspect);
  const w = whole * look.zoom;
  const h = w / aspect;
  const { onMoved, question } = useMovedTimer(track, editing);

  // The outline is in the drawing area's units (x 0..aspect); places are fractions of it.
  const linePx = ([x, y]) => [(x / aspect) * w, y * h];
  const placePx = ([x, y]) => [x * w, y * h];
  const pointerAt = (e) => {
    const r = areaRef.current.getBoundingClientRect();
    return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)];
  };
  const lineAt = (e) => {
    if (e.target.dataset.role !== "line") return null;
    const [x, y] = pointerAt(e);
    return nearestOnOutline(line.outline, [x * aspect, y]);
  };
  const { click, handlers } = useMapPointer({ track, editing, pointerAt, pressedAt: (e) => markAt(e.target), lineAt, onMoved });
  const looking = useMapView({ stageRef, setLook: onLook, pointerAt, size: { w, h }, putting: Boolean(adding) && adding !== "menu", onGround: click });

  const { course, loneTimingPoints } = plan;
  return (
    <>
      <div ref={stageRef} className="absolute inset-0 touch-none select-none overflow-hidden" {...looking}>
        <div className="absolute" style={{ width: w, height: h, left: stage.w / 2 - look.middle[0] * w, top: stage.h / 2 - look.middle[1] * h }}>
          {layoutUrl ? (
            <img src={layoutUrl} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity: fade }} />
          ) : (
            <div className="absolute inset-0" style={{ ...GRID, backgroundSize: `${GRID_PX * look.zoom}px ${GRID_PX * look.zoom}px` }} />
          )}
          <svg ref={areaRef} role="img" aria-label="The course from above" className={`absolute inset-0 h-full w-full touch-none overflow-visible ${adding ? "cursor-crosshair" : ""}`} {...handlers}>
            {line.outline ? (
              <CourseLine line={line} toPx={linePx} adding={adding} />
            ) : (
              <polyline points={line.points.map((point) => placePx(point).join()).join(" ")} fill="none" className="stroke-primary" strokeWidth={3} />
            )}
            <ControlPointMarks course={course} selectedIndex={selected?.kind === "controlPoint" ? selected.index : null} toPx={placePx} />
            <ObstacleMarks
              obstacles={asTheyStand(plan, line, aspect)}
              numbersOf={(id) => numbersOn(plan, id)}
              startId={course[0]?.obstacle}
              selectedId={selectedObstacle(plan, selected)}
              toPx={placePx}
              side={Math.min(w, h)}
              zoom={look.zoom}
            />
            <TimingPointHandles line={line} alone={loneTimingPoints} selectedId={selected?.id} toPx={placePx} />
          </svg>
        </div>
      </div>
      {question}
    </>
  );
}
