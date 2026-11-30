import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { HeadshotAvatar, TeamLogoAvatar } from "@/components/OverlayMedia";
import { formatPitStops, formatTopSpeed, parseColumns, pickFigures } from "@/lib/figureColumns";
import { displayPosition } from "@/lib/raceUtils";
import { orderEntriesByFrequencyOrder } from "@/lib/overlayUtils";
import { DEFAULT_PILOT_NAME_MODE, PILOT_NAME_MODES, pilotDisplayName, PLACEHOLDER_NAME, resolvePilotNameMode } from "@/lib/pilotName";
import { useRace } from "./RaceDataProvider";
import { boardLabel, boardParamsToProps, buildDrivers, buildPilotIndex, placesChip, selectBoard } from "./eventBoardData";

// Leaderboard rows from a board: the tower's rows (see buildDrivers), with the team and the
// video channel the table also shows. Already in board order.
function buildLeaderboard(board, normalized) {
  const pilotMap = buildPilotIndex(normalized);
  return buildDrivers(board, normalized, null).map((driver) => {
    const pilot = pilotMap.get(driver.pilotId) || {};
    const videoFrequency = Number(pilot.videoFrequency ?? pilot.VideoFrequency);
    return {
      ...driver,
      teamName: pilot.team || null,
      logoExt: pilot.logoExt || null,
      videoFrequency: Number.isFinite(videoFrequency) ? videoFrequency : null,
    };
  });
}

// The figures the table can carry after the callsign, keyed as `cols` names them. A speed or
// pit column is drawn only once someone on the board has a reading (`shownOn`): the feed can't
// say an event has them before the first one.
export const LEADERBOARD_FIGURES = [
  { key: "score", label: "Scoring", heading: boardLabel, value: (row) => row.scoreTimeDisplay || "-" },
  { key: "behind", label: "Behind", heading: () => "Behind", value: (row) => row.leaderGapDisplay },
  {
    key: "speed",
    label: "Top speed",
    heading: () => "Top speed",
    value: (row) => formatTopSpeed(row.topSpeedKph) ?? "-",
    shownOn: (board) => board?.hasTopSpeed,
  },
  {
    key: "pits",
    label: "Pit stops",
    heading: () => "Pits",
    value: (row) => formatPitStops(row.pitStopCount, row.pitStopMs) ?? "-",
    shownOn: (board) => board?.hasPitStops,
  },
];
export const LEADERBOARD_DEFAULT_COLUMNS = ["score", "behind"];
// The most figures the table carries in each FIT_STEPS layout, measured with every pick in
// e2e/leaderboard.spec.js: with two groups across a fourth figure takes the callsigns' room,
// and with three across a third does, so there the last one picked is dropped.
const MAX_FIGURES_AT = { full: 3, compact: 3, wide: 2 };
export const LEADERBOARD_MAX_COLUMNS = Math.max(...Object.values(MAX_FIGURES_AT));

// The avatars, smaller than the 42px this board used as one long table.
//
// The grouped layout has a fixed height budget the flat list did not, and a 42px avatar
// would make it the tallest thing in every row. At 26px it stays below the 18px data's own
// line, so the text sets the row height and the avatar costs nothing -- see the grouped
// scale in leaderboard.css for what fits. It is a thumbnail beside a callsign, not a
// portrait.
const GROUP_HEADSHOT_SIZE = 26;
const GROUP_LOGO_SIZE = 24;

// Split the field into the groups it is racing toward.
//
// A qualifying board is read for one thing above all: which final a pilot is currently in.
// A flat list of 24 makes a viewer count rows to work that out; cut into sixes and labelled
// A, B, C, D it is the first thing they see. The letters are positional -- the top group is
// the A final, the next the B, and so on -- so they follow the order, not any stored name.
//
// The last group takes whatever is left, which is usually fewer than `size`. That is the
// truth of the situation rather than a ragged edge to hide: the D final really does have
// three pilots in it when 21 turn up.
function groupRows(rows, size) {
  const step = Math.max(1, Math.floor(size) || 1);
  const out = [];
  for (let i = 0; i < rows.length; i += step) {
    out.push({ letter: String.fromCharCode(65 + out.length), rows: rows.slice(i, i + step) });
  }
  return out;
}

// The layouts the groups can take, roomiest first; leaderboard.css sizes each one.
const FIT_STEPS = ["full", "compact", "wide"];

// Whether the groups are taller than the space the board leaves them. Measured on the
// groups, not scrollHeight, which counts the letters overhanging their panels.
function groupsTooTall(container) {
  const groups = [...container.children];
  if (!groups.length) return false;
  const top = Math.min(...groups.map((g) => g.offsetTop));
  const bottom = Math.max(...groups.map((g) => g.offsetTop + g.offsetHeight));
  return bottom - top > container.clientHeight;
}

// Whether any table is wider than its panel, which cuts its right-hand columns off.
function tablesTooWide(container) {
  return [...container.querySelectorAll(".leaderboard-group__panel")].some((p) => p.scrollWidth > p.clientWidth);
}

// The roomiest FIT_STEPS layout the groups fit at. A render that is too tall moves one
// step tighter; one that is too wide goes back a step and stays, since a clipped bottom
// row beats clipped columns (a big field in a quarter-canvas slot). A field of a new
// shape starts again from the roomiest. Never loosens within a shape otherwise, so times
// updating cannot flip the board between two steps.
function useFitStep(ref, shape) {
  const fresh = { shape, step: 0, limit: FIT_STEPS.length - 1 };
  const [state, setState] = useState(fresh);
  const fit = state.shape === shape ? state : fresh;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (fit.step > 0 && tablesTooWide(el)) {
      setState({ shape, step: fit.step - 1, limit: fit.step - 1 });
    } else if (fit.step < fit.limit && groupsTooTall(el)) {
      setState({ shape, step: fit.step + 1, limit: fit.limit });
    }
  });
  return FIT_STEPS[fit.step];
}

// Rows to hold the layout before the first message arrives, for the same reason as
// placeholderDrivers in eventBoardData.js: a table that renders at its true height while
// waiting cannot jump the scene when data starts.
function placeholderRows() {
  return Array.from({ length: 6 }).map((_, idx) => ({
    pilotId: `placeholder-${idx}`,
    position: null,
    hasProgress: false,
    name: PLACEHOLDER_NAME,
    nickname: "",
    code: "",
    leaderGapDisplay: "-",
    scoreTimeDisplay: "-",
    teamColor: "#475569",
    teamId: null,
    teamName: null,
    logoExt: null,
    videoFrequency: null,
    isPlaceholder: true,
  }));
}

// A board as a table, cut into groups a final's size, mountable on its own or in a scene
// slot. The board its URL names, else the live board: the ranking the race in progress
// counts towards, which between heats is the standings as the races left them.
export default function LeaderboardWidget({
  ordering = "position",
  showColor = true,
  showTeamLogo = true,
  showHeadshot = true,
  // LEADERBOARD_FIGURES keys, in order; MAX_FIGURES_AT says how many are drawn.
  columns = LEADERBOARD_DEFAULT_COLUMNS,
  // Movement on the board from the last heat, after each callsign. See placesChip.
  showPlaces = true,
  // "full" | "nickname" | "code" -- which name the callsign column carries.
  pilotNameMode = DEFAULT_PILOT_NAME_MODE,
  // How many pilots make up one final. Six by default because that is a full gate.
  groupSize = 6,
  // A board the event's format names; the live board when unset. See selectBoard.
  boardName = null,
  className = "",
}) {
  const { data, frequencyOrder, mediaBase, teamColors } = useRace();
  const normalized = data?.normalized || null;
  const board = selectBoard(normalized, boardName);
  // The heat this board is "as at". Same source the recap board names itself from, so the
  // two agree about which race just finished. Absent before anything has run, and the line
  // drops out rather than saying so.
  const lastRace = data?.normalized?.derived?.lastRace || null;

  const leaderboard = useMemo(() => buildLeaderboard(board, normalized), [board, normalized]);

  const baseRows = leaderboard.length ? leaderboard : placeholderRows();
  const displayRows =
    ordering === "manual"
      ? orderEntriesByFrequencyOrder(
          frequencyOrder,
          baseRows,
          (row) => row.videoFrequency,
          (row) => row.pilotId
        )
      : baseRows;

  const picked = pickFigures(LEADERBOARD_FIGURES, columns, LEADERBOARD_MAX_COLUMNS);
  const hasReadings = (figure) => !figure.shownOn || figure.shownOn(board);
  const groups = useMemo(() => groupRows(displayRows, groupSize), [displayRows, groupSize]);
  const asAt = [lastRace?.label, lastRace?.roundName].filter(Boolean).join(", ");
  const groupsRef = useRef(null);
  const fit = useFitStep(
    groupsRef,
    [
      groups.map((g) => g.rows.length),
      showColor,
      showTeamLogo,
      showHeadshot,
      picked.filter(hasReadings).map((figure) => figure.key),
      showPlaces,
      pilotNameMode,
    ].join("|")
  );
  // Cut to the layout before the empty ones are hidden, so a pick waiting for its first
  // reading doesn't let a figure past the cap in.
  const figures = picked.slice(0, MAX_FIGURES_AT[fit]).filter(hasReadings);

  return (
    <div className={`overlay-widget overlay-widget--leaderboard ${className}`.trim()}>
      <div className="leaderboard-board">
        {/* Right-aligned, and the band above it left clear, because the show's title block
            holds the top-left of every scene. Two blocks at opposite ends read as one
            header; a title under the logo reads as a collision. */}
        <div className="overlay-board-header">
          <div className="overlay-board-header__title">Leaderboard</div>
          {asAt ? (
            <div className="overlay-board-header__detail">At the end of {asAt}</div>
          ) : (
            !leaderboard.length && <div className="overlay-board-header__detail">Awaiting data</div>
          )}
        </div>

        {/* Filled in reading order: A and B across the top, C and D beneath them. That
            falls out of the grid's normal flow rather than needing per-group placement, so
            a field that grows to an E final simply starts a third row. */}
        <div className="leaderboard-groups" ref={groupsRef} data-fit={fit}>
          {groups.map((group) => (
            <section className="leaderboard-group" key={group.letter}>
              {/* Which final this group is racing for. Set huge and faint behind the rows
                  rather than as a caption above them: it is a label for the block, and at
                  this size it is legible from across a room without taking a line of the
                  board for itself. `aria-hidden` because the letter is decoration of the
                  order, not a name anything can act on. */}
              <span className="leaderboard-group__letter" aria-hidden="true">
                {group.letter}
              </span>
              <div className="leaderboard-group__panel">
              <table className="leaderboard-table">
                <thead className="overlay-eyebrow">
                  <tr>
                    <th>Pos</th>
                    {showColor && <th> </th>}
                    {showTeamLogo && <th className="leaderboard-column-logo"> </th>}
                    {showHeadshot && <th className="leaderboard-column-headshot"> </th>}
                    <th>Callsign</th>
                    {figures.map((figure) => (
                      <th key={figure.key}>{figure.heading(board)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((p) => {
                    const places = showPlaces && !p.isPlaceholder ? placesChip(p) : null;
                    return (
                      <tr key={p.pilotId} className="leaderboard-row">
                        <td className="leaderboard-position">
                          {displayPosition(p.position, p.hasProgress)}
                        </td>
                        {showColor && (
                          <td>
                            <div
                              className="leaderboard-color-dot"
                              style={{
                                backgroundColor: teamColors[p.teamId] || p.teamColor || "#777",
                              }}
                            />
                          </td>
                        )}
                        {showTeamLogo && (
                          <td className="leaderboard-column-logo">
                            <TeamLogoAvatar
                              mediaBase={mediaBase || ""}
                              teamId={p.teamId}
                              teamName={p.teamName}
                              size={GROUP_LOGO_SIZE}
                            />
                          </td>
                        )}
                        {showHeadshot && (
                          <td className="leaderboard-column-headshot">
                            <HeadshotAvatar
                              mediaBase={mediaBase || ""}
                              pilotId={p.pilotId}
                              headshotId={p.headshotId}
                              name={p.name}
                              teamColor={teamColors[p.teamId] || p.teamColor}
                              size={GROUP_HEADSHOT_SIZE}
                            />
                          </td>
                        )}
                        <td className="leaderboard-callsign">
                          {pilotDisplayName(p, pilotNameMode)}
                          {places && (
                            <span className={`overlay-places overlay-places--${places.direction} leaderboard-places`}>
                              {places.display}
                            </span>
                          )}
                        </td>
                        {figures.map((figure) => (
                          <td key={figure.key} className="leaderboard-metric">
                            {figure.value(p)}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for /overlay/solo.
export function paramsToProps(params) {
  return {
    ...boardParamsToProps(params),
    columns: parseColumns(params.get("cols"), LEADERBOARD_DEFAULT_COLUMNS),
    // `?name=`, the same key the recap and lineup boards take for the same choice.
    pilotNameMode: resolvePilotNameMode(params.get("name"), PILOT_NAME_MODES[0]),
    // `?group=` is how the Overlays screen passes the operator's choice through.
    groupSize: groupSizeParam(params),
  };
}

// How many pilots make one final. Anything unparseable, zero or negative falls back to the
// default rather than producing one group per pilot or an infinite loop.
function groupSizeParam(params) {
  const raw = Number(params.get("group"));
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 6;
}
