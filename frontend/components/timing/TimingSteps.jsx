import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { cn } from "@/lib/utils";
import { TIMER_TYPES } from "./timerTypes";
import { ARRIVALS } from "./arrivals";

// The steps of choosing how the races are timed (docs/design/timing-page.md, 1 to 5, 13, 14 and
// 22): views over the choice stored, not edits to it, so only a step's last pick saves anything.

// A timer's drawing, by `type`, filling its box. Greyed for a timer not heard from.
// Drawn beside its name, so it says nothing to a screen reader.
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

// Each step's title, which its breadcrumb repeats on the steps after it, `place` the timer's on the
// course (0 the start/finish line). The address step, the last, names its timer (NewTimer).
const STEP_TITLES = {
  choose: () => "How are the races timed?",
  timer: (place) => (place === 0 ? "Which timer is on the start/finish line?" : `Which timer is at split ${place}?`),
  arrival: () => "How do its races reach Lapstream?",
};
export const stepTitle = (step, place) => STEP_TITLES[step](place);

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

// "Coming later", on a card not offered yet.
function ComingLater() {
  return <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-xs font-semibold text-muted-foreground">Coming later</span>;
}

// One of a step's cards: `picture` above or beside, its `name`, a few words (`tag`) and a line on
// what it is (`about`), or "Coming later" in place of the words when `later`. A button choosing it
// (`onPick`), or, when `later`, greyed and not one.
function PickCard({ picture, name, tag, about, later, onPick, across = false }) {
  const body = (
    <>
      {picture}
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2">
          <strong className="font-cond text-[21px] font-bold">{name}</strong>
          {later ? <ComingLater /> : tag && <span className="text-[13px] text-faint-foreground">{tag}</span>}
        </span>
        <span className={cn("mt-1 block text-sm leading-snug", !later && "text-muted-foreground")}>{about}</span>
      </span>
    </>
  );
  const frame = cn("flex flex-1 gap-4 rounded-[10px] p-[18px] text-left", across ? "items-start" : "flex-col");
  if (later) {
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
// or `onPick("other")`), under the breadcrumbs (`trail`), with `children` after the two.
export function HowTimed({ onPick, trail, children }) {
  return (
    <section className="px-2 pt-6 pb-4">
      <StepTitle title={stepTitle("choose")} trail={trail}>
        Choose how this event&apos;s races are timed. Each event keeps its own choice, and you can come back and change it whenever the timing is stopped.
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
      {children}
    </section>
  );
}

// Which timer is at `place`: your timers (`children`, null for none yet), then each of the `types` of new one, by its
// drawing (`onPick(type)`).
export function TimerPicker({ place, types, onPick, trail, children }) {
  return (
    <section className="px-2 pt-6 pb-4">
      <StepTitle title={stepTitle("timer", place)} trail={trail}>
        {place === 0
          ? "Lap times, positions and results all come from this timer, so if you have more than one, put your best one here. You can add the others afterwards."
          : "A split timer stands part of the way round the lap, and divides it into sectors. It can be a different type from your other timers."}
      </StepTitle>
      {children && (
        <>
          <h2 className="mb-2.5 font-cond text-[22px] font-bold">Your timers</h2>
          {children}
          <h2 className="mt-6 mb-2.5 font-cond text-[22px] font-bold">A new timer</h2>
        </>
      )}
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-3.5">
        {types.map((type) => [type, TIMER_TYPES[type]]).map(([type, { name, tag, about }]) => (
          <li key={type} className="flex">
            <PickCard
              picture={
                <span className="block h-32 rounded-lg bg-field p-2">
                  <TimerArt type={type} />
                </span>
              }
              name={name}
              tag={tag}
              about={about}
              onPick={() => onPick(type)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

// "Where is the LapRF?", or another new timer of `type`, found by its address (TIMER_TYPES'
// `address`): its name and address (`onDone({ address, name })`), which complete the choice. `address` is the one
// to start with, or undefined for its type's own. `nextName` is what it is called unless a name is typed, when `name` isn't
// given, and `givesId` whether that gives way to the timer's own ID.
export function NewTimer({ type, address: had, nextName, givesId, onDone, trail }) {
  const step = TIMER_TYPES[type].address;
  const [name, setName] = useState(nextName);
  const [address, setAddress] = useState(had ?? step.starting);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const typed = name.trim();
    await onDone({ address: address.trim(), ...(typed && typed !== nextName && { name: typed }) });
    setBusy(false);
  };
  return (
    <section className="px-2 pt-6 pb-4">
      <StepTitle title={`Where is the ${step.called}?`} trail={trail}>
        {step.line} You can use the same timer at your other events, by its name.
      </StepTitle>
      <form onSubmit={submit} className="flex max-w-[720px] flex-wrap items-start gap-6 rounded-[10px] bg-card p-5">
        <span className="block h-24 w-40 rounded-lg bg-field p-2">
          <TimerArt type={type} />
        </span>
        <div className="min-w-[260px] flex-1 space-y-2 text-sm">
          <label htmlFor="timer-step-name" className="font-medium">
            Its name
          </label>
          <input id="timer-step-name" type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
          <p className="pb-2 text-xs text-faint-foreground">
            {givesId
              ? "If you leave this as it is, the timer's own ID will be used as its name when it first connects."
              : "Use a name you'll recognise, such as whose timer it is. You can change it at any time."}
          </p>
          <label htmlFor="timer-step-address" className="font-medium">
            Its address
          </label>
          <input id="timer-step-address" type="text" placeholder={step.example} value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
          <p className="text-xs text-faint-foreground">
            {step.where}
            {step.guide && (
              <>
                {" "}
                See{" "}
                <a href={step.guide.href} target="_blank" rel="noreferrer" className="text-link underline-offset-2 hover:underline">
                  {step.guide.text}
                </a>
                .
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
      <StepTitle title={stepTitle("arrival")} trail={trail}>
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
