import { lazy, Suspense, useState } from "react";
import { ChevronRight, Lightbulb, Play, Square } from "lucide-react";
import { Button } from "../ui/button";
import { ViewButtons } from "../track/MapTools";
import LookSection from "./LookSection";
import YourLights from "./YourLights";
import useLights from "./useLights";
import useSampleRace from "./useSampleRace";
import { MOMENT_WORDS } from "./words";

const LightsPreview = lazy(() => import("./LightsPreview"));

// How "Your lights" sums itself up while folded.
function lightsSummary(lights) {
  if (!lights) return { words: "" };
  if (!lights.length) return { words: "None yet" };
  const silent = lights.filter(({ place, answering }) => place && answering === false).length;
  return silent ? { words: `${lights.length}, ${silent} not answering`, warn: true } : { words: String(lights.length) };
}

// One of the side column's sections. Every heading stays in view, and the one open scrolls by itself.
function Fold({ title, summary, warn, open, onOpen, children }) {
  return (
    <section className={open ? "flex flex-col roomy:min-h-0 roomy:flex-1" : ""}>
      <h2 className="shadow-[0_1px_0_var(--secondary)]">
        <button type="button" aria-expanded={open} onClick={onOpen} className="flex min-h-12 w-full items-center gap-2 px-3 text-left hover:bg-secondary">
          <ChevronRight size={16} aria-hidden="true" className={`shrink-0 text-muted-foreground ${open ? "rotate-90" : ""}`} />
          <span className="flex-1 font-cond text-lg font-semibold leading-tight">{title}</span>
          <span className={`truncate text-sm ${warn ? "text-warn" : "text-muted-foreground"}`}>{summary}</span>
        </button>
      </h2>
      {open && <div className="overscroll-contain roomy:min-h-0 roomy:flex-1 roomy:overflow-y-auto">{children}</div>}
    </section>
  );
}

// The Track page's Lights tab (docs/design/track-page.md, 11 to 15): the course with its lights on, and beside it what
// they do and which there are. `track` is useTrackEditor's, loaded, and `editing` useLook's, with its look read.
export default function LightsView({ event, track, editing, toast }) {
  const lights = useLights(toast);
  const [section, setSection] = useState("look");
  const [opened, setOpened] = useState(null);
  const [chosen, setChosen] = useState("idle");
  const [view, setView] = useState({ from: "corner", asked: 0 });
  const sample = useSampleRace();
  const moment = sample.moment ?? chosen;
  const inUse = lights.lights?.some(({ place }) => place);
  const summary = lightsSummary(lights.lights);

  const openMoment = (next) => {
    setOpened(next);
    if (next) setChosen(next);
    sample.stop();
  };
  const showOnLights = async () => {
    if (await lights.show(event.id, moment)) toast("Your lights are showing it for 10 seconds.", "success");
  };

  return (
    <div className="grid roomy:min-h-0 roomy:flex-1 roomy:grid-cols-[minmax(0,1fr)_380px] roomy:grid-rows-[minmax(0,1fr)]">
      <div className="relative h-[62vh] bg-field roomy:h-auto">
        <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Loading 3D…</p>}>
          <LightsPreview track={track} rule={editing.look.moments[moment]} view={view} />
        </Suspense>
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-wrap items-start gap-2 *:pointer-events-auto">
          <Button onClick={sample.moment ? sample.stop : sample.start}>
            {sample.moment ? <Square size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {sample.moment ? "Stop the sample race" : "Play a sample race"}
          </Button>
          {inUse && !sample.moment && (
            <Button className="ml-auto" disabled={!editing.saved} onClick={showOnLights}>
              <Lightbulb size={14} aria-hidden="true" />
              Show this on your lights
            </Button>
          )}
        </div>
        <div className="pointer-events-none absolute inset-x-2.5 bottom-2 flex flex-wrap items-end justify-between gap-2">
          <p role="status" className="text-sm text-muted-foreground [text-shadow:0_1px_3px_#000]">
            {sample.words ?? `Showing: ${MOMENT_WORDS[moment][0]}`}
          </p>
          <div className="flex gap-2 *:pointer-events-auto">
            <ViewButtons onLook={(from) => setView((now) => ({ from, asked: now.asked + 1 }))} />
          </div>
        </div>
      </div>
      <div className="flex flex-col bg-card roomy:min-h-0">
        <Fold title="What the lights do" summary={editing.look.name} open={section === "look"} onOpen={() => setSection("look")}>
          <LookSection event={event} editing={editing} opened={opened} onOpen={openMoment} playing={moment} toast={toast} />
        </Fold>
        <Fold title="Your lights" summary={summary.words} warn={summary.warn} open={section === "lights"} onOpen={() => setSection("lights")}>
          <YourLights lights={lights} />
        </Fold>
      </div>
    </div>
  );
}
