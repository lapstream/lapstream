import { useRef } from "react";
import { cn } from "@/lib/utils";
import { dragReadout } from "@/lib/raceEdits";
import { LANE_TABS, LANE_TIMES, formatRaceTime, formatSpan, levelY, signalPaths } from "@/lib/raceTimeline";
import { timerColours } from "@/lib/raceTimers";
import { OtherLines, OtherMarks } from "./OtherTimers";

// A flag's tab is wide enough for its label at 13px in the condensed face; narrower than that,
// a sliver until it is selected.
const TAB_CHAR_PX = 7.4;
// A lap time between two flags needs this much room to be written.
const LAP_LABEL_PX = 48;
// The readout beside a flag being dragged: its characters, and its padding.
const READOUT_CHAR_PX = 7.9;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// One flag: a pole down the lane and a tab at the top with its label when there is room. The
// start's is grey; a pass the timer timed is in its timer's colour (`colours`), one timed by hand purple and dashed; the
// selected one, or one being moved, orange. A flag that can be moved shows the sideways cursor.
function Flag({ x, width, label, kind, colours, selected, room, plotBottom, movable, onPointerDown, title }) {
  const tabWidth = room ? label.length * TAB_CHAR_PX + 12 : 8;
  const tabX = clamp(x - tabWidth / 2, 0, width - tabWidth);
  const pole = selected ? "stroke-selected" : kind === "hand" ? "stroke-hand" : kind === "start" ? "stroke-foreground/50" : colours.pole;
  const tab = selected ? "fill-selected" : kind === "hand" ? "fill-hand-bg" : kind === "start" ? "fill-secondary" : colours.tab;
  return (
    <g className={kind === "start" ? undefined : movable ? "cursor-ew-resize" : "cursor-pointer"} onPointerDown={onPointerDown} data-flag={label.replace("*", "")}>
      <title>{title}</title>
      <line x1={x} x2={x} y1={LANE_TABS - 4} y2={plotBottom} className={pole} strokeWidth={1.6} strokeDasharray={kind === "hand" && !selected ? "5 3" : undefined} />
      <rect x={tabX} y={4} width={tabWidth} height={19} rx={4} className={tab} />
      {room && (
        <text x={tabX + tabWidth / 2} y={18} textAnchor="middle" className={cn("pointer-events-none font-cond text-[13px] font-semibold", selected ? "fill-warn-foreground" : "fill-white")}>
          {label}
        </text>
      )}
      {/* Wider than they look, so a flag is easy to hit. */}
      <line x1={x} x2={x} y1={LANE_TABS} y2={plotBottom} stroke="transparent" strokeWidth={14} />
      <rect x={tabX - 3} y={2} width={tabWidth + 6} height={23} fill="transparent" />
    </g>
  );
}

// The height in a lane of a threshold on its timer slot, as a function of its value. A LapRF's threshold is a height above its
// timer slot's background (`aboveBackground`), so it is null, and none is drawn, while that isn't known; FPVGate's `enter` is a
// level of its own.
function thresholdY({ background }, { aboveBackground }, scale) {
  if (aboveBackground && background === null) return null;
  return (value) => levelY(aboveBackground ? background + value : value, scale);
}

// The timer slot's threshold as a dotted step line, stepping where each one sent took effect, or
// where a timer that sets its own moved it; and, for a pilot on another, the default (`usual`,
// null not to draw it) as a fainter line of dots. `y` is thresholdY's.
function Threshold({ thresholds, usual, y: yOf, x, width, view }) {
  if (!yOf || !thresholds.length) return null;
  const y = (value) => yOf(value).toFixed(1);
  const [from, to] = view;
  const inForce = thresholds.filter((entry) => entry.atMs <= from).at(-1) ?? thresholds[0];
  const steps = thresholds.filter((entry) => entry.atMs > from && entry.atMs < to);
  const d = `M0,${y(inForce.value)}${steps.map((entry) => `H${x(entry.atMs).toFixed(1)}V${y(entry.value)}`).join("")}H${width}`;
  return (
    <>
      <path d={d} className="pointer-events-none fill-none stroke-threshold opacity-80" strokeDasharray="5 4" />
      {usual !== null && <path data-default d={`M0,${y(usual)}H${width}`} className="pointer-events-none fill-none stroke-faint-foreground" strokeDasharray="1 5" />}
    </>
  );
}

// A threshold not yet sent, across the whole lane however it is zoomed: it is chosen by the peaks already flown, so it is drawn over
// them, in a colour of its own, and not only from the moment it would apply. Its number is in the panel, where it can't cover a peak.
function PendingThreshold({ value, y, width }) {
  if (!y || value === null) return null;
  return <path data-pending={value} d={`M0,${y(value).toFixed(1)}H${width}`} className="pointer-events-none fill-none stroke-threshold-pending" strokeWidth={1.5} strokeDasharray="6 3" />;
}

// A lap's time coloured by the level of the check that flags it.
const FLAGGED = { warn: "fill-warn font-semibold", bad: "fill-destructive font-semibold" };

// What each time under the lane is of, [{ key, fromMs, toMs, hand, lap }]: on the start/finish timer each lap,
// between two flags (`bounds`), and on a split timer (`split`) the sector that ends at each flag, unless where it
// began was missed. `lap` is the lap's number, for its checks, which a sector has none of.
function spansOf(bounds, split) {
  if (split) return bounds.filter((flag) => flag.fromMs !== null).map(({ key, fromMs, atMs, hand, fromHand }) => ({ key, fromMs, toMs: atMs, hand: hand || fromHand }));
  return bounds.slice(1).map((end, idx) => ({ key: end.key, fromMs: bounds[idx].atMs, toMs: end.atMs, hand: bounds[idx].hand || end.hand, lap: end.number }));
}

// The time of each of `spans` (spansOf) under the lane, where there's room to write it, with a bracket along a
// sector, which has no flag where it begins. One with a hand-timed end is purple and starred; a lap a
// check flags (`flagged`, by `${pilotId}:${lap}`) is coloured by the check's level.
function Times({ spans, x, width, foot, flagged, pilotId }) {
  return spans.map(({ key, fromMs, toMs, hand, lap }) => {
    const left = Math.max(x(fromMs), 0);
    const right = Math.min(x(toMs), width);
    if (right - left < LAP_LABEL_PX) return null;
    const tone = FLAGGED[flagged.get(`${pilotId}:${lap}`)] ?? (hand ? "fill-hand" : "fill-muted-foreground");
    return (
      <g key={key} className="pointer-events-none">
        {lap === undefined && <path d={`M${left + 3},${foot + 2}V${foot + 6}H${right - 3}V${foot + 2}`} className="fill-none stroke-faint-foreground/50" />}
        <text x={((left + right) / 2).toFixed(1)} y={foot + 18} textAnchor="middle" className={cn("font-mono text-[13px]", tone)}>
          {formatSpan(toMs - fromMs)}
          {hand ? "*" : ""}
        </text>
      </g>
    );
  });
}

// What a flag being moved says beside it: its time, and where the time comes from.
function Readout({ x, width, text, top }) {
  const boxWidth = text.length * READOUT_CHAR_PX + 14;
  const left = x + 10 + boxWidth > width ? x - 10 - boxWidth : x + 10;
  return (
    <g className="pointer-events-none">
      <rect x={left} y={top + 4} width={boxWidth} height={22} rx={4} className="fill-popover" />
      <text x={left + 7} y={top + 19} className="fill-foreground font-mono text-[13px]">
        {text}
      </text>
    </g>
  );
}

// Each detection that doesn't count, as a ring at its peak; dashed where the race director
// stopped it counting. Clicking one selects it.
function Detections({ detections, x, width, scale, toneAtMs, selectedKey, onSelect }) {
  return detections.map((detection) => {
    const cx = x(detection.atMs);
    if (cx < -8 || cx > width + 8) return null;
    const selected = selectedKey === detection.key;
    return (
      <circle
        key={detection.key}
        data-detection={detection.key}
        cx={cx.toFixed(1)}
        cy={levelY(detection.peak, scale).toFixed(1)}
        r={5.5}
        className={cn("cursor-pointer fill-lane hover:stroke-foreground", selected ? "stroke-selected" : "stroke-faint-foreground")}
        strokeWidth={selected ? 2.6 : 1.6}
        strokeDasharray={detection.status === "stopped" ? "2 2" : undefined}
        onClick={() => onSelect(detection.key)}
      >
        <title>{`A detection at ${formatRaceTime(detection.atMs - (toneAtMs ?? detection.atMs), 3)}, not counted: ${detection.reason}`}</title>
      </circle>
    );
  });
}

// The start's flag and each counted pass's, labelled where there's room between neighbours (or
// when selected). Pressing one picks it up (`onPick(key, event)`), to select or drag it.
function Flags({ bounds, colours, x, width, plotBottom, toneAtMs, selectedKey, editable, onPick }) {
  const roomAt = (idx) => {
    const gaps = [idx > 0 ? x(bounds[idx].atMs) - x(bounds[idx - 1].atMs) : Infinity, idx < bounds.length - 1 ? x(bounds[idx + 1].atMs) - x(bounds[idx].atMs) : Infinity];
    return Math.min(...gaps) > bounds[idx].label.length * TAB_CHAR_PX + 16;
  };
  return bounds.map((bound, idx) => {
    const bx = x(bound.atMs);
    if (bx < -30 || bx > width + 30) return null;
    const selected = selectedKey === bound.key || bound.moving;
    return (
      <Flag
        key={bound.key}
        x={bx}
        width={width}
        label={bound.hand ? `${bound.label}*` : bound.label}
        kind={bound.start ? "start" : bound.hand ? "hand" : "timer"}
        colours={colours}
        selected={selected}
        room={roomAt(idx) || selected}
        plotBottom={plotBottom}
        movable={editable}
        onPointerDown={bound.start ? undefined : (event) => onPick(bound.key, event)}
        title={bound.start ? "The start tone" : `${bound.label}${bound.fromMs === undefined ? "" : ` on lap ${bound.number}`} at ${formatRaceTime(bound.atMs - toneAtMs, bound.hand ? 2 : 3)}`}
      />
    );
  });
}

// The signal of the timer worked on, for a pilot with a timer slot on it.
function Signal({ store, timerSlot, view, width, scale, colours }) {
  const signal = timerSlot === null ? null : signalPaths(store, timerSlot - 1, view, width, scale);
  if (!signal) return null;
  return (
    <>
      <path d={signal.area} className={cn("pointer-events-none", colours.area)} />
      <path data-signal d={signal.line} className={cn("pointer-events-none fill-none", colours.line)} strokeWidth={1.4} strokeLinejoin="round" />
    </>
  );
}

// The moment now, while it is in view.
function Now({ x, width, plotBottom }) {
  if (x < 0 || x > width) return null;
  return <line x1={x} x2={x} y1={LANE_TABS - 4} y2={plotBottom} className="pointer-events-none stroke-live" strokeWidth={1.6} />;
}

// The lane's flags as drawn: at the start/finish line the start's at the tone, then each counted pass, with one being
// dragged or nudged at where it has got to (timed by hand unless it sits on a detection).
function boundsOf(lane, toneAtMs, moving) {
  const flags = lane.flags.map((flag) => {
    if (!moving || moving.key !== flag.key) return flag;
    return { ...flag, atMs: moving.atMs, hand: moving.crossingId === undefined, moving: true };
  });
  return [...(toneAtMs === null || lane.split ? [] : [{ key: "start", atMs: toneAtMs, label: "Start", start: true }]), ...flags];
}

// One pilot's lane of the race timeline, `width` × `height` px across `view` (ms on the server's
// clock): the grid, the time before the tone shaded, the threshold, the timer slot's signal from
// `store`, each detection that doesn't count as a ring, each pass that does as a flag with the lap times between, and the moment now
// while the race runs, on the `levels` of its timer (from the server), in its timer's colour. Clicking a
// flag or a ring selects it. Behind it are the race's `others`, its other timers (OtherTimers.jsx): their signals
// too with `lines`, and no labels when `crowded`; clicking a crossing of one goes to `onChoose`.
// While the race can be changed (`edits`, useRaceEdits) a flag drags, a double-click places a
// lap, and so does a click while adding one; `moving` is a flag being dragged or nudged in this lane ({ key, atMs, crossingId,
// readout }). `flagged` is the laps the race's checks flag (lib/raceChecks.js), with each check's
// level.
export default function LanePlot({ lane, levels, view, width, height, ticks, store, toneAtMs, nowMs, running, usual, pending, selectedKey, onSelect, edits, moving, flagged, others, lines, crowded, onChoose }) {
  const svgRef = useRef(null);
  const [from, to] = view;
  const top = LANE_TABS;
  const plot = height - LANE_TABS - LANE_TIMES;
  const scale = { top, plot, signal: levels.signal };
  const levelOf = thresholdY(lane, levels.threshold, scale);
  const msPerPx = (to - from) / width;
  const x = (atMs) => ((atMs - from) / (to - from)) * width;
  const pointerX = (event) => event.clientX - svgRef.current.getBoundingClientRect().left;
  const colours = timerColours(lane.split ?? 0);
  const bounds = boundsOf(lane, toneAtMs, moving);
  const toneX = toneAtMs === null ? null : clamp(x(toneAtMs), 0, width);
  const editable = edits.editable && lane.timerSlot !== null;
  const place = (event) => editable && edits.place(lane.timerSlot, from + pointerX(event) * msPerPx, msPerPx);
  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      className="block touch-none"
      aria-label={`${lane.seat.callsign || lane.seat.name}'s lane`}
      onPointerMove={(event) => moving && edits.dragTo(from + pointerX(event) * msPerPx, pointerX(event), msPerPx)}
      onPointerUp={() => edits.drag && edits.endDrag()}
    >
      {ticks.map((tick) => (
        <line key={tick.atMs} x1={tick.x} x2={tick.x} y1={top} y2={top + plot} className="pointer-events-none stroke-white/5" />
      ))}
      {toneX !== null && toneX > 0 && <rect x={0} y={top} width={toneX} height={plot} className="pointer-events-none fill-white/[0.035]" />}
      {lines && <OtherLines others={others} crowded={crowded} plot={{ view, width, top, plot }} />}
      {/* The plot itself: a double-click places a lap, as does a click while adding one. */}
      <rect
        data-plot
        x={0}
        y={top}
        width={width}
        height={plot}
        fill="transparent"
        className={edits.adding ? "cursor-crosshair" : undefined}
        onClick={(event) => edits.adding && place(event)}
        onDoubleClick={place}
      />
      <Threshold thresholds={lane.thresholds} usual={usual} y={levelOf} x={x} width={width} view={view} />
      <Signal store={store} timerSlot={lane.timerSlot} view={view} width={width} scale={scale} colours={colours} />
      <PendingThreshold value={pending} y={levelOf} width={width} />
      <Detections detections={lane.detections} x={x} width={width} scale={scale} toneAtMs={toneAtMs} selectedKey={selectedKey} onSelect={onSelect} />
      <Times spans={spansOf(bounds, lane.split)} x={x} width={width} foot={top + plot} flagged={flagged} pilotId={lane.seat.pilotId} />
      <OtherMarks others={others} x={x} width={width} plotBottom={top + plot} toneAtMs={toneAtMs} lines={lines} crowded={crowded} onChoose={onChoose} />
      <Flags
        bounds={bounds}
        colours={colours}
        x={x}
        width={width}
        plotBottom={top + plot}
        toneAtMs={toneAtMs}
        selectedKey={selectedKey}
        editable={editable}
        onPick={(key, event) => {
          if (!editable) return onSelect(key);
          event.currentTarget.ownerSVGElement.setPointerCapture(event.pointerId);
          edits.startDrag(lane.timerSlot, key, pointerX(event));
        }}
      />
      {moving?.readout && <Readout x={x(moving.atMs)} width={width} text={moving.readout} top={top} />}
      {running && <Now x={x(nowMs)} width={width} plotBottom={top + plot} />}
    </svg>
  );
}

// What a lane draws of a flag being dragged or nudged in it, from useRaceEdits's `drag` and
// `nudge`, or null when none is.
export function movingIn(lane, edits, toneAtMs) {
  const { drag, nudge } = edits;
  const held = (moved) => moved?.timerSlot === lane.timerSlot && lane.flags.some((flag) => flag.key === moved.key);
  if (held(drag) && drag.target) return { key: drag.key, ...drag.target, readout: dragReadout(drag.target, toneAtMs) };
  if (held(drag)) return { key: drag.key, atMs: lane.flags.find((flag) => flag.key === drag.key).atMs };
  if (held(nudge)) return { key: nudge.key, atMs: nudge.atMs, readout: dragReadout({ atMs: nudge.atMs, how: "hand" }, toneAtMs) };
  return null;
}
