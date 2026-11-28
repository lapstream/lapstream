import { useEffect, useRef, useState } from "react";
import useBoxSize from "@/hooks/useBoxSize";
import { timerOnOutline, nearestOnOutline, outlinePath, trackOutline } from "@/lib/trackPath";
import { Chevrons, TIMER_COLOUR, SectorTimers } from "../overlays/TrackLine";

// Marks along the traced line saying which way round the race goes, as fractions of a lap.
const ARROWS = Array.from({ length: 8 }, (_, i) => (i + 0.5) / 8);
// The plain grid traced on when there is no layout image.
const GRID = {
  backgroundImage:
    "linear-gradient(to right, rgb(255 255 255 / 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.06) 1px, transparent 1px)",
  backgroundSize: "40px 40px",
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));
// Which of the trace's lists a selection or drag of `kind` is in.
const listOf = (kind) => (kind === "timer" ? "sectorTimers" : "points");

// The traced loop, `toPx` mapping it onto the canvas: a halo so it shows on any layout, the
// line, its `sectorTimers` as the overlay draws them, arrows for the direction, and a wide
// invisible copy that a click on the line lands on.
function TracedLine({ outline, toPx, sectorTimers }) {
  const d = outlinePath(outline, toPx);
  return (
    <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <path d={d} stroke="rgb(0 0 0 / 0.55)" strokeWidth={7} />
      <path d={d} className="stroke-primary" strokeWidth={3} />
      <SectorTimers outline={outline} toPx={toPx} sectorTimers={sectorTimers} />
      <Chevrons outline={outline} toPx={toPx} fractions={ARROWS} d="M-4 -5L2 0L-4 5" stroke="#ffffff" strokeWidth={2} />
      <path data-role="line" d={d} stroke="transparent" strokeWidth={16} pointerEvents="stroke" className="cursor-copy" />
    </g>
  );
}

// The points, numbered in race order, at `toPx`; point 1 is white and labelled S/F. `inert`
// while the sector timer tool is on, so a click meant for a timer never catches a point.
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
        <text x={x} y={y} dy="0.35em" textAnchor="middle" fontSize={11} fontWeight={600} pointerEvents="none" className={start ? "fill-black" : "fill-foreground"}>
          {i + 1}
        </text>
        {start && (
          <text x={x + 15} y={y - 13} fontSize={12} fontWeight={700} pointerEvents="none" className="fill-white" stroke="rgb(0 0 0 / 0.7)" strokeWidth={3} paintOrder="stroke">
            S/F
          </text>
        )}
      </g>
    );
  });
}

// A handle on each sector timer, where it sits on the line, to select and drag it by; `inert`
// while the point tool is on.
function TimerHandles({ outline, sectorTimers, toPx, selected, inert }) {
  return sectorTimers.map((timer, i) => {
    const at = timerOnOutline(outline, timer);
    const [x, y] = toPx([at.x, at.y]);
    return (
      <circle
        key={i}
        data-timer={i}
        cx={x}
        cy={y}
        r={i === selected ? 10 : 8}
        fill={TIMER_COLOUR}
        stroke="#ffffff"
        strokeWidth={i === selected ? 3 : 2}
        pointerEvents={inert ? "none" : undefined}
        className={inert ? "" : "cursor-grab"}
      />
    );
  });
}

// The canvas's keys while it is on screen: Delete or Backspace removes the selected point or
// sector timer (of the tool in use), Ctrl+Z undoes and Escape lets go of the selection. Ignored while
// typing in a field.
function useTraceKeys({ trace, tool, selected, setSelected, edit, remember, undo }) {
  useEffect(() => {
    const onKey = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
      const list = selected && selected.kind === (tool === "timers" ? "timer" : "point") ? listOf(selected.kind) : null;
      if ((e.key === "Delete" || e.key === "Backspace") && list && selected.index < trace[list].length) {
        e.preventDefault();
        remember();
        edit({ ...trace, [list]: trace[list].filter((_, i) => i !== selected.index) });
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
  }, [trace, tool, selected, setSelected, edit, remember, undo]);
}

// The canvas's pointer: with the point `tool`, a click on empty space adds the next point and a
// click on the line puts one there; with the sector timer tool, a click on the line adds a timer.
// Either way what was clicked or added is selected, and dragging moves it -- a timer along the line.
// Its old place is kept for Undo only once it moves: a click that only selects changes nothing.
function useTracePointer({ trace, tool, outline, aspect, pointerAt, setSelected, edit, remember }) {
  const drag = useRef(null);
  // The nearest point of the line to the pointer, as fractions of the drawing area.
  const onLine = (e) => {
    const [x, y] = pointerAt(e);
    const at = nearestOnOutline(outline, [x * aspect, y]);
    return [clamp01(at.x / aspect), clamp01(at.y)];
  };
  // Adds `value` at `index` of the trace's `list`, and holds it.
  const add = (list, index, value) => {
    remember();
    edit({ ...trace, [list]: [...trace[list].slice(0, index), value, ...trace[list].slice(index)] }, { save: false });
    return { kind: list === "sectorTimers" ? "timer" : "point", index, changed: true };
  };

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    const { point, timer, role } = e.target.dataset;
    const onTheLine = role === "line" && outline;
    let held = null;
    if (tool === "timers") {
      if (timer !== undefined) held = { kind: "timer", index: Number(timer), changed: false };
      else if (onTheLine) held = add("sectorTimers", trace.sectorTimers.length, onLine(e));
    } else if (point !== undefined) {
      held = { kind: "point", index: Number(point), changed: false };
    } else {
      const here = pointerAt(e);
      held = add("points", onTheLine ? nearestOnOutline(outline, [here[0] * aspect, here[1]]).span + 1 : trace.points.length, here);
    }
    setSelected(held && { kind: held.kind, index: held.index });
    if (!held) return;
    drag.current = held;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e) => {
    const held = drag.current;
    if (!held) return;
    if (!held.changed) {
      remember();
      held.changed = true;
    }
    const list = listOf(held.kind);
    const value = held.kind === "timer" ? onLine(e) : pointerAt(e);
    edit({ ...trace, [list]: trace[list].map((v, i) => (i === held.index ? value : v)) }, { save: false });
  };

  const onPointerUp = () => {
    const held = drag.current;
    drag.current = null;
    if (held?.changed) edit(trace);
  };

  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp };
}

// The tracing canvas: the layout image, faded to `fade`, under the line being traced and its
// sector timers. `trace` is { points, sectorTimers }; `tool` says which a click places ("points"
// or "timers"). Point 1 is the start/finish and the click order is the race's direction. `edit`,
// `remember` and `undo` are useTrackEditor's.
export default function TraceCanvas({ trace, aspect, layoutUrl, fade, tool, edit, remember, undo }) {
  const svgRef = useRef(null);
  const size = useBoxSize(svgRef) || { w: 0, h: 0 };
  const [selected, setSelected] = useState(null);
  useTraceKeys({ trace, tool, selected, setSelected, edit, remember, undo });

  const outline = trackOutline(trace.points, aspect);
  // The outline is in the drawing area's units (x 0..aspect); points are fractions of it.
  const outlinePx = ([x, y]) => [(x / aspect) * size.w, y * size.h];
  const pointPx = ([x, y]) => [x * size.w, y * size.h];
  const pointerAt = (e) => {
    const r = svgRef.current.getBoundingClientRect();
    return [clamp01((e.clientX - r.left) / r.width), clamp01((e.clientY - r.top) / r.height)];
  };
  const pointer = useTracePointer({ trace, tool, outline, aspect, pointerAt, setSelected, edit, remember });
  const chosen = (kind) => (selected?.kind === kind ? selected.index : null);

  const [a, b] = trace.points.map(pointPx);
  return (
    <div className="relative w-full select-none overflow-hidden rounded-md bg-field" style={{ aspectRatio: aspect }}>
      {layoutUrl ? (
        <img src={layoutUrl} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" style={{ opacity: fade }} />
      ) : (
        <div className="absolute inset-0" style={GRID} />
      )}
      <svg ref={svgRef} className={`absolute inset-0 h-full w-full touch-none ${tool === "timers" ? "" : "cursor-crosshair"}`} {...pointer}>
        {outline && <TracedLine outline={outline} toPx={outlinePx} sectorTimers={trace.sectorTimers} />}
        {trace.points.length === 2 && <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="stroke-primary" strokeWidth={3} />}
        <TracePoints points={trace.points} toPx={pointPx} selected={chosen("point")} inert={tool === "timers"} />
        {outline && <TimerHandles outline={outline} sectorTimers={trace.sectorTimers} toPx={outlinePx} selected={chosen("timer")} inert={tool !== "timers"} />}
      </svg>
    </div>
  );
}
