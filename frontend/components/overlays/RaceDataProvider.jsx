import { createContext, useContext } from "react";
import { serverOrigin } from "@/lib/serverOrigin";
import useOverlayFrequencyOrder from "@/hooks/useOverlayFrequencyOrder";
import useRaceData from "@/hooks/useRaceData";
import useTeamColors from "@/hooks/useTeamColors";

// One WebSocket per page, shared by every widget mounted under it.
//
// A standalone overlay page calling `useRaceData` directly is fine -- one page, one
// socket. A composite page is not: four widgets each calling the hook would open four
// sockets to the same server and hold four copies of the same payload, to render one
// snapshot. Mount the provider once at the page root and widgets read the shared value.
const RaceDataContext = createContext(null);

export function RaceDataProvider({ children }) {
  // Asked of the server, which ranks the category's pilots, so no widget has to know of it.
  const race = useRaceData({ category: new URLSearchParams(window.location.search).get("category") });
  // Hoisted for the same reason as the socket: `useOverlayFrequencyOrder` polls
  // /api/overlay-order every 3s per mount, so four widgets that order by receiver would
  // be four pollers asking the same question.
  const { frequencyOrder, videoSlots } = useOverlayFrequencyOrder();
  // Same argument, one step weaker and still worth it. `serverOrigin()` is pure computation
  // and costs nothing to repeat, but `useTeamColors` fetches /api/teams on mount -- so a
  // scene holding the tower and the leaderboard asked the server for the same team list
  // twice to paint the same colours. Hoisting also means every widget resolves a team
  // colour from ONE map: two maps fetched moments apart could disagree across a team edit,
  // and two overlays showing one team in two colours reads as a fault.
  const mediaBase = serverOrigin();
  const teamColors = useTeamColors(race.connectionStatus);
  const value = { ...race, frequencyOrder, videoSlots, mediaBase, teamColors };
  return <RaceDataContext.Provider value={value}>{children}</RaceDataContext.Provider>;
}

// The shared feed: `{ data, connectionStatus, wsAge, serverAge, serverNow }` exactly as
// `useRaceData` returns it, plus `frequencyOrder` (receiver order, derived from the video slots),
// `videoSlots` (the channel in each of the video wall's nine cells, or null), `mediaBase`
// (the origin headshots, logos and the API are served from) and `teamColors`
// (`{ [teamId]: hex }`).
export function useRace() {
  const ctx = useContext(RaceDataContext);
  if (!ctx) {
    throw new Error("useRace must be used inside <RaceDataProvider>");
  }
  return ctx;
}
