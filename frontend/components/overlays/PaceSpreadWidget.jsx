import { useMemo } from "react";
import { getBoolParam } from "@/lib/overlayParams";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import {
  boardLabel,
  boardTitle,
  buildDrivers,
  buildPaceGroups,
  placeholderPaceGroups,
  selectBoard,
} from "./eventBoardData";

// How many gridlines/ticks the axis may carry before the next coarser step is used.
const MAX_AXIS_TICKS = 8;

// Tick steps in ms, coarsest last. Whole seconds and familiar multiples only -- an axis
// labelled every 7s is arithmetic the viewer has to do rather than read.
const AXIS_STEPS = [500, 1000, 2000, 5000, 10000, 15000, 20000, 30000, 60000, 120000];

// Air either side of the field, as a share of its spread. Keeps the leader's dot off the
// left edge and gives the slowest pilot's time label somewhere to sit.
const AXIS_PAD_SHARE = 0.06;
const AXIS_PAD_MIN_MS = 500;

// Past this point across the plot a time label is printed to the LEFT of its dot, or it
// would run under the group labels and off the graphic.
const LABEL_FLIP_PCT = 74;

// Name column width per mode, so a board of three-letter codes does not sit behind nine
// rems of empty column. Fixed per mode rather than sized to content: every dot's position
// is read against the same axis, and a column that grew for one long callsign would move
// the whole plot for every other row.
const NAME_WIDTHS = { full: "9rem", nickname: "7.5rem", code: "3.5rem" };

// The same columns on the full-canvas board, where the graph's text is 18px rather than
// 11px. Scaled up with it, or every callsign ellipsises and the times crowd the labels.
const BOARD_NAME_WIDTHS = { full: "15rem", nickname: "12rem", code: "5.5rem" };

// Build the shared time axis: its range, and the ticks to draw on it.
//
// This is layout, not calculation -- it turns times the server published into positions
// in a box, the same way the tower turns them into table cells. Nothing about the race is
// decided here; the extent of a drawing is not a race statistic.
function buildAxis(minMs, maxMs) {
  const pad = Math.max((maxMs - minMs) * AXIS_PAD_SHARE, AXIS_PAD_MIN_MS);
  const lo = minMs - pad;
  const hi = maxMs + pad;
  const span = hi - lo;
  const step =
    AXIS_STEPS.find((candidate) => span / candidate <= MAX_AXIS_TICKS) ||
    AXIS_STEPS[AXIS_STEPS.length - 1];

  const ticks = [];
  for (let ms = Math.ceil(lo / step) * step; ms <= hi; ms += step) {
    ticks.push({ ms, pct: ((ms - lo) / span) * 100, label: `${Math.round(ms / 1000)}s` });
  }
  return { lo, span, ticks };
}

// Pace spread: one row per pilot on a shared time axis, grouped by pace.
//
// The timing tower answers "who is where"; this answers "how is the field spread out",
// which a table of times cannot show. Every dot sits at the pilot's own scoring time on
// one axis, so the clumps and the empty stretches between them are the graphic -- a
// runaway leader, a pack flying within a second of each other, a tail that has lost two
// laps. It reads at a glance in a way twenty rows of numbers never do.
//
// The grouping is emphatically NOT decided here. A board's `paceClusters` are computed
// server-side (see computePaceClusters in services/raceDeltas.js) so the tower, this and
// anything added later agree about who is in the main pack. This widget picks the colours
// and works out where a dot lands in its own box.
export default function PaceSpreadWidget({
  showRank = true,
  showName = true,
  // Which of the pilot's names to show. Hiding is `showName`, not a mode here -- see
  // lib/pilotName.js.
  pilotName = DEFAULT_PILOT_NAME_MODE,
  showValue = true,
  showAxis = true,
  showGroupLabels = true,
  showLegend = true,
  // The full-canvas presentation: a title band like the other boards', the graph kept
  // clear of the show's title block, and room left for the sponsor row. Off when the
  // widget is mounted into a scene slot, where the slot is the frame; the standalone
  // route turns it on -- see paramsToProps.
  board = false,
  // A board the event's format names, to plot instead of the live board. See selectBoard.
  boardName = null,
  className = "",
}) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const shown = selectBoard(normalized, boardName);

  const rows = useMemo(() => buildDrivers(shown, normalized), [shown, normalized]);
  const liveGroups = useMemo(() => buildPaceGroups(shown, rows), [shown, rows]);
  const groups = liveGroups.length ? liveGroups : placeholderPaceGroups();

  // Only pilots with a time can be placed. The "no time" block still gets its rows -- a
  // pilot who has not set a window is part of the story -- but it contributes no dots and
  // must not stretch the axis.
  const plotted = groups.flatMap((group) => group.rows).filter((row) => row.scoreTimeMs != null);
  const axis = plotted.length
    ? buildAxis(
        Math.min(...plotted.map((row) => row.scoreTimeMs)),
        Math.max(...plotted.map((row) => row.scoreTimeMs))
      )
    : null;

  // Column widths live on the root so the axis, the gridlines and every row share one
  // idea of where the plot starts and ends. A row sizing its own columns would let a long
  // callsign push its dot out of line with the tick above it, which is the whole graphic.
  const nameWidths = board ? BOARD_NAME_WIDTHS : NAME_WIDTHS;
  const style = {
    "--pace-rank-width": showRank ? (board ? "3.25rem" : "1.75rem") : "0rem",
    "--pace-name-width": showName ? nameWidths[pilotName] || nameWidths.full : "0rem",
    // The board keeps a group's name and range on ONE line (pace-spread.css), because two
    // stacked lines outgrow a one-pilot row and collide with the next group's label. So the
    // column must hold the longest name plus a three-digit range at 18px: "Front runners
    // ~100s" measures ~184px with its padding and gap. 14rem (196px) clears it; 11rem
    // (154px) wrapped "Front runners ~49s" and "Contenders ~51s" into their neighbours.
    "--pace-group-width": showGroupLabels ? (board ? "14rem" : "7.5rem") : "0rem",
  };

  // What the board's axis measures, under its title: the session and the scoring figure,
  // worded as the tower and leaderboard head their metric columns. Deliberately not "at the
  // end of" a heat, as the leaderboard says -- this graph merges the race in progress.
  const boardDetail = [
    normalized?.session?.sessionName,
    boardLabel(shown),
  ]
    .filter(Boolean)
    .join(" · ");

  const axisRow = (position) => (
    <div className={`pace-spread__axis pace-spread__axis--${position}`}>
      {axis?.ticks.map((tick) => (
        <span key={tick.ms} className="pace-spread__tick" style={{ left: `${tick.pct}%` }}>
          {tick.label}
        </span>
      ))}
    </div>
  );

  const graphic = (
    <div className={board ? "pace-spread" : "overlay-panel pace-spread"} style={style}>
      {showAxis && axisRow("top")}

      <div className="pace-spread__plot">
        {showAxis && (
          <div className="pace-spread__gridlines" aria-hidden="true">
            {axis?.ticks.map((tick) => (
              <span
                key={tick.ms}
                className="pace-spread__gridline"
                style={{ left: `${tick.pct}%` }}
              />
            ))}
          </div>
        )}

        {groups.map((group, groupIdx) => (
          <div
            key={group.id}
            className="pace-spread__group"
            // Banding alternates so neighbouring groups stay apart even where the gap
            // between them is small; the colour identifies the group, the band bounds it.
            data-band={groupIdx % 2 === 1 ? "on" : "off"}
            style={{
              "--pace-group-color": `var(--overlay-pace-group-${group.id}, var(--overlay-pace-group-none))`,
              // A CONSTANT, so a slot too short for the field takes the same slice out
              // of every row whichever group it is in.
              //
              // Flexbox distributes shrinkage in proportion to `flex-shrink x
              // flex-basis`, and the basis here is `auto` -- the rows' own height, which
              // is already proportional to how many pilots the group holds. Setting the
              // shrink factor to that count as well made the shrinkage proportional to
              // the count SQUARED, so the big group absorbed nearly all of it: a
              // nineteen-pilot pack compressed to 12px a row while a two-pilot group
              // kept its full 21px. The intent was right and the arithmetic was double
              // counting. Because the basis already carries the row count, an equal
              // slice per row is what a constant gives.
              flexShrink: 1,
            }}
          >
            <div className="pace-spread__rows">
              {group.rows.map((row) => {
                const pct =
                  axis && row.scoreTimeMs != null
                    ? ((row.scoreTimeMs - axis.lo) / axis.span) * 100
                    : null;
                const flip = pct != null && pct > LABEL_FLIP_PCT;
                return (
                  <div key={row.id} className="pace-spread__row">
                    {showRank && <div className="pace-spread__rank">{row.position}</div>}
                    {showName && (
                      <div className="pace-spread__name">{pilotDisplayName(row, pilotName)}</div>
                    )}
                    <div className="pace-spread__track">
                      {pct == null ? (
                        <span className="overlay-eyebrow pace-spread__no-time">no time</span>
                      ) : (
                        <>
                          {/* Runs from the axis origin to the dot: it ties the row's
                              name to its mark across a wide plot without drawing a
                              second bar that competes with the dot for attention. */}
                          <span
                            className="pace-spread__connector"
                            style={{ width: `${pct}%` }}
                          />
                          <span className="pace-spread__dot" style={{ left: `${pct}%` }} />
                          {showValue && (
                            <span
                              className={`pace-spread__value${flip ? " pace-spread__value--flip" : ""}`}
                              style={{ left: `${pct}%` }}
                            >
                              {row.scoreTimeDisplay}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {showGroupLabels && (
              <div className="pace-spread__group-label">
                <span className="pace-spread__group-name">{group.label}</span>
                {group.rangeDisplay && (
                  <span className="pace-spread__group-range">{group.rangeDisplay}</span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {showAxis && axisRow("bottom")}

      {showLegend && (
        <div className="pace-spread__legend">
          {groups.map((group) => (
            <span key={group.id} className="pace-spread__legend-item">
              <span
                className="pace-spread__legend-dot"
                style={{ "--pace-group-color": `var(--overlay-pace-group-${group.id}, var(--overlay-pace-group-none))` }}
              />
              <span className="pace-spread__legend-name">{group.label}</span>
              {group.rangeDisplay && (
                <span className="pace-spread__legend-range">{group.rangeDisplay}</span>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );

  const rootClass = `overlay-widget overlay-widget--pace-spread${board ? " overlay-widget--pace-board" : ""}`;
  return (
    <div className={`${rootClass} ${className}`.trim()}>
      {board ? (
        <div className="pace-board">
          {/* Right-aligned, as on the other boards: the show's title block holds the left
              of this band on every scene. */}
          <div className="overlay-board-header">
            <div className="overlay-board-header__title">{boardTitle("Pace spread", normalized)}</div>
            {boardDetail && <div className="overlay-board-header__detail">{boardDetail}</div>}
          </div>
          <div className="pace-board__body">{graphic}</div>
        </div>
      ) : (
        graphic
      )}
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
//
// Kept beside the widget because these keys ARE its public URL surface: once a URL is
// pasted into an OBS scene, that scene owns them.
export function paramsToProps(params) {
  return {
    showRank: getBoolParam(params, "rank", true),
    showName: getBoolParam(params, "name", true),
    pilotName: resolvePilotNameMode(params.get("pilotname")),
    showValue: getBoolParam(params, "value", true),
    showAxis: getBoolParam(params, "axis", true),
    showGroupLabels: getBoolParam(params, "groups", true),
    showLegend: getBoolParam(params, "legend", true),
    // Not a URL key: the standalone route IS the full canvas, so it always gets the board.
    // A scene slot mounts the widget directly and gets the plain graphic.
    board: true,
    boardName: params.get("board") || null,
  };
}
