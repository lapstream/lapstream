import { useRef, useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { clearOf } from "@/lib/menuPlace";
import { whoIs } from "@/lib/raceChecks";
import { flownAt, sliderOf, stepped, thresholdNow } from "@/lib/thresholds";
import { cn } from "@/lib/utils";
import useDismiss from "../../hooks/useDismiss";
import PopMenu from "../PopMenu";
import { Button } from "../ui/button";

// Clear of the pilot's whole lane, where the new threshold is drawn against their peaks before it is sent.
const clearOfLane = (button, size, room) => clearOf(button.closest("[data-lane]").getBoundingClientRect(), button.getBoundingClientRect(), size, room);

// The number, with − and +, and a slider for smaller steps.
function Setter({ value, pending, step, own, onSet }) {
  return (
    <>
      <div className="flex items-center gap-2">
        <Button size="icon" aria-label="Lower" title="Lower" onClick={() => onSet(stepped(value, -1, step, own))}>
          −
        </Button>
        <output className={cn("flex-1 text-center font-mono text-2xl leading-none font-semibold", pending && "text-threshold-pending")}>{value}</output>
        <Button size="icon" aria-label="Raise" title="Raise" onClick={() => onSet(stepped(value, 1, step, own))}>
          +
        </Button>
      </div>
      <input type="range" aria-label="Threshold" {...sliderOf(value, step, own)} value={value} onChange={(event) => onSet(Number(event.target.value))} className="h-6 w-full cursor-pointer accent-primary" />
    </>
  );
}

// Which threshold this is, for a pilot called `name`.
function whichOne(name, { defaultThreshold, custom, on }) {
  if (custom === null) return "This is the default threshold.";
  if (on) return `This is ${name}'s custom threshold. The default is ${defaultThreshold}.`;
  return `This is the default. ${name}'s custom threshold, ${custom}, is off.`;
}

const inOrder = (values) => values.join(", then ");

// The panel of a race that can still be changed, or whose next can (`ended`).
function Editing({ name, own, step, flown, ended, pending, onPending, send, setOn, onClose }) {
  const now = thresholdNow(own);
  const { lowest, highest, custom, on } = own;
  if (lowest === highest) return <p>The default threshold isn&apos;t above the background, so it can&apos;t be changed for one pilot. Raise it on the Timing page, or measure the backgrounds again.</p>;
  const done = (act) => () => {
    act();
    onClose();
  };
  return (
    <>
      <Setter value={pending ?? now} pending={pending !== null} step={step} own={own} onSet={(value) => onPending(value === now ? null : value)} />
      <p className="text-muted-foreground">{pending === null ? whichOne(name, own) : `Not sent yet. It will be saved for ${name}, on every timer.`}</p>
      {ended && (
        <p className="text-faint-foreground">
          {flown.length > 0 && `This race was flown at ${inOrder(flown)}. `}A change now is for the next race or a re-run.
        </p>
      )}
      <div className="flex gap-2">
        <Button tone="primary" disabled={pending === null} onClick={done(() => send(pending))}>
          Send
        </Button>
        {custom !== null && !on ? (
          <Button onClick={done(() => setOn(true))}>Restore {custom}</Button>
        ) : (
          <Button disabled={!on} onClick={done(() => setOn(false))}>
            Reset
          </Button>
        )}
      </div>
    </>
  );
}

// A pilot's threshold (docs/design/race-control.md, "Custom thresholds"): one small icon in their lane, with a dot while a custom one
// is on, which opens a panel with everything about it. `lane` is theirs on `timer`, the timer worked on. In a race `live`
// the threshold can be changed, with the rest of the props, Timeline's useThresholds'; closing the panel forgets one not sent. A
// race read back only says what it was flown at.
export default function ThresholdMenu({ lane, timer, toneAtMs, live, ended, pending, onPending, send, setOn }) {
  const name = whoIs(lane.seat);
  const [open, setOpen] = useState(false);
  const holder = useRef(null);
  const button = useRef(null);
  const away = () => {
    setOpen(false);
    onPending(null);
  };
  const close = () => {
    away();
    button.current?.focus();
  };
  useDismiss(open, away, holder);
  const { automatic, step } = timer.levels.threshold;
  const { own } = lane;
  const flown = flownAt(lane.thresholds, toneAtMs);
  const latest = flown.at(-1) ?? "not known yet";
  const what = automatic ? `${latest}, set by the timer` : `${live ? thresholdNow(own) : latest}${own.on ? " (custom)" : ""}`;
  return (
    <span ref={holder} className="ml-auto inline-flex shrink-0 items-center gap-1.5">
      {automatic && <span className="text-[13px] text-faint-foreground">auto</span>}
      <button
        ref={button}
        type="button"
        aria-label={`${name}'s threshold, ${what}`}
        title={`${name}'s threshold, ${what}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="relative inline-flex size-[26px] items-center justify-center rounded-md text-muted-foreground ring-1 ring-faint-foreground/60 ring-inset hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground"
      >
        <SlidersHorizontal size={15} aria-hidden="true" />
        {own?.on && <span data-custom className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-link ring-2 ring-muted" />}
      </button>
      {open && (
        <PopMenu anchor={button} label={`${name}'s threshold`} place={clearOfLane} onClose={close} className="w-[min(310px,calc(100vw-16px))] gap-2.5 p-3.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 font-cond text-lg leading-tight font-semibold break-words">{name}&apos;s threshold</h3>
            <Button size="icon" aria-label="Close" title="Close" onClick={close}>
              <X size={15} aria-hidden="true" />
            </Button>
          </div>
          {automatic ? (
            <p>
              {timer.type} sets its own thresholds. {live && "To set them yourself, choose Manual on the Timing page."}
            </p>
          ) : live ? (
            <Editing name={name} own={own} step={step} flown={flown} ended={ended} pending={pending} onPending={onPending} send={send} setOn={setOn} onClose={close} />
          ) : (
            <p>
              This race was flown at {inOrder(flown)}. The default was {own.defaultThreshold}.
            </p>
          )}
        </PopMenu>
      )}
    </span>
  );
}
