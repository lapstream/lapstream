import { useEffect, useState } from "react";
import { api } from "@/lib/api";

// Each team's own colour, `{ [teamId]: hex }`, read as the page opens and again when its link to the
// server (`connectionStatus`) changes: an overlay can open before the server has started.
export default function useTeamColors(connectionStatus) {
  const [teamColors, setTeamColors] = useState({});

  useEffect(() => {
    let active = true;
    const loadTeams = async () => {
      try {
        const map = {};
        ((await api.get("/api/teams")) || []).forEach((team) => {
          // Only teams with a colour, so one without falls through to the feed's colour.
          if (team?.id && team.color) map[team.id] = team.color;
        });
        if (active) setTeamColors(map);
      } catch (_) {
        // ignore errors in overlay
      }
    };
    loadTeams();
    return () => {
      active = false;
    };
  }, [connectionStatus]);

  return teamColors;
}
