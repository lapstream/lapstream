import { DEFAULT_PILOT_NAME_MODE } from "@/lib/pilotName";
import { baseParams, OverlayConfigurator, PilotNameSelect, TeamBoardSelect, useOverlayOptions } from "../OverlayControls";

const TOGGLES = [
  { key: "background", label: "Show background image" },
  { key: "live", label: "Show live-data signal indicator" },
];

// A team graphic's options: which team standings, for a format with more than one, and on the
// board what to call the pilots (`namesPilots`; the card names none).
function TeamGraphicConfigurator({ title, route, namesPilots, open, onClose, teamBoards }) {
  const [opts, set] = useOverlayOptions({ background: true, live: true, pilotName: DEFAULT_PILOT_NAME_MODE, board: "" });
  const params = baseParams(opts);
  if (namesPilots && opts.pilotName !== DEFAULT_PILOT_NAME_MODE) params.set("pilotname", opts.pilotName);
  if (opts.board) params.set("board", opts.board);

  return (
    <OverlayConfigurator
      title={title}
      note="Shows a Team standings node from the event's format. With none in the format, this graphic holds a faded placeholder."
      open={open}
      onClose={onClose}
      toggles={TOGGLES}
      opts={opts}
      onChange={set}
      route={route}
      params={params}
    >
      {teamBoards.length > 1 && (
        <TeamBoardSelect value={opts.board} teamBoards={teamBoards} onChange={(value) => set("board", value)} />
      )}
      {namesPilots && <PilotNameSelect value={opts.pilotName} onChange={(value) => set("pilotName", value)} />}
    </OverlayConfigurator>
  );
}

// The full-screen board: each team's logo, pilots and total.
export function TeamStandingsConfigurator(props) {
  return <TeamGraphicConfigurator title="Team Standings" route="solo/team-standings" namesPilots {...props} />;
}

// The corner card: each team's place, colour and total.
export function TeamStandingsCardConfigurator(props) {
  return <TeamGraphicConfigurator title="Team Standings Card" route="solo/team-standings-card" {...props} />;
}
