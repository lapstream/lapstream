import { createContext, useContext, useMemo } from "react";
import useRaceData from "../../hooks/useRaceData";

const LiveScoring = createContext([]);

// The race on the feed's scoring problems (`session.scoringProblems`) for the Format page,
// which shows them among its checks. The feed sends a frame a second; the value only
// changes when the problems do, so the editor below doesn't redraw on every frame.
export function LiveScoringProvider({ children }) {
  const { data } = useRaceData();
  const key = JSON.stringify(data?.normalized?.session?.scoringProblems || []);
  const problems = useMemo(() => JSON.parse(key), [key]);
  return <LiveScoring.Provider value={problems}>{children}</LiveScoring.Provider>;
}

export const useLiveScoringProblems = () => useContext(LiveScoring);
