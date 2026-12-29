import { ToastProvider } from "../../components/Toast";
import GraphicsPanel from "../../components/broadcast/GraphicsPanel";
import { RaceDataContext } from "../../components/raceDataContext";
import useRaceData from "../../hooks/useRaceData";

// The overlays' index, at /overlay/: the Broadcast page's launchers for whoever sets up OBS on another computer,
// who is given this one address and needs no sign-in. The addresses it writes start with the one it was opened
// at, so they work on that computer. Why it is open, and in the admin's stylesheet: App.jsx.
export default function OverlayIndexPage() {
  const race = useRaceData();
  return (
    <ToastProvider>
      <div className="min-h-screen bg-background px-4 py-2.5 font-sans text-foreground [color-scheme:dark]">
        <header className="mb-2 rounded-lg bg-card p-4">
          <img src="/assets/lapstream-logo.svg" alt="Lapstream" width={131} height={32} className="h-8 w-[131px]" />
          <h1 className="mt-3 font-cond text-2xl font-semibold">Overlays for OBS</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Click a graphic, choose its options, then click Copy. In OBS, add a browser source, paste the address into URL,
            and set the width to 1920 and the height to 1080.
          </p>
        </header>
        <main className="rounded-lg bg-card p-4">
          <RaceDataContext.Provider value={race}>
            <GraphicsPanel />
          </RaceDataContext.Provider>
        </main>
      </div>
    </ToastProvider>
  );
}
