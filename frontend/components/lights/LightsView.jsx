import { lazy, Suspense, useMemo, useState } from "react";
import { ChevronRight, Lightbulb, Play, Square } from "lucide-react";
import { gateKey, passesOf } from "@shared/leaderTrail.mjs";
import { Button } from "../ui/button";
import { ViewButtons } from "../track/MapTools";
import LeaderSection from "./LeaderSection";
import LookSection from "./LookSection";
import MatchBar from "./MatchBar";
import YourLights from "./YourLights";
import { gateOf, lightGates } from "./lightGates";
import useLights from "./useLights";
import useMatching from "./useMatching";
import useOnYourLights from "./useOnYourLights";
import useSampleRace from "./useSampleRace";
import { LEADER_WORDS, MOMENT_WORDS } from "./words";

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

// What the gates in the picture are doing, as ledStrips.js paints it. With a light matched to any of them, only
// those with one are lit, so that the picture is of the real course.
function useShown({ rule, held, matched, matching }) {
  const keys = matched.join(" ");
  return useMemo(() => ({ rule, held, lit: keys || matching ? new Set(keys.split(" ")) : null }), [rule, held, keys, matching]);
}

const anyInUse = (lights) => Boolean(lights?.some(({ place }) => place));

// Whether the club's real lights are doing what the picture is, after the words for what that is. Someone who plays a sample
// race with their lights off it would think the lights had failed.
function realWords({ sample, onReal, inUse }) {
  if (!sample.words) return onReal ? ", on your lights too" : "";
  if (onReal) return " Your lights are following it.";
  return inUse ? " Your lights aren't following: click Show on your lights." : "";
}

// Over the picture: the sample race, having the real lights follow it, `real` being useOnYourLights', and matching them.
function PictureTools({ lights, sample, matching, gates, real }) {
  const over = "pointer-events-none absolute inset-x-2.5 top-2.5 flex flex-wrap items-start gap-2 *:pointer-events-auto";
  if (matching.light) {
    return (
      <div className={over}>
        <MatchBar matching={matching} gates={gates} />
      </div>
    );
  }
  const playing = Boolean(sample.moment);
  const Icon = playing ? Square : Play;
  return (
    <div className={over}>
      <Button onClick={playing ? sample.stop : sample.start}>
        <Icon size={14} aria-hidden="true" />
        {playing ? "Stop the sample race" : "Play a sample race"}
      </Button>
      {anyInUse(lights.lights) && (
        <Button tone={real.on ? "primary" : "plain"} aria-pressed={real.on} onClick={real.toggle}>
          <Lightbulb size={14} aria-hidden="true" />
          Show on your lights
        </Button>
      )}
    </div>
  );
}

// The course with its lights on, and what is over it. A click on a gate is `onPick`'s.
function Picture({ track, shown, moment, sample, matching, onReal, inUse, tools, onPick }) {
  const [view, setView] = useState({ from: "corner", asked: 0 });
  return (
    <div className="relative h-[62vh] bg-field roomy:h-auto">
      <Suspense fallback={<p className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Loading 3D…</p>}>
        <LightsPreview track={track} shown={shown} drones={sample.drones} view={view} numbered={Boolean(matching.light)} onPick={onPick} />
      </Suspense>
      {tools}
      <div className="pointer-events-none absolute inset-x-2.5 bottom-2 flex flex-wrap items-end justify-between gap-2">
        <p role="status" className="text-sm text-muted-foreground [text-shadow:0_1px_3px_#000]">
          {!matching.light && (sample.words ?? `Showing: ${MOMENT_WORDS[moment][0]}`)}
          {!matching.light && realWords({ sample, onReal, inUse })}
        </p>
        <div className="flex gap-2 *:pointer-events-auto">
          <ViewButtons onLook={(from) => setView((now) => ({ from, asked: now.asked + 1 }))} />
        </div>
      </div>
    </div>
  );
}

// The Track page's Lights tab (docs/design/track-page.md, 11 to 15): the course with its lights on, and beside it what
// they do and which there are. `track` is useTrackEditor's, loaded, and `editing` useLook's, with its look read.
export default function LightsView({ event, track, editing, toast }) {
  const { plan, line } = track;
  const { look } = editing;
  const lights = useLights(event.id, toast);
  const [section, setSection] = useState("look");
  const [openLight, setOpenLight] = useState(null);
  // The moment open in the list, which is what the course shows. A sample race folds it away until it is over, as the
  // settings of one moment under another's lights would be changed by mistake.
  const [chosen, setChosen] = useState("idle");
  const gates = useMemo(() => lightGates(plan), [plan]);
  const passes = useMemo(() => passesOf(plan.course, line), [plan, line]);
  const sample = useSampleRace({ way: look.leader, passes, timingPoints: line.timingPoints });
  const matching = useMatching(lights, () => toast("That was the last of your lights.", "success"));
  const real = useOnYourLights({ lights, moment: chosen, race: sample.race });
  const moment = sample.moment ?? chosen;
  const lightOn = (key) => lights.lights?.find((light) => gateOf(gates, light)?.key === key);
  const shown = useShown({ rule: look.moments[moment], held: sample.held, matched: gates.map(({ key }) => key).filter(lightOn), matching: Boolean(matching.light) });
  const summary = lightsSummary(lights.lights);

  const openMoment = (next) => {
    setChosen(next);
    sample.stop();
  };
  const openLeader = () => {
    setSection("leader");
    openMoment("racing");
  };
  // A click on a gate says that the flashing light is on it, or opens the one that is.
  const pick = (at) => {
    if (matching.light) return matching.put(at);
    const light = lightOn(gateKey(at));
    if (!light) return undefined;
    setSection("lights");
    return setOpenLight(light.id);
  };
  const match = () => {
    sample.stop();
    setOpenLight(null);
    matching.start();
  };

  return (
    <div className="grid roomy:min-h-0 roomy:flex-1 roomy:grid-cols-[minmax(0,1fr)_380px] roomy:grid-rows-[minmax(0,1fr)]">
      <Picture
        {...{ track, shown, moment, sample, matching }}
        onReal={real.on}
        inUse={anyInUse(lights.lights)}
        onPick={pick}
        tools={<PictureTools {...{ lights, sample, matching, gates, real }} />}
      />
      <div className="flex flex-col bg-card roomy:min-h-0">
        <Fold title="What the lights do" summary={look.name} open={section === "look"} onOpen={() => setSection("look")}>
          <LookSection event={event} editing={editing} opened={sample.moment ? null : chosen} onOpen={openMoment} playing={moment} toast={toast} />
        </Fold>
        <Fold title="When a pilot leads" summary={LEADER_WORDS[look.leader].summary} open={section === "leader"} onOpen={openLeader}>
          <LeaderSection editing={editing} list={lights.lights} gates={gates} />
        </Fold>
        <Fold title="Your lights" summary={summary.words} warn={summary.warn} open={section === "lights"} onOpen={() => setSection("lights")}>
          <YourLights lights={lights} gates={gates} openId={openLight} onOpen={setOpenLight} matching={Boolean(matching.light)} onMatch={match} />
        </Fold>
      </div>
    </div>
  );
}
