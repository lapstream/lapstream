import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export default function useTeamColors() {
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
  }, []);

  return teamColors;
}
