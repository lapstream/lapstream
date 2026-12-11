import { createContext, useContext } from "react";

// The live feed AdminLayout reads for its two bars (hooks/useRaceData.js), shared with the page
// inside it, so a page reading the race on the feed opens no second connection.
export const RaceDataContext = createContext(null);

// The page's live feed, as useRaceData gives it.
export const useSharedRaceData = () => useContext(RaceDataContext);
