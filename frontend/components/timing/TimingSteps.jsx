import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { cn } from "@/lib/utils";
import { TIMER_TYPES } from "./timerTypes";
import { ARRIVALS } from "./arrivals";

// The steps of choosing how the races are timed (docs/design/timing-page.md, 1 to 5, 13, 14 and
// 22): views over the choice stored, not edits to it, so only a step's last pick saves anything.

// A timer's drawing, by `type`, filling its box. Greyed for a timer not offered yet, or not heard
// from. Drawn beside its name, so it says nothing to a screen reader.
export function TimerArt({ type, greyed = false, className }) {
  return <img src={TIMER_TYPES[type].art} alt="" className={cn("h-full w-full object-contain", greyed && "opacity-45 grayscale", className)} />;
}

// A 24-pixel line icon from its path, in the text's colour.
export function LineIcon({ d, size = 28, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={d} />
    </svg>
  );
}

// Each step's title, which its breadcrumb repeats on the steps after it. The address step, the
// last, names its timer (TimerAddress).
export const STEP_TITLES = {
  choose: "How are the races timed?",
  timer: "Which timer is on the start/finish line?",
  arrival: "How do its races reach Lapstream?",
};

// The way back up from a step (docs/design/timing-page.md, 5): `trail`, [label, go] pairs, the
// first up to the last before this step. The step itself is its title, so isn't one.
function Breadcrumbs({ trail }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-1.5 text-[15px]">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {trail.map(([label, go], idx) => (
          <li key={label} className="flex items-center gap-1.5">
            {idx > 0 && <ChevronRight size={15} aria-hidden="true" className="text-faint-foreground" />}
            <button type="button" onClick={go} className="text-link underline-offset-2 hover:underline">
              {label}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

// A step's `title`, under the breadcrumbs back to the steps before it (`trail`, none on the
// first), and the line under it.
function StepTitle({ title, trail, children }) {
  return (
    <>
      {trail.length > 0 && <Breadcrumbs trail={trail} />}
      <h1 className="font-cond text-4xl leading-tight font-bold">{title}</h1>
      <p className="mt-2 mb-6 text-base leading-snug text-muted-foreground">{children}</p>
    </>
  );
}

// "Coming later", on a card not offered yet, or not finished.
function ComingLater() {
  return <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">Coming later</span>;
}

// One of a step's cards: `picture` above or beside, its `name`, a few words (`tag`) and a line on
// what it is (`about`), or "Coming later" in place of the words when `later`. A button choosing it
// (`onPick`), or, `disabled` (a card `later` is, unless told otherwise), greyed and not one.
function PickCard({ picture, name, tag, about, later, disabled = later, onPick, across = false }) {
  const body = (
    <>
      {picture}
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <strong className="font-cond text-[21px] font-bold">{name}</strong>
          {later ? <ComingLater /> : tag && <span className="text-[13px] text-faint-foreground">{tag}</span>}
        </span>
        <span className={cn("mt-1 block text-sm leading-snug", !disabled && "text-muted-foreground")}>{about}</span>
      </span>
    </>
  );
  const frame = cn("flex flex-1 gap-4 rounded-[10px] p-[18px] text-left", across ? "items-start" : "flex-col");
  if (disabled) {
    return (
      <div aria-disabled="true" className={cn(frame, "bg-popover text-faint-foreground ring-1 ring-muted ring-inset")}>
        {body}
      </div>
    );
  }
  return (
    <button type="button" onClick={onPick} className={cn(frame, "bg-card text-foreground ring-1 ring-secondary ring-inset hover:bg-muted hover:ring-2 hover:ring-primary")}>
      {body}
    </button>
  );
}

// Another timing system feeding Lapstream: its screen of laps, an arrow, and Lapstream.
function FollowsDrawing() {
  return (
    <svg width="230" height="110" viewBox="0 0 230 110" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="22" width="78" height="62" rx="6" />
      <path d="M20 38h40M20 50h54M20 62h30" />
      <path d="M96 53h36" strokeDasharray="4 5" />
      <path d="M126 45l8 8-8 8" />
      <rect x="144" y="16" width="78" height="74" rx="6" className="stroke-foreground" />
      <text x="183" y="58" stroke="none" textAnchor="middle" className="fill-foreground font-cond text-[15px] font-bold">
        Lapstream
      </text>
      <path d="M158 72h50" strokeWidth="1.5" opacity="0.5" className="stroke-foreground" />
    </svg>
  );
}

// One of the two choices: its picture, title, the few words that name the path, what it is, and
// where it leads.
function ChoiceCard({ picture, title, tag, about, next, onPick }) {
  return (
    <button type="button" onClick={onPick} className="flex flex-col gap-3.5 rounded-[10px] bg-card px-6 pt-6 pb-6 text-left ring-1 ring-secondary ring-inset hover:bg-muted hover:ring-2 hover:ring-primary">
      <span className="-mx-2 -mt-1.5 flex h-[150px] items-center justify-center gap-1.5 rounded-lg bg-field p-2 text-link">{picture}</span>
      <span>
        <span className="block font-cond text-[28px] font-bold">{title}</span>
        <span className="block text-base font-semibold text-muted-foreground">{tag}</span>
      </span>
      <span className="text-[15px] leading-normal text-muted-foreground">{about}</span>
      <span className="mt-auto inline-flex items-center gap-1.5 text-[15px] font-semibold text-link">
        {next}
        <ChevronRight size={16} aria-hidden="true" />
      </span>
    </button>
  );
}

// "How are the races timed?": race control, or another timing system (`onPick("race-control")`
// or `onPick("other")`), under the breadcrumbs (`trail`).
export function HowTimed({ onPick, trail }) {
  return (
    <section className="px-2 pt-6 pb-4">
      <StepTitle title={STEP_TITLES.choose} trail={trail}>
        Choose how the races are timed. You can come back and change it whenever no race is running.
      </StepTitle>
      <div className="grid gap-5 md:grid-cols-2">
        <ChoiceCard
          picture={
            <>
              <span className="h-full flex-1">
                <TimerArt type="laprf" />
              </span>
              <span className="h-full flex-1">
                <TimerArt type="fpvgate" />
              </span>
            </>
          }
          title="Race control"
          tag="Lapstream's own timing"
          about="Lapstream runs each race on timers you plug in, or on the virtual LapRF, with no hardware at all."
          next="Choose a timer"
          onPick={() => onPick("race-control")}
        />
        <ChoiceCard
          picture={<FollowsDrawing />}
          title="Another timing system"
          tag="It runs the races, and Lapstream follows"
          about="Your timing system starts and stops each race and keeps the laps. Lapstream reads its race frames, from a file or a URL, and drives the overlays from them."
          next="Choose how races arrive"
          onPick={() => onPick("other")}
        />
      </div>
    </section>
  );
}

// "Which timer is on the start/finish line?": each type of timer, by its drawing (`onPick(type)`),
// one not offered yet greyed, and one `choosable` while "Coming later" offered with the words.
export function TimerPicker({ onPick, trail }) {
  return (
    <section className="px-2 pt-6 pb-4">
      <StepTitle title={STEP_TITLES.timer} trail={trail}>
        Race control starts with one timer, on the start/finish line. Choose the one you have.
      </StepTitle>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-3.5">
        {Object.entries(TIMER_TYPES).map(([type, { name, tag, about, later, choosable }]) => (
          <li key={type} className="flex">
            <PickCard
              picture={
                <span className="block h-32 rounded-lg bg-field p-2">
                  <TimerArt type={type} greyed={later && !choosable} />
                </span>
              }
              name={name}
              tag={tag}
              about={about}
              later={later}
              disabled={later && !choosable}
              onPick={() => onPick(type)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

// "Where is the LapRF?", or another timer of `type` found by its address (TIMER_TYPES'
// `address`): its address (`onDone(address)`), which completes the choice. `address` is the one
// it has, when replacing a timer of the same type; otherwise the step starts with its type's.
export function TimerAddress({ type, address: had, onDone, trail }) {
  const step = TIMER_TYPES[type].address;
  const [address, setAddress] = useState(had ?? step.starting);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    await onDone(address.trim());
    setBusy(false);
  };
  return (
    <section className="px-2 pt-6 pb-4">
      <StepTitle title={`Where is the ${step.called}?`} trail={trail}>
        {step.line}
      </StepTitle>
      <form onSubmit={submit} className="flex max-w-[720px] flex-wrap items-start gap-6 rounded-[10px] bg-card p-5">
        <span className="block h-24 w-40 rounded-lg bg-field p-2">
          <TimerArt type={type} />
        </span>
        <div className="min-w-[260px] flex-1 space-y-2 text-sm">
          <label htmlFor="timer-step-address" className="font-medium">
            The {step.called}&apos;s address
          </label>
          <input id="timer-step-address" type="text" placeholder={step.example} value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
          <p className="text-xs text-faint-foreground">
            {step.where}
            {step.guide && (
              <>
                {" "}
                See {step.called}&apos;s{" "}
                <a href={step.guide} target="_blank" rel="noreferrer" className="text-link underline-offset-2 hover:underline">
                  networking guide
                </a>{" "}
                for how to connect it.
              </>
            )}
          </p>
          <p className="text-xs text-faint-foreground">{step.caution}</p>
          <Button type="submit" tone="primary" disabled={!address.trim() || busy}>
            Save
          </Button>
        </div>
      </form>
    </section>
  );
}

// "How do its races reach Lapstream?": each way another timing system's races arrive
// (`onPick(source)`).
export function ArrivalPicker({ onPick, trail }) {
  return (
    <section className="px-2 pt-6 pb-4">
      <StepTitle title={STEP_TITLES.arrival} trail={trail}>
        The other timing system runs each race; Lapstream reads what it sends and follows along.
      </StepTitle>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(360px,1fr))] gap-3.5">
        {ARRIVALS.map(({ source, name, tag, about, icon, later }) => (
          <li key={source} className="flex">
            <PickCard
              across
              picture={
                <span className={cn("flex size-[52px] flex-none items-center justify-center rounded-[10px]", later ? "bg-card text-faint-foreground" : "bg-muted text-link")}>
                  <LineIcon d={icon} />
                </span>
              }
              name={name}
              tag={tag}
              about={about}
              later={later}
              onPick={() => onPick(source)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
