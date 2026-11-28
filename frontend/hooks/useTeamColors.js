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
          if (team?.id) map[team.id] = team.color || "#777";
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
