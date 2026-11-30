import { useMemo } from "react";
import { readableAccent } from "@/lib/overlayColor";
import { DEFAULT_PILOT_NAME_MODE, pilotDisplayName, resolvePilotNameMode } from "@/lib/pilotName";
import { ordinalSuffix } from "@/lib/raceUtils";
import { useRace } from "./RaceDataProvider";
import { buildTeamRows, placeholderTeamRows, selectTeamBoard, teamScoring } from "./eventBoardData";

const PLACEHOLDERS = placeholderTeamRows();

// A cutout or logo that fails to load hides rather than showing a broken image; the name
// beside it carries the row on its own.
function hideOnError(event) {
  event.target.style.display = "none";
}

// What a pilot adds to their team: their place, and on a points board their points too.
function pilotFigure(pilot, onPoints) {
  if (!Number.isFinite(pilot.place)) return "-";
  const place = `${pilot.place}${ordinalSuffix(pilot.place)}`;
  return onPoints ? `${place} · ${pilot.points} ${pilot.points === 1 ? "pt" : "pts"}` : place;
}

// One pilot on a team's row: cutout, name, and what they add to the total. A pilot who
// doesn't count is dimmed (`data-counts`), still there so the team reads whole.
//
// The cutout is a bare <img>, not the `.overlay-avatar` primitive, for the reason the lineup and
// recap boards give: the primitive clips to a circle, which decapitates a head-and-shoulders
// cutout.
function TeamPilot({ pilot, mediaBase, pilotName, onPoints }) {
  const headshotId = pilot.headshotId || pilot.pilotId;
  return (
    <div className="team-board__pilot" data-counts={pilot.counts ? "yes" : "no"}>
      <div className="team-board__cutout">
        {!pilot.isPlaceholder && (
          <img
            key={headshotId}
            src={`${mediaBase}/media/headshot?id=${headshotId}`}
            alt={`${pilot.name} headshot`}
            onError={hideOnError}
          />
        )}
      </div>
      <div className="team-board__pilot-text">
        <span className="overlay-truncate team-board__pilot-name">{pilotDisplayName(pilot, pilotName)}</span>
        <span className="team-board__pilot-figure">{pilotFigure(pilot, onPoints)}</span>
      </div>
    </div>
  );
}

// One team: place, logo, name, its pilots best first, and its total. A team short of the
// pilots that count says how many it has under the total, since on places that is why it
// sits below teams with a bigger one.
function TeamRow({ team, counting, mediaBase, pilotName, onPoints }) {
  return (
    <div className="team-board__row" style={{ "--team-color": readableAccent(team.color, "var(--overlay-neutral)") }}>
      <span className="overlay-figure team-board__place">{team.tied ? `=${team.place}` : team.place}</span>
      <div className="team-board__logo">
        {team.logoExt && (
          <img key={team.teamId} src={`${mediaBase}/media/teamLogo?id=${team.teamId}`} alt="" onError={hideOnError} />
        )}
      </div>
      <div className="team-board__name">{team.name}</div>
      <div className="team-board__pilots">
        {team.pilots.map((pilot) => (
          <TeamPilot key={pilot.pilotId} pilot={pilot} mediaBase={mediaBase} pilotName={pilotName} onPoints={onPoints} />
        ))}
      </div>
      <div className="team-board__total">
        <span className="overlay-figure team-board__total-value">{team.total ?? "-"}</span>
        {!team.complete && (
          <span className="team-board__short">
            {team.counted} of {counting}
          </span>
        )}
      </div>
    </div>
  );
}

// What the header says under the title: the heat the standings are as at, as the leaderboard
// says it; else why there is nothing to show.
function headDetail(normalized, board, rows) {
  if (!normalized) return "Awaiting data";
  if (!board) return "No team standings in the format";
  if (!rows) return "Awaiting results";
  const lastRace = normalized.derived?.lastRace;
  const asAt = [lastRace?.label, lastRace?.roundName].filter(Boolean).join(", ");
  return asAt ? `At the end of ${asAt}` : null;
}

// A team board (`derived.teamBoards`) as a full-canvas graphic between heats: a row per team
// with its logo and every pilot's cutout, the ones who don't count dimmed. The board its URL
// names, else the format's first. Sized for 4 to 8 teams of 2 to 4 pilots: rows give up
// height to fit, and the pilot columns are as many as the biggest team, so they line up.
//
// Nothing here calculates: places, totals, which pilots count and how many are all the
// server's. Until there are teams it holds faded placeholder rows, so it can be placed in a
// scene beforehand.
export default function TeamStandingsWidget({ boardName = null, pilotName = DEFAULT_PILOT_NAME_MODE, className = "" }) {
  const { data, mediaBase } = useRace();
  const normalized = data?.normalized || null;
  const board = selectTeamBoard(normalized, boardName);
  const live = useMemo(() => buildTeamRows(board, normalized), [board, normalized]);
  const rows = live || PLACEHOLDERS;
  const { totalLabel, rule } = teamScoring(board);
  const onPoints = board?.scoring === "points";
  const seats = Math.max(...rows.map((team) => team.pilots.length));
  const detail = headDetail(normalized, board, live);

  return (
    <div className={`overlay-widget overlay-widget--team-standings ${className}`.trim()}>
      <div className="team-board" data-placeholder={live ? "off" : "on"}>
        <div className="overlay-board-header">
          <div className="overlay-board-header__title">{board?.title || "Team standings"}</div>
          {detail && <div className="overlay-board-header__detail">{detail}</div>}
        </div>
        <div className="team-board__body">
          <div className="team-board__table" style={{ "--team-board-seats": seats, "--team-board-teams": rows.length }}>
            <div className="overlay-eyebrow team-board__row team-board__row--header">
              <span>Pos</span>
              <span />
              <span>Team</span>
              <span>{rule ? `Pilots · ${rule}` : "Pilots"}</span>
              <span className="team-board__total">{totalLabel}</span>
            </div>
            {rows.map((team) => (
              <TeamRow
                key={team.teamId}
                team={team}
                counting={board?.counting}
                mediaBase={mediaBase || ""}
                pilotName={pilotName}
                onPoints={onPoints}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
export function paramsToProps(params) {
  return {
    boardName: params.get("board") || null,
    pilotName: resolvePilotNameMode(params.get("pilotname")),
  };
}
