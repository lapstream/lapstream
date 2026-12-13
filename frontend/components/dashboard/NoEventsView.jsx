import { Link } from "react-router-dom";
import { ChevronRight, MapIcon, Timer, Users, Workflow } from "lucide-react";
import { Button } from "../ui/button";
import { Card, CardContent } from "../ui/card";
import { Eyebrow } from "../ui/eyebrow";
import { DemoSwitchDialog, useStartDemo } from "./DemoButton";

// What the demo sets up, a tile each, as POST /api/demo makes it (server/services/demoEvent.js).
const TILES = [
  { icon: Users, title: "An event", text: "Twelve made-up pilots in four teams, with photos and logos" },
  { icon: Workflow, title: "A format", text: "Qualifying, then a final, with the first round already raced" },
  { icon: MapIcon, title: "A track map", text: "A layout with its racing line, for the live track map" },
  { icon: Timer, title: "A timer", text: "The virtual LapRF, already running, with the next race staged" },
];

// The big "Try the demo" bar across the top, saying what the demo sets up.
function DemoBar({ onStarted }) {
  const demo = useStartDemo(onStarted);
  const { start, busy } = demo;
  return (
    <section aria-labelledby="demo-title" className="mb-2 flex flex-wrap items-center gap-x-10 gap-y-7 rounded-lg bg-primary/10 p-8 shadow-[inset_0_0_0_1px_var(--primary)]">
      <div className="min-w-0 flex-[999_1_560px]">
        <Eyebrow className="text-link">New to Lapstream?</Eyebrow>
        <h1 id="demo-title" className="mt-1 mb-2 font-cond text-5xl leading-none font-bold">
          Try the demo
        </h1>
        <p className="mb-5 max-w-3xl text-lg text-muted-foreground">One click sets up a whole event to explore. The virtual LapRF times it, so there&apos;s nothing to plug in.</p>
        <ul aria-label="What the demo sets up" className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5">
          {TILES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex items-start gap-3 rounded-lg bg-card p-3">
              <span className="flex h-10 w-10 flex-none items-center justify-center rounded-lg bg-muted text-link">
                <Icon size={22} aria-hidden="true" />
              </span>
              <span>
                <strong className="block font-semibold">{title}</strong>
                <span className="text-sm text-muted-foreground">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-[1_1_240px] flex-col gap-2.5">
        <Button tone="primary" className="h-14 text-xl" onClick={start} disabled={busy}>
          {busy ? "Setting it up…" : "Try the demo"}
          <ChevronRight size={20} aria-hidden="true" />
        </Button>
        <p className="text-center text-[13px] text-muted-foreground">It takes a few seconds. This bar goes away once you have an event, the demo&apos;s or your own.</p>
      </div>
      <DemoSwitchDialog {...demo} />
    </section>
  );
}

// The Dashboard of an install with no events, a new one (docs/design/timing-page.md): the demo bar,
// and making an event of your own. `onDemo` runs once the demo has started.
export default function NoEventsView({ onDemo }) {
  return (
    <>
      <DemoBar onStarted={onDemo} />
      <Card className="mb-2">
        <CardContent className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 py-2">
          <div className="min-w-0 flex-[999_1_420px]">
            <h2 className="mb-1 font-cond text-2xl font-semibold">Or start your own event</h2>
            <p className="text-muted-foreground">Make an event on the Events page, start its format from a preset, and the Dashboard walks you through the rest.</p>
          </div>
          <Link to="/events" className="inline-flex h-11 flex-none items-center rounded-md bg-secondary px-5 text-base font-medium text-foreground hover:bg-accent">
            Make an event
          </Link>
        </CardContent>
      </Card>
    </>
  );
}
