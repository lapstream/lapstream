import HeaderBar from "./HeaderBar";
import RaceBar from "./RaceBar";
import useRaceData from "../hooks/useRaceData";

// The frame every admin page sits in: the page colour, the top bar, the race bar, and the 8px
// rhythm the panels below them keep. The dark colour scheme is set here, not on the root, so
// native controls (tick boxes, drop-downs, scrollbars) draw dark without reaching the overlays,
// which share globals.css and must keep a transparent page in OBS. The two bars share one
// connection to the live feed.
export default function AdminLayout({ active, children }) {
  const race = useRaceData();
  return (
    <div className="min-h-screen bg-background px-4 py-2.5 font-sans text-foreground [color-scheme:dark]">
      <HeaderBar active={active} race={race} />
      <RaceBar race={race} />
      {children}
    </div>
  );
}
