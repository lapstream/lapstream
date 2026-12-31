import { useMemo } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { shortCode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { boardLabel, boardTitle, buildDrivers, selectBoard } from "./eventBoardData";

// The form chart: every pilot placed by where they stand against how repeatable they are.
//
// The board answers a question no table on this package can. Finishing position is almost
// entirely pace -- measured across a full regional qualifier it tracks best lap at r =
// 0.93 and median lap at 0.96 -- so a leaderboard tells you who is quick and nothing about
// whether they can do it twice. Consistency tracks position at only -0.57: a real
// relationship with real scatter, and the scatter IS the graphic. A pilot sitting well
// above the trend is steady without the pace; one well below it is holding a place on
// a moment rather than a rhythm.
//
// It is a LONG-SLOT board: the end of qualifying before the bracket, a break, the screens
// around the site. It is not for the staging gap -- a turnaround can be forty seconds and
// the pace spread already owns that slot. Nothing here updates urgently, which is also why
// it reads the event-wide consistency figure rather than anything from the race on screen.
//
// Nothing is calculated here. Position, the consistency figure, whether that figure rests
// on enough laps, and the field's median all arrive decided on `derived` -- see AGENTS.md.
// What this file does is turn them into positions in a box, and decide where a label can
// sit without landing on its neighbour.

// The plot box in canvas pixels. Pinned rather than measured, like the pilot grid and the
// recap board: the label placement below has to know how big the box is BEFORE the browser
// lays it out, and these graphics only ever render at 1920x1080. They must match
// form-chart.css -- see the note there.
const PLOT_W = 1720;
const PLOT_H = 680;

// A three-letter code at 20px, and the air between it and the edge of its dot.
const LABEL_W = 46;
const LABEL_H = 22;
const LABEL_GAP = 7;

// Dot radius, smallest to largest, spread across the field's lap counts. Size is sample
// size: a pilot with a handful of laps is a small mark, which is the same thing the hollow
// ring says in a way that survives being seen from across a room.
const DOT_MIN = 7;
const DOT_MAX = 13;

// Front of the field green, back of it red, along the ten-step ramp in tokens.css. That
// ramp is the lineup board's lap-spread scale: a validated set on this surface that moves
// in lightness as well as hue, so it still reads as a direction under every deficiency.
// Ten steps for a field of any size -- the ramp's neighbours are meant to look alike, so
// two pilots sharing a step is the fade working rather than a collision.
//
// No key under the chart. One would only restate the x axis, which already has P1 at one
// end and the field's last place at the other with the fade running between them; the
// space it took is in the plot instead.
const RANK_BANDS = 10;

function rankColor(position, field) {
  const t = field > 1 ? (position - 1) / (field - 1) : 0;
  return `var(--overlay-consistency-band-${RANK_BANDS - Math.round(t * (RANK_BANDS - 1))})`;
}

// Where a label may sit relative to its dot, in the order they are tried. Right first
// because a left-to-right reader finds it there; the rest are what is left when a
// neighbour has already taken it.
//
// Offsets clear the DOT's own radius, which varies with how many laps the pilot has flown.
// A fixed gap measured from the centre put a code on top of the biggest marks, which are
// the pilots with the most laps behind their figure -- the ones worth reading.
function labelSlots(radius) {
  const gap = radius + LABEL_GAP;
  return [
    { dx: gap, dy: -LABEL_H / 2, align: "left" },
    { dx: -gap - LABEL_W, dy: -LABEL_H / 2, align: "right" },
    { dx: -LABEL_W / 2, dy: -gap - LABEL_H, align: "center" },
    { dx: -LABEL_W / 2, dy: gap, align: "center" },
  ];
}

const QUADRANTS = [
  { key: "top-left", label: "Fast and repeatable" },
  { key: "top-right", label: "Steady, down the order" },
  { key: "bottom-left", label: "Fast in bursts" },
  { key: "bottom-right", label: "Still finding it" },
];

// Air inside the plot box, so a dot at P1 or at the back of the field is not drawn half
// outside its own frame. Deeper top and bottom because the quadrant captions live in those
// corners: at an event of short samples half the field scores 100%, and that whole row of
// dots landed on the caption above it.
const PLOT_PAD_X = 34;
const PLOT_PAD_Y = 54;

// Where a percentage sits in the plot box, in pixels from its top. One function, used by
// the dots, the gridlines, the ticks and the median line, so none of them can disagree
// about where 30% is.
function yPx(pct, top) {
  const clamped = Math.max(0, Math.min(top, pct));
  return PLOT_H - PLOT_PAD_Y - (clamped / top) * (PLOT_H - PLOT_PAD_Y * 2);
}

// Build the consistency axis: always from zero, topped just above the steadiest pilot.
//
// This is layout, not calculation, for the same reason the pace spread builds its time
// axis in the widget: the extent of a drawing is not a race statistic. Nothing about a
// pilot changes with it.
//
// ZERO stays on the axis because zero means something here -- not one lap on the pilot's
// own pace -- and a chart that cropped it would put a pilot who had a shocker level with
// one who nearly held a rhythm. The TOP moves because the figure does not use its range:
// across a full regional qualifier the steadiest pilot in the field scored 51%, so a fixed
// 0-100 axis spends half the canvas on territory nobody reaches. Floor of 50 so a field
// that is all over the place still gets a sensible ladder rather than one tick.
function buildAxis(maxPct) {
  const top = Math.min(100, Math.max(50, Math.ceil((maxPct || 0) / 10) * 10));
  const step = top <= 60 ? 10 : 25;
  const ticks = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  if (ticks[ticks.length - 1] !== top) ticks.push(top);
  return { top, ticks };
}

// Place every label, taking the first free slot beside each dot.
//
// Greedy and in board order, so the pilot highest up the event takes the natural slot when
// two of them want it -- which is the right pilot to favour on a board people read from
// the front. A label that fits nowhere is still drawn in its first slot: dropping it would
// leave an anonymous dot, and two codes overlapping is a smaller failure than a pilot who
// is on the chart but cannot be named.
function placeLabels(points) {
  const overlaps = (a, b) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

  // Every DOT is an obstacle, not just every label. A code that lands on a neighbour's
  // mark hides the one thing on this chart that cannot be moved -- and it reads as that
  // pilot's code, which is worse than no code at all.
  const taken = points.map((point) => ({
    x: point.x - point.r,
    y: point.y - point.r,
    w: point.r * 2,
    h: point.r * 2,
  }));

  return points.map((point) => {
    const boxes = labelSlots(point.r).map((slot) => ({
      slot,
      box: { x: point.x + slot.dx, y: point.y + slot.dy, w: LABEL_W, h: LABEL_H },
    }));
    const free = boxes.find(
      ({ box }) =>
        box.x >= 0 &&
        box.x + box.w <= PLOT_W &&
        box.y >= 0 &&
        box.y + box.h <= PLOT_H &&
        !taken.some((other) => overlaps(box, other))
    );
    const chosen = free || boxes[0];
    taken.push(chosen.box);
    return { ...point, label: { ...chosen.box, align: chosen.slot.align } };
  });
}

export default function FormChartWidget({
  showQuadrants = true,
  showProvisional = true,
  // A board the event's format names, to chart instead of the live board. See selectBoard.
  boardName = null,
  className = "",
}) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const board = selectBoard(normalized, boardName);
  const spread = board?.consistencySpread || null;

  const rows = useMemo(() => buildDrivers(board, normalized), [board, normalized]);

  // The axis has to cover the median line as well as the dots: a field whose steadiest
  // pilots are all provisional could otherwise put the line above the top of the chart.
  const axis = useMemo(() => {
    const values = rows
      .filter((row) => Number.isFinite(row.lapConsistencyPct))
      .map((row) => row.lapConsistencyPct);
    if (Number.isFinite(spread?.medianPct)) values.push(spread.medianPct);
    return buildAxis(values.length ? Math.max(...values) : 0);
  }, [rows, spread]);

  const points = useMemo(() => {
    // The x axis is the WHOLE board, including pilots who cannot be plotted: P20 of 30
    // belongs four fifths of the way across whether or not the pilots around them have a
    // consistency figure yet. Scaling to the plotted pilots alone would move everybody
    // every time a newcomer set a first lap.
    const field = rows.length;
    if (!field) return [];
    const plottable = rows.filter(
      (row) =>
        Number.isFinite(row.lapConsistencyPct) &&
        Number.isFinite(row.position) &&
        (showProvisional || !row.lapConsistencyProvisional)
    );
    const mostLaps = Math.max(...plottable.map((row) => row.laps || 0), 1);
    return placeLabels(
      plottable.map((row) => ({
        id: row.id,
        code: shortCode(row),
        provisional: Boolean(row.lapConsistencyProvisional),
        // Colour restates the x axis rather than adding to it: the field fades green at
        // the front to red at the back. It buys reading SPEED, not information -- across
        // thirty near-identical marks the eye finds "who is that green dot up in the
        // corner" long before it has read a code, and a dot's rank no longer depends on
        // measuring it against the axis.
        color: rankColor(row.position, field),
        x:
          field > 1
            ? PLOT_PAD_X + ((row.position - 1) / (field - 1)) * (PLOT_W - PLOT_PAD_X * 2)
            : PLOT_W / 2,
        y: yPx(row.lapConsistencyPct, axis.top),
        r: DOT_MIN + ((row.laps || 0) / mostLaps) * (DOT_MAX - DOT_MIN),
      }))
    );
  }, [rows, showProvisional, axis]);

  // One mapping from a percentage to a height in the box, as a percentage of the box, so
  // the dots, the gridlines, the ticks and the median line cannot disagree about where 30%
  // is. Every one of them goes through this.
  const yAt = (pct) => (yPx(pct, axis.top) / PLOT_H) * 100;

  // The median line. Null leaves the chart without a horizontal divider rather than
  // defaulting it to the middle -- an invented line is worse than none, because a viewer
  // cannot tell the difference.
  const medianPct = Number.isFinite(spread?.medianPct) ? yAt(spread.medianPct) : null;

  const detail = [
    normalized?.session?.sessionName,
    boardLabel(board),
  ]
    .filter(Boolean)
    .join(" · ");

  // What the chart is built on, said out loud. The figure it plots used to be drawn with
  // nothing on screen naming the 10% band it counts, and a viewer cannot reason about a
  // percentage whose question they have not been told.
  const foot = [
    "Consistency: share of a pilot's laps within 10% of their own best",
    points.length ? `${points.length} of ${rows.length} pilots plotted` : null,
    spread?.sampleLaps && points.some((point) => point.provisional)
      ? `hollow: fewer than ${spread.sampleLaps} laps flown`
      : null,
  ].filter(Boolean);

  return (
    <div className={`overlay-widget overlay-widget--form-chart ${className}`.trim()}>
      <div className="form-chart">
        <div className="overlay-board-header">
          <div className="overlay-board-header__title">{boardTitle("Form chart", normalized)}</div>
          {detail && <div className="overlay-board-header__detail">{detail}</div>}
        </div>

        <div className="form-chart__body">
          <div className="form-chart__y-title">Consistency</div>

          <div className="form-chart__grid">
            <div className="form-chart__y-axis" aria-hidden="true">
              {axis.ticks.map((tick) => (
                <span key={tick} className="form-chart__y-tick" style={{ top: `${yAt(tick)}%` }}>
                  {tick}%
                </span>
              ))}
            </div>

            <div className="form-chart__plot">
              {axis.ticks.map((tick) => (
                <span
                  key={tick}
                  className="form-chart__gridline"
                  style={{ top: `${yAt(tick)}%` }}
                  aria-hidden="true"
                />
              ))}

              {/* The two dividers: the middle of the field across, the field's own median
                  consistency up. Both come from the board, so the quadrants describe THIS
                  event rather than a line picked in advance -- the same figure spans 3-51%
                  at one event and 25-100% at another. */}
              <span className="form-chart__split form-chart__split--vertical" aria-hidden="true" />
              {medianPct !== null && (
                <span
                  className="form-chart__split form-chart__split--horizontal"
                  style={{ top: `${medianPct}%` }}
                  aria-hidden="true"
                />
              )}

              {showQuadrants &&
                medianPct !== null &&
                QUADRANTS.map((quadrant) => (
                  <span
                    key={quadrant.key}
                    className={`form-chart__quadrant form-chart__quadrant--${quadrant.key}`}
                  >
                    {quadrant.label}
                  </span>
                ))}

              {points.map((point) => (
                <span key={point.id}>
                  <span
                    className={
                      "form-chart__dot" + (point.provisional ? " form-chart__dot--thin" : "")
                    }
                    style={{
                      left: `${(point.x / PLOT_W) * 100}%`,
                      top: `${(point.y / PLOT_H) * 100}%`,
                      "--dot-radius": `${point.r}px`,
                      "--dot-color": point.color,
                    }}
                  />
                  <span
                    className="form-chart__code"
                    style={{
                      left: `${(point.label.x / PLOT_W) * 100}%`,
                      top: `${(point.label.y / PLOT_H) * 100}%`,
                      textAlign: point.label.align,
                    }}
                  >
                    {point.code}
                  </span>
                </span>
              ))}
            </div>
          </div>

          <div className="form-chart__x-axis">
            <span>P1</span>
            <span className="form-chart__x-title">Event position</span>
            <span>{rows.length ? `P${rows.length}` : ""}</span>
          </div>
        </div>

        <div className="form-chart__foot">
          {foot.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
//
// Kept beside the widget because these keys ARE its public URL surface: once a URL is
// pasted into an OBS scene, that scene owns them.
export function paramsToProps(params) {
  return {
    showQuadrants: getBoolParam(params, "quadrants", true),
    showProvisional: getBoolParam(params, "thin", true),
    boardName: params.get("board") || null,
  };
}
