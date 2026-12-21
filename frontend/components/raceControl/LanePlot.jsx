import { useRef } from "react";
import { cn } from "@/lib/utils";
import { dragReadout } from "@/lib/raceEdits";
import { LANE_TABS, LANE_TIMES, formatRaceTime, formatSpan, levelY, signalPaths } from "@/lib/raceTimeline";

// A flag's tab is wide enough for its label at 13px in the condensed face; narrower than that,
// a sliver until it is selected.
const TAB_CHAR_PX = 7.4;
// A lap time between two flags needs this much room to be written.
const LAP_LABEL_PX = 48;
// The readout beside a flag being dragged: its characters, and its padding.
const READOUT_CHAR_PX = 7.9;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// One flag: a pole down the lane and a tab at the top with its label when there is room. The
// start's is grey; a pass the timer timed is blue, one timed by hand purple and dashed; the
// selected one, or one being moved, orange. A flag that can be moved shows the sideways cursor.
function Flag({ x, width, label, kind, selected, room, plotBottom, movable, onPointerDown, title }) {
  const tabWidth = room ? label.length * TAB_CHAR_PX + 12 : 8;
  const tabX = clamp(x - tabWidth / 2, 0, width - tabWidth);
  const pole = selected ? "stroke-selected" : kind === "hand" ? "stroke-hand" : kind === "start" ? "stroke-foreground/50" : "stroke-flag";
  const tab = selected ? "fill-selected" : kind === "hand" ? "fill-hand-bg" : kind === "start" ? "fill-secondary" : "fill-primary";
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

// The timer slot's threshold as a dotted step line, stepping where each one sent took effect, and
// one not yet sent as an orange preview from the moment it would apply. A LapRF's threshold is a
// height above its timer slot's background (`aboveBackground`), so it isn't drawn while that
// isn't known; FPVGate's `enter` is a level of its own.
function Threshold({ thresholds, background, aboveBackground, pending, x, width, view, fromX, scale }) {
  if ((aboveBackground && background === null) || !thresholds.length) return null;
  const y = (value) => levelY(aboveBackground ? background + value : value, scale).toFixed(1);
  const [from, to] = view;
  const inForce = thresholds.filter((entry) => entry.atMs <= from).at(-1) ?? thresholds[0];
  const steps = thresholds.filter((entry) => entry.atMs > from && entry.atMs < to);
  const d = `M0,${y(inForce.value)}${steps.map((entry) => `H${x(entry.atMs).toFixed(1)}V${y(entry.value)}`).join("")}H${width}`;
  const pendingY = pending === null ? null : Number(y(pending));
  return (
    <>
      <path d={d} className="pointer-events-none fill-none stroke-threshold opacity-80" strokeDasharray="5 4" />
      {pendingY !== null && fromX < width && (
        <>
          <path d={`M${fromX.toFixed(1)},${pendingY}H${width}`} className="pointer-events-none fill-none stroke-selected" strokeDasharray="3 3" />
          <text x={width - 6} y={pendingY - 5 < scale.top + 12 ? pendingY + 16 : pendingY - 5} textAnchor="end" className="pointer-events-none fill-selected font-mono text-[13px] font-semibold">
            {pending} · not sent
          </text>
        </>
      )}
    </>
  );
}

// The timer slot the pilot was on at `atMs`, from a lane's `stints`: the first stint's before any.
const timerSlotAt = (stints, atMs) => stints.findLast((stint) => (stint.fromMs ?? -Infinity) <= atMs)?.timerSlot ?? stints[0].timerSlot;

// Each stretch of the lane on one timer slot (`stints`) with its own threshold, drawn only over
// that stretch: a nested svg clips it. A threshold not yet sent previews on the last, the timer
// slot the pilot is on now. `threshold` is the race's levels' (Threshold).
function StintThresholds({ stints, threshold, pending, x, width, height, view, fromX, scale }) {
  return stints.map((stint, idx) => {
    const left = clamp(stint.fromMs === null ? 0 : x(stint.fromMs), 0, width);
    const right = clamp(stint.untilMs === null ? width : x(stint.untilMs), 0, width);
    if (right <= left) return null;
    return (
      <svg key={stint.timerSlot} x={left} y={0} width={right - left} height={height} viewBox={`${left} 0 ${right - left} ${height}`} className="pointer-events-none overflow-hidden">
        <Threshold
          thresholds={stint.thresholds}
          background={stint.background}
          aboveBackground={threshold.aboveBackground}
          pending={idx === stints.length - 1 ? pending : null}
          x={x}
          width={width}
          view={view}
          fromX={fromX}
          scale={scale}
        />
      </svg>
    );
  });
}

// Where the pilot was moved to a spare timer slot mid-race: a dashed line down the lane, and the
// timer slot they moved to.
function SwapMarks({ stints, x, width, top, plot }) {
  return stints.slice(1).map((stint) => {
    const sx = x(stint.fromMs);
    if (sx < 0 || sx > width) return null;
    return (
      <g key={stint.fromMs} className="pointer-events-none" data-swap={stint.timerSlot}>
        <line x1={sx} x2={sx} y1={top} y2={top + plot} className="stroke-warn" strokeDasharray="2 3" strokeWidth={1.4} />
        <text x={sx + 4} y={top + 14} className="fill-warn font-cond text-[13px] font-semibold">
          Timer slot {stint.timerSlot}
        </text>
      </g>
    );
  });
}

// A lap's time coloured by the level of the check that flags it.
const FLAGGED = { warn: "fill-warn font-semibold", bad: "fill-destructive font-semibold" };

// The time of each lap between two flags, under the lane, where there's room to write it. A lap
// with a hand-timed end is purple and starred; one a check flags (`flagged`, by
// `${pilotId}:${lap}`) is coloured by the check's level.
function LapTimes({ bounds, x, width, y, flagged, pilotId }) {
  return bounds.slice(1).map((end, idx) => {
    const start = bounds[idx];
    const left = Math.max(x(start.atMs), 0);
    const right = Math.min(x(end.atMs), width);
    if (right - left < LAP_LABEL_PX) return null;
    const hand = start.hand || end.hand;
    const tone = FLAGGED[flagged.get(`${pilotId}:${end.number}`)] ?? (hand ? "fill-hand" : "fill-muted-foreground");
    return (
      <text key={end.key} x={((left + right) / 2).toFixed(1)} y={y} textAnchor="middle" className={cn("pointer-events-none font-mono text-[13px]", tone)}>
        {formatSpan(end.atMs - start.atMs)}
        {hand ? "*" : ""}
      </text>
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
function Flags({ bounds, x, width, plotBottom, toneAtMs, selectedKey, editable, onPick }) {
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
        selected={selected}
        room={roomAt(idx) || selected}
        plotBottom={plotBottom}
        movable={editable}
        onPointerDown={bound.start ? undefined : (event) => onPick(bound.key, event)}
        title={bound.start ? "The start tone" : `${bound.label} at ${formatRaceTime(bound.atMs - toneAtMs, bound.hand ? 2 : 3)}`}
      />
    );
  });
}

// The lane's flags as drawn: the start's at the tone, then each counted pass, with one being
// dragged or nudged at where it has got to (timed by hand unless it sits on a detection).
function boundsOf(lane, toneAtMs, moving) {
  const flags = lane.flags.map((flag) => {
    if (!moving || moving.key !== flag.key) return flag;
    return { ...flag, atMs: moving.atMs, hand: moving.crossingId === undefined, moving: true };
  });
  return [...(toneAtMs === null ? [] : [{ key: "start", atMs: toneAtMs, label: "Start", start: true }]), ...flags];
}

// One pilot's lane of the race timeline, `width` × `height` px across `view` (ms on the server's
// clock): the grid, the time before the tone shaded, the threshold, the timer slot's signal from
// `store` (each timer slot in turn after a swap, which is marked), each detection that doesn't
// count as a ring, each pass that does as a flag with the lap times between, and the moment now
// while the race runs, on the `levels` of the timer the race ran on (from the server). Clicking a
// flag or a ring selects it.
// While the race can be changed (`edits`, useRaceEdits) a flag drags, a double-click places a
// lap, and so does a click while adding one; `moving` is a flag being dragged or nudged in this lane ({ key, atMs, crossingId,
// readout }). `flagged` is the laps the race's checks flag (lib/raceChecks.js), with each check's
// level.
export default function LanePlot({ lane, levels, view, width, height, ticks, store, toneAtMs, nowMs, running, pending, selectedKey, onSelect, edits, moving, flagged }) {
  const svgRef = useRef(null);
  const [from, to] = view;
  const top = LANE_TABS;
  const plot = height - LANE_TABS - LANE_TIMES;
  const scale = { top, plot, signal: levels.signal };
  const msPerPx = (to - from) / width;
  const x = (atMs) => ((atMs - from) / (to - from)) * width;
  const pointerX = (event) => event.clientX - svgRef.current.getBoundingClientRect().left;
  const signal = signalPaths(store, (atMs) => timerSlotAt(lane.stints, atMs) - 1, view, width, scale);
  const bounds = boundsOf(lane, toneAtMs, moving);
  const toneX = toneAtMs === null ? null : clamp(x(toneAtMs), 0, width);
  const { editable } = edits;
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
      <StintThresholds
        stints={lane.stints}
        threshold={levels.threshold}
        pending={pending}
        x={x}
        width={width}
        height={height}
        view={view}
        fromX={toneAtMs === null ? 0 : clamp(x(nowMs), 0, width)}
        scale={scale}
      />
      <SwapMarks stints={lane.stints} x={x} width={width} top={top} plot={plot} />
      {signal && (
        <>
          <path d={signal.area} className="pointer-events-none fill-signal/10" />
          <path d={signal.line} className="pointer-events-none fill-none stroke-signal" strokeWidth={1.4} strokeLinejoin="round" />
        </>
      )}
      <Detections detections={lane.detections} x={x} width={width} scale={scale} toneAtMs={toneAtMs} selectedKey={selectedKey} onSelect={onSelect} />
      <LapTimes bounds={bounds} x={x} width={width} y={top + plot + 17} flagged={flagged} pilotId={lane.seat.pilotId} />
      <Flags
        bounds={bounds}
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
      {running && x(nowMs) >= 0 && x(nowMs) <= width && <line x1={x(nowMs)} x2={x(nowMs)} y1={LANE_TABS - 4} y2={top + plot} className="pointer-events-none stroke-live" strokeWidth={1.6} />}
    </svg>
  );
}

// What a lane draws of a flag being dragged or nudged in it, from useRaceEdits's `drag` and
// `nudge`, or null when none is.
export function movingIn(lane, edits, toneAtMs) {
  const { drag, nudge } = edits;
  if (drag?.timerSlot === lane.timerSlot && drag.target) return { key: drag.key, ...drag.target, readout: dragReadout(drag.target, toneAtMs) };
  if (drag?.timerSlot === lane.timerSlot) return { key: drag.key, atMs: lane.flags.find((flag) => flag.key === drag.key)?.atMs };
  if (nudge?.timerSlot === lane.timerSlot) return { key: nudge.key, atMs: nudge.atMs, readout: dragReadout({ atMs: nudge.atMs, how: "hand" }, toneAtMs) };
  return null;
}
