import { useEffect, useRef, useState } from "react";
import useBoxSize from "@/hooks/useBoxSize";
import { nearestOnOutline, outlinePath, spotOnOutline, trackOutline } from "@/lib/trackPath";
import { Chevrons, TIMING_POINT_COLOUR, TimingPoints } from "../overlays/TrackLine";
import MovedTimer from "./MovedTimer";

// Marks along the traced line saying which way round the race goes, as fractions of a lap.
const ARROWS = Array.from({ length: 8 }, (_, i) => (i + 0.5) / 8);
// The plain grid traced on when there is no layout image.
const GRID = {
  backgroundImage:
    "linear-gradient(to right, rgb(255 255 255 / 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.06) 1px, transparent 1px)",
  backgroundSize: "40px 40px",
};

// How far the pointer goes, in px, before a press on something is a drag: a click's own wobble isn't one.
const DRAG_FROM_PX = 4;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
// What is selected or dragged, `held`, is `{ kind: "point", index }` or `{ kind: "timingPoint", id }`: a
// timing point dragged past another changes places with it, but never its id.
const isHeld = (held, kind, key) => held?.kind === kind && (kind === "point" ? held.index : held.id) === key;
// `trace` with `held` at `spot`, [x, y], or taken out for a null one.
function withHeld(trace, held, spot) {
  const change = (list, keyOf, moved) => list.flatMap((entry, idx) => (!isHeld(held, held.kind, keyOf(entry, idx)) ? [entry] : spot ? [moved(entry)] : []));
  if (held.kind === "point") return { ...trace, points: change(trace.points, (_, idx) => idx, () => spot) };
  return { ...trace, timingPoints: change(trace.timingPoints, ({ id }) => id, ({ id }) => ({ id, at: spot })) };
}
// An id no timing point has had: the timers and the races at a place name it by that.
const newId = () => Math.random().toString(36).slice(2, 10);
// The id of the timing point `id` at a new place on the course. Its first part stays, which is how the timer
// there goes with it (server/services/timing/timingPoints.js).
const movedId = (id) => `${id.split("-")[0]}-${newId()}`;

// The traced loop, `toPx` mapping it onto the canvas: a halo so it shows on any layout, the
// line, its `timingPoints` as the overlay draws them, arrows for the direction, and a wide
// invisible copy that a click on the line lands on.
function TracedLine({ outline, toPx, timingPoints }) {
  const d = outlinePath(outline, toPx);
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} stroke="rgb(0 0 0 / 0.55)" strokeWidth={7} />
      <path d={d} className="stroke-primary" strokeWidth={3} />
      <TimingPoints outline={outline} toPx={toPx} timingPoints={timingPoints} />
      <Chevrons outline={outline} toPx={toPx} fractions={ARROWS} d="M-4 -5L2 0L-4 5" stroke="#ffffff" strokeWidth={2} />
      <path data-role="line" d={d} stroke="transparent" strokeWidth={16} pointerEvents="stroke" className="cursor-copy" />
    </g>
  );
}

// The points, numbered in race order, at `toPx`; point 1 is white and labelled S/F. `inert`
// while the timing point tool is on, so a click meant for the line never catches a point, and without
// their numbers, as the timing points have their own then.
function TracePoints({ points, toPx, selected, inert }) {
  return points.map((p, i) => {
    const [x, y] = toPx(p);
    const start = i === 0;
    return (
      <g key={i}>
        <circle
          data-point={i}
          cx={x}
          cy={y}
          r={i === selected ? 12 : 10}
          pointerEvents={inert ? "none" : undefined}
          className={`stroke-primary ${inert ? "" : "cursor-grab"} ${start ? "fill-white" : "fill-card"}`}
          strokeWidth={i === selected ? 3 : 2}
        />
        {!inert && (
          <text x={x} y={y} dy="0.35em" textAnchor="middle" fontSize={11} fontWeight={600} pointerEvents="none" className={start ? "fill-black" : "fill-foreground"}>
            {i + 1}
          </text>
        )}
        {start && (
          <text x={x + 15} y={y - 13} fontSize={12} fontWeight={700} pointerEvents="none" className="fill-white" stroke="rgb(0 0 0 / 0.7)" strokeWidth={3} paintOrder="stroke">
            S/F
          </text>
        )}
      </g>
    );
  });
}

// A handle on each timing point, where it sits on the line, to select and drag it by, with its number in
// course order, as the Timing page calls it. Small, unnumbered and `inert` while the point tool is on.
function TimingPointHandles({ outline, timingPoints, toPx, held, inert }) {
  return timingPoints.map(({ id, at }, idx) => {
    const spot = spotOnOutline(outline, at);
    const [x, y] = toPx([spot.x, spot.y]);
    const selected = isHeld(held, "timingPoint", id);
    return (
      <g key={id}>
        <circle
          data-timing-point={id}
          cx={x}
          cy={y}
          r={inert ? 8 : 11}
          fill={TIMING_POINT_COLOUR}
          stroke="#ffffff"
          strokeWidth={selected ? 4 : 2}
          pointerEvents={inert ? "none" : undefined}
          className={inert ? "" : "cursor-grab"}
        />
        {!inert && (
          <text x={x} y={y} dy="0.35em" textAnchor="middle" fontSize={12} fontWeight={700} pointerEvents="none" className="fill-white">
            {idx + 1}
          </text>
        )}
      </g>
    );
  });
}

// The canvas's keys while it is on screen: Delete or Backspace removes the selected point or
// timing point (of the tool in use), Ctrl+Z undoes and Escape lets go of the selection. Ignored while
// typing in a field, and while `asking` with a dialog over the canvas.
function useTraceKeys({ trace, tool, selected, setSelected, edit, remember, undo, asking }) {
  useEffect(() => {
    const onKey = (e) => {
      if (asking || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      if ((e.key === "Delete" || e.key === "Backspace") && selected?.kind === tool) {
        e.preventDefault();
        remember();
        edit(withHeld(trace, selected, null));
        setSelected(null);
      } else if (e.key === "z" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        undo();
        setSelected(null);
      } else if (e.key === "Escape") {
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [trace, tool, selected, setSelected, edit, remember, undo, asking]);
}

// The canvas's pointer: with the point `tool`, a click on empty space adds the next point and a
// click on the line puts one there; with the timing point tool, a click on the line adds one of those.
// Either way what was clicked or added is selected, and dragging moves it -- a timing point along the line.
// Its old place is kept for Undo only once it moves: a click that only selects changes nothing. `onMoved(held)`
// says a drag has ended, for it to be saved.
function useTracePointer({ trace, tool, outline, aspect, pointerAt, setSelected, edit, remember, onMoved }) {
  const drag = useRef(null);
  // The nearest point of the line to the pointer, as fractions of the drawing area.
  const onLine = (e) => {
    const [x, y] = pointerAt(e);
    const at = nearestOnOutline(outline, [x * aspect, y]);
    return [clamp01(at.x / aspect), clamp01(at.y)];
  };
  // Adds a point at `index`, or a timing point, at `spot`, and holds it.
  const addPoint = (index, spot) => {
    remember();
    edit({ ...trace, points: [...trace.points.slice(0, index), spot, ...trace.points.slice(index)] }, { save: false });
    return { kind: "point", index, changed: true };
  };
  const addTimingPoint = (spot) => {
    const id = newId();
    remember();
    edit({ ...trace, timingPoints: [...trace.timingPoints, { id, at: spot }] }, { save: false });
    return { kind: "timingPoint", id, changed: true };
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    const { point, timingPoint, role } = e.target.dataset;
    const onTheLine = role === "line" && outline;
    let held = null;
    if (tool === "timingPoint") {
      if (timingPoint !== undefined) held = { kind: "timingPoint", id: timingPoint, changed: false };
      else if (onTheLine) held = addTimingPoint(onLine(e));
    } else if (point !== undefined) {
      held = { kind: "point", index: Number(point), changed: false };
    } else {
      const here = pointerAt(e);
      held = addPoint(onTheLine ? nearestOnOutline(outline, [here[0] * aspect, here[1]]).span + 1 : trace.points.length, here);
    }
    setSelected(held && { ...held });
    if (!held) return;
    drag.current = { ...held, from: [e.clientX, e.clientY] };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const held = drag.current;
    if (!held) return;
    if (!held.changed) {
      if (Math.hypot(e.clientX - held.from[0], e.clientY - held.from[1]) < DRAG_FROM_PX) return;
      remember();
      held.changed = true;
    }
    edit(withHeld(trace, held, held.kind === "timingPoint" ? onLine(e) : pointerAt(e)), { save: false });
  };

  const onPointerUp = () => {
    const held = drag.current;
    drag.current = null;
    if (held?.changed) onMoved(held);
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
}

// The tracing canvas: the layout image, faded to `fade`, under the line being traced and its
// timing points. `trace` is { points, timingPoints }, and `timedPoints` the ids of the timing points races
// have been timed at, which ask whether the timer has moved too when dragged; `tool` says which a click places ("point"
// or "timingPoint"). Point 1 is the start/finish and the click order is the race's direction. `edit`,
// `remember` and `undo` are useTrackEditor's.
export default function TraceCanvas({ trace, timedPoints, aspect, layoutUrl, fade, tool, edit, remember, undo }) {
  const svgRef = useRef(null);
  const size = useBoxSize(svgRef) || { w: 0, h: 0 };
  const [selected, setSelected] = useState(null);
  // The id of the timing point just dragged, until the race director says whether its timer moved.
  const [asking, setAsking] = useState(null);
  useTraceKeys({ trace, tool, selected, setSelected, edit, remember, undo, asking });
  const onMoved = ({ kind, id }) => (kind === "timingPoint" && timedPoints.includes(id) ? setAsking(id) : edit(trace));
  const onAnswer = (moved) => {
    setAsking(null);
    if (moved === null) return undo();
    if (!moved) return edit(trace);
    const id = movedId(asking);
    setSelected({ kind: "timingPoint", id });
    return edit({ ...trace, timingPoints: trace.timingPoints.map((point) => (point.id === asking ? { ...point, id } : point)) });
  };

  const outline = trackOutline(trace.points, aspect);
  // The outline is in the drawing area's units (x 0..aspect); points are fractions of it.
  const outlinePx = ([x, y]) => [(x / aspect) * size.w, y * size.h];
  const pointPx = ([x, y]) => [x * size.w, y * size.h];
  const pointerAt = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)];
  };
  const pointer = useTracePointer({ trace, tool, outline, aspect, pointerAt, setSelected, edit, remember, onMoved });

  const [a, b] = trace.points.map(pointPx);
  return (
    <div className="relative w-full select-none overflow-hidden rounded-md bg-field" style={{ aspectRatio: aspect }}>
      {layoutUrl ? (
        <img src={layoutUrl} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity: fade }} />
      ) : (
        <div className="absolute inset-0" style={GRID} />
      )}
      <svg ref={svgRef} className={`absolute inset-0 h-full w-full touch-none ${tool === "timingPoint" ? "" : "cursor-crosshair"}`} {...pointer}>
        {outline && <TracedLine outline={outline} toPx={outlinePx} timingPoints={trace.timingPoints} />}
        {trace.points.length === 2 && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="stroke-primary" strokeWidth={3} />}
        <TracePoints points={trace.points} toPx={pointPx} selected={selected?.kind === "point" ? selected.index : null} inert={tool === "timingPoint"} />
        {outline && <TimingPointHandles outline={outline} timingPoints={trace.timingPoints} toPx={outlinePx} held={selected} inert={tool !== "timingPoint"} />}
      </svg>
      {asking && <MovedTimer number={trace.timingPoints.findIndex(({ id }) => id === asking) + 1} onAnswer={onAnswer} />}
    </div>
  );
}
