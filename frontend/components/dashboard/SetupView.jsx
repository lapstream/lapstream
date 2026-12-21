import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { STEP_COLOURS } from "./colours";
import DashCard from "./DashCard";
import DemoButton from "./DemoButton";
import { AvatarStack } from "./PilotAvatar";
import { NeedsAttention, PageLink, ReadyList, pageHref } from "./Readiness";
import RunningOrder from "./RunningOrder";
import TrackThumb from "./TrackThumb";
import { cn } from "@/lib/utils";

// The ready lines that aren't a step: what the audience gets, none of which stops the racing.
const AUDIENCE = ["track", "commentary", "judging"];

// How each state of a step is drawn: the line under its title, and its segment of the header's bar.
const STATE_RULES = { done: "bg-ok", current: "bg-warn", todo: "bg-secondary" };

// Each timer slot's background as a bar, tallest the highest, while race control runs a timer; one
// set aside dimmed, one not measured a stub.
function TimerSlotBars({ timerSlots }) {
  const highest = Math.max(1, ...timerSlots.map((r) => r.background || 0));
  return (
    <div className="flex h-12 items-end gap-1" role="img" aria-label={`Each timer slot's background: ${timerSlots.map((r, i) => `${i + 1} ${r.inUse ? (r.background ?? "not measured") : "set aside"}`).join(", ")}`}>
      {timerSlots.map((timerSlot, idx) => (
        <span
          key={idx}
          className={cn("flex-1 rounded-sm", !timerSlot.inUse ? "bg-accent" : timerSlot.background === null ? "bg-secondary" : "bg-primary")}
          style={{ height: timerSlot.inUse && timerSlot.background !== null ? `${Math.max(15, (timerSlot.background / highest) * 100)}%` : "15%" }}
        />
      ))}
    </div>
  );
}

// Where a step stands, beside its title: done, or next; nothing for one still to come.
function StepState({ state }) {
  if (state === "done") return <span className="ml-auto rounded-full bg-ok/15 px-2.5 py-0.5 text-sm text-ok">Done</span>;
  if (state === "current") return <span className="ml-auto rounded-full bg-warn/20 px-2.5 py-0.5 text-sm text-warn">Next</span>;
  return null;
}

// One step: its number on its own colour, its title and state, its facts and page; the current one
// outlined, one still to come faded. With any picture the event has for it: the timer slots on the
// timing step, the pilots on the pilots and race steps.
function Step({ step, index, eventId, timerSlots, pilots }) {
  return (
    <li aria-current={step.state === "current" ? "step" : undefined} className={cn("flex flex-col gap-2.5 rounded-lg bg-card p-5 text-base", step.state === "current" && "ring-2 ring-warn")}>
      <div className="flex items-center gap-3">
        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full font-cond text-lg font-bold text-white", step.state === "todo" && "opacity-50")} style={{ backgroundColor: STEP_COLOURS[step.key] }}>
          {index + 1}
        </span>
        <span className="font-cond text-xl font-semibold leading-tight">{step.title}</span>
        <StepState state={step.state} />
      </div>
      <div className={cn("h-[3px] rounded-full", STATE_RULES[step.state])} />
      <div className={step.state === "todo" ? "text-muted-foreground" : "text-foreground"}>{step.text}</div>
      {step.detail && <div className={cn("text-sm", step.state === "current" && step.key === "timing" ? "text-warn" : "text-muted-foreground")}>{step.detail}</div>}
      {step.key === "timing" && timerSlots && <TimerSlotBars timerSlots={timerSlots} />}
      {pilots && <AvatarStack pilots={pilots} size={34} />}
      <PageLink page={step.page} eventId={eventId} className="mt-auto pt-1" />
    </li>
  );
}

// The setup's header: the event, a bar of the steps done, and the next one as the page's one button,
// with "Try the demo" beside it while the event has no format (`hasFormat` false).
function SetupHeader({ event, steps, hasFormat, onDemo }) {
  const done = steps.filter((s) => s.state === "done").length;
  const current = steps.find((s) => s.state === "current");
  const nextHref = current && pageHref(current.page, event.id);
  return (
    <section className="mb-2 flex flex-wrap items-center gap-x-8 gap-y-4 rounded-lg bg-card px-7 py-6">
      <div className="min-w-0 flex-[999_1_420px]">
        <div className="text-[13px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Getting ready</div>
        <h1 className="mt-1 font-cond text-5xl font-bold leading-tight">{event.name}</h1>
        {(event.organiser || event.location) && <div className="text-lg text-muted-foreground">{[event.organiser, event.location].filter(Boolean).join(" · ")}</div>}
        <div className="mt-4 flex max-w-lg gap-1.5" role="img" aria-label={`${done} of ${steps.length} steps done`}>
          {steps.map((step) => (
            <span key={step.key} className={cn("h-2.5 flex-1 rounded-full", STATE_RULES[step.state])} />
          ))}
        </div>
        <p className="mt-2.5 text-base">
          {done} of {steps.length} steps done.{current?.next && ` Next: ${current.next.charAt(0).toLowerCase()}${current.next.slice(1)}.`}
        </p>
      </div>
      <div className="flex flex-[1_1_260px] flex-wrap justify-end gap-2.5">
        {current?.next && nextHref && (
          <Link to={nextHref} className="inline-flex h-11 items-center gap-1.5 rounded-md bg-primary px-5 text-base font-medium text-primary-foreground hover:bg-primary-hover">
            {current.next}
            <ChevronRight size={17} aria-hidden="true" />
          </Link>
        )}
        {hasFormat === false && <DemoButton onStarted={onDemo} />}
      </div>
    </section>
  );
}

// The Dashboard before the first race (docs/plans/dashboard-and-navigation.md, "The Dashboard,
// second version"): the event, the steps to set it up with the next one as the page's one button,
// what the audience gets, and the day's running order. `summary` is the readiness summary,
// `progress` the event's progress, and `normalized` the feed: whether there is a format, the
// event's pilots and the first race's.
export default function SetupView({ summary, progress, normalized, onDemo }) {
  const { event, steps } = summary;
  const pilotsOf = { pilots: normalized?.standings?.pilots, race: normalized?.derived?.nextHeat?.pilots };
  const audience = summary.ready.filter((line) => AUDIENCE.includes(line.key));
  const traced = audience.some((line) => line.key === "track" && line.level !== "off");
  return (
    <>
      <SetupHeader event={event} steps={steps} hasFormat={normalized?.event?.hasFormat} onDemo={onDemo} />

      <NeedsAttention summary={summary} />

      <ol aria-label="Setting up the event" className="mb-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2">
        {steps.map((step, idx) => (
          <Step key={step.key} step={step} index={idx} eventId={event.id} timerSlots={summary.timerSlots} pilots={pilotsOf[step.key]} />
        ))}
      </ol>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,460px),1fr))] gap-x-2">
        <DashCard title="For the audience" bodyClassName="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-[999_1_300px]">
            <p className="mb-2 text-sm text-muted-foreground">Optional. Each makes the stream better; none stops the racing.</p>
            <ReadyList lines={audience} eventId={event.id} label="For the audience" />
          </div>
          {traced && <TrackThumb eventId={event.id} />}
        </DashCard>
        <RunningOrder sessions={progress.sessions} title="The day's running order" />
      </div>
    </>
  );
}
