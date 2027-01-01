import { useSharedRaceData } from "../raceDataContext";

// Whether the timing is running or paused, as the feed names its source until it stops. Until then the server refuses to
// delete the active event or make another one active.
export default function useIsTiming() {
  return Boolean(useSharedRaceData()?.data?.normalized?.source?.type);
}
