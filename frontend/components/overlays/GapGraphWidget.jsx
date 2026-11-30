import { useMemo } from "react";
import { trackLapCount, trackRoster } from "@/hooks/useTrackMotion";
import { heatLabel } from "@/lib/overlayUtils";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";

// The gap graph: each entrant's gap to the leader at every timing point, against lap, zero at the
// foot. Live, for heads-up races, relays included; a full-canvas board to cut to mid-race or
// hold at the flag.
//
// Nothing is calculated here. The gaps, and the gap past which a line is clipped, arrive on
// `derived.gapHistory`; names and colours come from the track graphics' roster, so a line
// matches its pilot's marker. This file places them in a box and keeps the names apart.

// The plot box in canvas pixels, pinned like the form chart's because the names are placed
// before the browser lays anything out. They must match gap-graph.css.
const PLOT_W = 1440;
const PLOT_H = 680;
// Room above the ceiling and below zero, so a line on either is not half outside the box.
const PLOT_PAD = 14;

// A name at its line's end: the air before it, the height it takes, and how far apart two
// must be across before they can share a height (the name column's width, gap-graph.css).
const LABEL_GAP = 12;
const LABEL_H = 28;
const LABEL_W = 280;

// Gap ticks in ms, whole seconds only, and how many the axis carries at most.
const GAP_STEPS = [1000, 2000, 5000, 10000, 15000, 20000, 30000, 60000, 120000];
const MAX_GAP_TICKS = 5;
// The shortest the gap axis runs, so a field inside half a second is not blown up to the
// full height.
const MIN_GAP_TOP_MS = 2000;

// Every lap is ticked up to this many; past it, the first step that fits.
const LAP_STEPS = [1, 2, 5, 10, 20];
const MAX_LAP_TICKS = 12;

// The gap axis: up to the largest gap, but no higher than the server's cap, so a pilot who
// crashed does not squash the fight at the front. Above the top a line runs along the ceiling.
function buildGapAxis(maxMs, capMs) {
  const reach = Math.max(Math.min(maxMs, capMs ?? maxMs), MIN_GAP_TOP_MS);
  const step = GAP_STEPS.find((s) => reach / s <= MAX_GAP_TICKS) || GAP_STEPS.at(-1);
  const top = Math.ceil(reach / step) * step;
  const ticks = [];
  for (let ms = 0; ms <= top; ms += step) ticks.push(ms);
  return { top, ticks };
}

// The laps to tick along the foot.
function lapTicks(laps) {
  const step = LAP_STEPS.find((s) => laps / s <= MAX_LAP_TICKS) || LAP_STEPS.at(-1);
  const ticks = [];
  for (let lap = step; lap <= laps; lap += step) ticks.push(lap);
  return ticks;
}

const xAt = (laps, total) => (laps / total) * PLOT_W;
const yAt = (ms, top) => PLOT_H - PLOT_PAD - (Math.min(ms, top) / top) * (PLOT_H - PLOT_PAD * 2);

// One entrant's line from the start, where everyone is level, as runs of box points: on the
// scale, or pinned to the ceiling past the axis top. A segment crossing the ceiling is split
// where it crosses, so the line leaves the scale at the right lap rather than the next point.
function traceLine(points, pointsPerLap, laps, top) {
  const marks = [{ x: 0, ms: 0 }].concat(
    points.map((p) => ({ x: xAt(p.lap - 1 + p.point / pointsPerLap, laps), ms: p.ms }))
  );
  const runs = [];
  let run = null;
  const add = (x, ms, pinned) => {
    if (!run || run.pinned !== pinned) {
      run = { pinned, points: run ? [run.points.at(-1)] : [] };
      runs.push(run);
    }
    run.points.push({ x, y: yAt(ms, top) });
  };
  marks.forEach((mark, i) => {
    const prev = marks[i - 1];
    if (prev && prev.ms > top !== mark.ms > top) {
      const crossX = prev.x + ((top - prev.ms) / (mark.ms - prev.ms)) * (mark.x - prev.x);
      add(crossX, top, prev.ms > top);
    }
    add(mark.x, mark.ms, mark.ms > top);
  });
  return runs;
}

// Push names apart where two would overlap, each staying as near its line's end as it can.
// Six at most, so a few passes over every pair settle it.
function spreadLabels(labels) {
  const placed = labels.map((label) => ({ ...label }));
  for (let pass = 0; pass < 40; pass += 1) {
    let moved = false;
    placed.forEach((a, i) =>
      placed.slice(i + 1).forEach((b) => {
        const overlap = LABEL_H - Math.abs(a.y - b.y);
        if (Math.abs(a.x - b.x) >= LABEL_W || overlap <= 0) return;
        const [upper, lower] = a.y <= b.y ? [a, b] : [b, a];
        upper.y -= overlap / 2;
        lower.y += overlap / 2;
        moved = true;
      })
    );
    placed.forEach((label) => {
      label.y = Math.min(PLOT_H - LABEL_H / 2, Math.max(LABEL_H / 2, label.y));
    });
    if (!moved) break;
  }
  return placed;
}

const seconds = (ms) => `${ms / 1000}s`;

// Everything the graph draws, in box pixels: the two axes, each entrant's line and the
// place for their name. Only entrants through a timing point have a line.
function buildGraph(normalized, history) {
  const byPilot = history?.byPilot || {};
  const pointsPerLap = history?.pointsPerLap || 1;
  const entrants = trackRoster(normalized).filter((pilot) => byPilot[pilot.id]?.length);
  const all = entrants.flatMap((pilot) => byPilot[pilot.id]);
  // The lap axis as the track graphics draw theirs, stretched only if a point lies past it.
  const furthest = Math.max(0, ...all.map((p) => p.lap - 1 + p.point / pointsPerLap));
  const laps = Math.max(trackLapCount(normalized), Math.ceil(furthest));
  const axis = buildGapAxis(Math.max(0, ...all.map((p) => p.ms)), history?.capMs ?? null);
  // A dot at each lap line while every lap is ticked; a relay's fifty would string each line
  // into beads.
  const dotted = laps <= MAX_LAP_TICKS;
  const lines = entrants.map((pilot) => {
    const points = byPilot[pilot.id];
    const last = points.at(-1);
    return {
      ...pilot,
      runs: traceLine(points, pointsPerLap, laps, axis.top),
      dots: points
        .filter((p) => dotted && p.point === pointsPerLap && p.ms <= axis.top)
        .map((p) => ({ x: xAt(p.lap, laps), y: yAt(p.ms, axis.top) })),
      offScaleMs: last.ms > axis.top ? last.ms : null,
      label: { x: xAt(last.lap - 1 + last.point / pointsPerLap, laps), y: yAt(last.ms, axis.top) },
    };
  });
  const labels = spreadLabels(lines.map((line) => line.label));
  lines.forEach((line, i) => {
    line.label = labels[i];
  });
  return { pointsPerLap, laps, axis, lines, pinned: lines.some((line) => line.runs.some((run) => run.pinned)) };
}

const toPoints = (points) => points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

// The plot: gridlines, the zero line, and every entrant's line with a dot at each lap line.
function GapPlot({ laps, axis, lines }) {
  return (
    <svg width={PLOT_W} height={PLOT_H} viewBox={`0 0 ${PLOT_W} ${PLOT_H}`} aria-hidden="true">
      {axis.ticks.slice(1).map((ms) => (
        <line key={`g${ms}`} className="gap-graph__gridline" x1={0} x2={PLOT_W} y1={yAt(ms, axis.top)} y2={yAt(ms, axis.top)} />
      ))}
      {lapTicks(laps).map((lap) => (
        <line key={`l${lap}`} className="gap-graph__gridline" x1={xAt(lap, laps)} x2={xAt(lap, laps)} y1={0} y2={PLOT_H} />
      ))}
      <line className="gap-graph__zero" x1={0} x2={PLOT_W} y1={yAt(0, axis.top)} y2={yAt(0, axis.top)} />

      {lines.map((line) => (
        <g key={line.id} style={{ "--line-color": line.color }}>
          {line.runs.map((run, i) => (
            <polyline
              key={i}
              className={`gap-graph__line${run.pinned ? " gap-graph__line--pinned" : ""}`}
              points={toPoints(run.points)}
            />
          ))}
          {line.dots.map((dot) => (
            <circle key={dot.x} className="gap-graph__dot" cx={dot.x} cy={dot.y} r={5} />
          ))}
        </g>
      ))}
    </svg>
  );
}

// Each entrant's name, as `pilotName` picks it, at their line's end, with how far behind they are
// when that is off the scale.
function GapNames({ lines, pilotName }) {
  return (
    <div className="gap-graph__labels">
      {lines.map((line) => (
        <span
          key={line.id}
          className="gap-graph__label"
          style={{
            left: `${line.label.x + LABEL_GAP}px`,
            top: `${line.label.y - LABEL_H / 2}px`,
            "--line-color": line.color,
          }}
        >
          {pilotDisplayName(line, pilotName)}
          {line.offScaleMs !== null && (
            <span className="gap-graph__label-gap">▲ +{(line.offScaleMs / 1000).toFixed(1)}</span>
          )}
        </span>
      ))}
    </div>
  );
}

// `pilotName` is "full" | "nickname" | "code": which name each line carries. See lib/pilotName.js.
export default function GapGraphWidget({ pilotName = DEFAULT_PILOT_NAME_MODE, className = "" }) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const history = normalized?.derived?.gapHistory || null;
  const session = normalized?.session || null;
  const { pointsPerLap, laps, axis, lines, pinned } = useMemo(() => buildGraph(normalized, history), [normalized, history]);

  let notice = null;
  if (normalized && !history) notice = "Heads-up races only";
  else if (history && !lines.length) notice = "Waiting for the first lap";

  const detail = [session?.programName, heatLabel(session)].filter(Boolean).join(" · ");
  const foot = [
    `Seconds behind whoever reached each ${pointsPerLap > 1 ? "timing point" : "lap line"} first`,
    pinned ? `▲ more than ${seconds(axis.top)} behind` : null,
  ].filter(Boolean);

  return (
    <div className={`overlay-widget overlay-widget--gap-graph ${className}`.trim()}>
      <div className="overlay-panel gap-graph">
        <div className="overlay-board-header">
          <div className="overlay-board-header__title">Gap to leader</div>
          {detail && <div className="overlay-board-header__detail">{detail}</div>}
        </div>

        <div className="gap-graph__body">
          <div className="gap-graph__y-title">Seconds behind</div>

          <div className="gap-graph__grid">
            <div className="gap-graph__y-axis" aria-hidden="true">
              {axis.ticks.map((ms) => (
                <span key={ms} className="gap-graph__y-tick" style={{ top: `${yAt(ms, axis.top)}px` }}>
                  {seconds(ms)}
                </span>
              ))}
            </div>

            <div className="gap-graph__plot">
              <GapPlot laps={laps} axis={axis} lines={lines} />
              {notice && <div className="gap-graph__notice">{notice}</div>}
            </div>

            <div className="gap-graph__name-column" />
            <GapNames lines={lines} pilotName={pilotName} />
          </div>

          <div className="gap-graph__x-axis" aria-hidden="true">
            {lapTicks(laps).map((lap) => (
              <span key={lap} className="gap-graph__x-tick" style={{ left: `${xAt(lap, laps)}px` }}>
                {lap}
              </span>
            ))}
            <span className="gap-graph__x-title">Lap</span>
          </div>
        </div>

        <div className="gap-graph__foot">
          {foot.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// No options: every entrant, named, on one axis. The export keeps the registry entry the
// same shape as every other.
export function paramsToProps(params) {
  return { pilotName: resolvePilotNameMode(params.get("pilotname")) };
}
