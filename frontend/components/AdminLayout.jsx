import HeaderBar from "./HeaderBar";
import RaceBar from "./RaceBar";
import useRaceData from "../hooks/useRaceData";
import { RaceDataContext } from "./raceDataContext";

// The frame every admin page sits in: the page colour, the top bar, the race bar, and the 8px
// rhythm the panels below them keep. The dark colour scheme is set here, not on the root, so
// native controls (tick boxes, drop-downs, scrollbars) draw dark without reaching the overlays,
// which share globals.css and must keep a transparent page in OBS. The two bars share one
// connection to the live feed, and the page has it too (raceDataContext.js). A page with `fill` is as high as the
// window where there is room (`roomy`), and scrolls inside its own panels. `event` is the one a page is for, where its
// address names it: it may not be the active one.
export default function AdminLayout({ active, event = null, fill = false, children }) {
  const race = useRaceData();
  return (
    <div className={`min-h-screen bg-background px-4 py-2.5 font-sans text-foreground [color-scheme:dark] ${fill ? "roomy:flex roomy:h-dvh roomy:flex-col" : ""}`}>
      <HeaderBar active={active} event={event} race={race} />
      <RaceBar race={race} />
      <RaceDataContext.Provider value={race}>{children}</RaceDataContext.Provider>
    </div>
  );
}
