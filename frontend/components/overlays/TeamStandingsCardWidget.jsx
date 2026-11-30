import { useMemo } from "react";
import { readableAccent } from "@/lib/overlayColor";
import { useRace } from "./RaceDataProvider";
import { buildTeamRows, placeholderTeamRows, selectTeamBoard, teamScoring } from "./eventBoardData";

const PLACEHOLDERS = placeholderTeamRows();

// A team board (`derived.teamBoards`) as a stat card for a corner of the race feed: each
// team's place, colour, name and total, and the scoring rule underneath. No logos or pilots;
// the full-screen board between heats has those. A team short of the pilots that count shows
// how many it has ("2/3"), since on places that is why it sits below bigger totals.
//
// Until there are teams it holds a faded placeholder like the other stat cards.
export default function TeamStandingsCardWidget({ boardName = null, className = "" }) {
  const { data } = useRace();
  const normalized = data?.normalized || null;
  const board = selectTeamBoard(normalized, boardName);
  const live = useMemo(() => buildTeamRows(board, normalized), [board, normalized]);
  const rows = live || PLACEHOLDERS;

  return (
    <div className={`overlay-widget overlay-widget--stat ${className}`.trim()}>
      <div className="stat-card stat-card--teams" data-placeholder={live ? "off" : "on"}>
        <div className="overlay-eyebrow overlay-eyebrow--accent stat-card__label">{board?.title || "Team standings"}</div>
        <div className="team-card">
          {rows.map((team) => (
            // `display: contents` rows on one grid, so every column lines up down the card.
            <div
              className="team-card__row"
              key={team.teamId}
              style={{ "--team-color": readableAccent(team.color, "var(--overlay-neutral)") }}
            >
              <span className="team-card__place">{team.tied ? `=${team.place}` : team.place}</span>
              <span className="team-card__swatch" />
              <span className="overlay-truncate team-card__name">{team.name}</span>
              {/* Always present, even empty: a missing cell would shift the total along. */}
              <span className="team-card__short">{team.complete ? "" : `${team.counted}/${board.counting}`}</span>
              <span className="team-card__total">{team.total ?? "-"}</span>
            </div>
          ))}
        </div>
        <div className="stat-card__footer">
          <span className="stat-card__meta">{teamScoring(board).rule || "-"}</span>
        </div>
      </div>
    </div>
  );
}

// Map a query string to this widget's props, for the standalone /overlay/solo wrapper.
export function paramsToProps(params) {
  return { boardName: params.get("board") || null };
}
