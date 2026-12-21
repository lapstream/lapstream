import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { useSharedRaceData } from "../raceDataContext";
import useServerNow from "../../hooks/useServerNow";
import useRaceControlTimers from "../../hooks/useRaceControlTimers";
import { TIMER_LOOKS, heardText } from "@/lib/timerHealth";
import { cn } from "@/lib/utils";
import { TIMER_TYPES } from "./timerTypes";
import { TimerArt, LineIcon } from "./TimingSteps";
import SourceHeading, { sourceState } from "./SourceHeading";
import TimerSetupPanel from "./TimerSetupPanel";
import PadsCheck from "./PadsCheck";

// The selected timer's settings, which its card's tab controls.
const PANEL_ID = "timer-settings";
const FLAG = "M5 21V4M5 4h12l-2 4 2 4H5";
const STOPPED = { dot: "bg-faint-foreground", text: "text-muted-foreground", greyed: false };

// A timer's status on its card (docs/design/timing-page.md, 16 and 19): stopped or paused from
// the source's `state`, as the pill's words come from hearing the timer; while running, its health
// from the race bar's feed (`health`, null until the feed has it) in the timer pill's words and
// colours at `now`, drawn greyed once not heard from.
function statusOf(state, health, now) {
  if (state === "stopped") return { ...STOPPED, word: "Stopped" };
  if (state === "paused") return { ...STOPPED, word: "Paused" };
  if (!health) return { ...STOPPED, word: "Starting" };
  const look = TIMER_LOOKS[health.level];
  return { dot: look.dot, text: look.text, greyed: health.level === "quiet", word: heardText(health, now) };
}

// A dot for each of a setup's timer slots: filled in use, hollow set aside.
function TimerSlotDots({ timerSlots }) {
  const inUse = timerSlots.filter((timerSlot) => timerSlot.inUse).length;
  return (
    <span title={`${timerSlots.length} timer slots, ${inUse} in use`} className="inline-flex gap-[3px]">
      {timerSlots.map((timerSlot, idx) => (
        <span key={idx} className={cn("size-[7px] rounded-full", timerSlot.inUse ? "bg-muted-foreground" : "ring-1 ring-faint-foreground ring-inset")} />
      ))}
    </span>
  );
}

// One timer's card in the strip, a tab (`tab` its props): its role above it, its drawing, name and
// address, its `status` (statusOf) and its timer slots. The selected card has the full ring in the
// selected colour, and the notch under it, which overhangs the strip's foot to point at the
// settings below, so it moves with the card however the strip wraps or scrolls.
function TimerCard({ timer, status, selected, tab }) {
  const { name, tag } = TIMER_TYPES[timer.type];
  return (
    <div className="relative flex w-[250px] flex-none flex-col gap-1.5">
      <div className="flex h-[18px] items-center gap-1.5 text-xs font-bold tracking-[0.08em] uppercase">
        {timer.role === "Start/finish line" && <LineIcon d={FLAG} size={14} />}
        {timer.role}
      </div>
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        aria-controls={PANEL_ID}
        tabIndex={selected ? 0 : -1}
        {...tab}
        className={cn("flex flex-1 flex-col overflow-hidden rounded-[10px] bg-card text-left", selected ? "ring-2 ring-selected ring-inset" : "ring-1 ring-secondary ring-inset hover:ring-2 hover:ring-primary")}
      >
        <span className="block h-36 px-2.5 pt-2">
          <TimerArt type={timer.type} greyed={status.greyed} />
        </span>
        <span className="px-3.5 pt-1 font-cond text-xl font-bold">{name}</span>
        <span className="px-3.5 text-[13px] text-faint-foreground">{timer.address ?? tag}</span>
        <span className="flex items-center justify-between gap-2 px-3.5 pt-1.5 pb-3.5">
          <span className={cn("inline-flex items-center gap-1.5 text-[13px]", status.text)}>
            <span className={cn("size-2 flex-none rounded-full", status.dot)} aria-hidden="true" />
            {status.word}
          </span>
          <TimerSlotDots timerSlots={timer.setup.timerSlots} />
        </span>
      </button>
      {selected && <span aria-hidden="true" className="absolute top-full left-1/2 mt-[13px] -translate-x-1/2 border-x-[11px] border-b-[11px] border-x-transparent border-b-card" />}
    </div>
  );
}

// The card that ends the strip, off until race control runs on more than one timer.
function AddTimerCard() {
  return (
    <div className="flex w-[250px] flex-none flex-col gap-1.5">
      <div className="h-[18px]" />
      <div aria-disabled="true" className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[10px] px-5 py-4 text-center text-faint-foreground ring-1 ring-muted ring-inset">
        <LineIcon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8" size={34} />
        <div className="text-base font-semibold">Add timer</div>
        <div className="text-[13px] leading-snug">Additional timers are used for split timing, speed traps or pit stops. Race control runs on one for now.</div>
      </div>
    </div>
  );
}

// The strip (docs/design/timing-page.md, 15 to 17): a card for each timer, left to right in its
// place on the course, behaving as tabs though it doesn't look like them, the arrow keys moving
// from card to card; then the Add timer card. `at` is the selected card's index, `onSelect(idx)`
// selects one, and `statusAt(idx)` gives each card's status.
function TimerStrip({ timers, at, onSelect, statusAt }) {
  const tabs = useRef([]);
  const onKeyDown = (e, idx) => {
    const to = { ArrowRight: idx + 1, ArrowLeft: idx - 1, Home: 0, End: timers.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + timers.length) % timers.length;
    onSelect(next);
    tabs.current[next]?.focus();
  };
  // Its bottom padding fits the selected card's notch (13px + 11px), which a box scrolling
  // sideways can't let overflow: it would scroll up and down too.
  return (
    <div className="flex items-stretch gap-4 overflow-x-auto overflow-y-hidden bg-field px-5 pt-4 pb-[24px]">
      <div role="tablist" aria-label="Race control's timers" className="flex items-stretch gap-4">
        {timers.map((timer, idx) => (
          <TimerCard
            key={timer.key}
            timer={timer}
            status={statusAt(idx)}
            selected={idx === at}
            tab={{ id: `timer-tab-${idx}`, ref: (node) => (tabs.current[idx] = node), onClick: () => onSelect(idx), onKeyDown: (e) => onKeyDown(e, idx) }}
          />
        ))}
      </div>
      <AddTimerCard />
    </div>
  );
}

// The address of a timer of `type` found by its address, saved (`onSave(address)`) as it loses
// focus or on Enter when changed. A new address is a new timer to its setup, as setups are kept
// by address.
function AddressField({ type, address: saved, locked, onSave }) {
  const [address, setAddress] = useState(saved);
  const commit = () => address.trim() && address.trim() !== saved && onSave(address.trim());
  return (
    <div className="mb-4 max-w-[420px] space-y-1 text-sm">
      <label htmlFor="timer-address" className="font-medium">
        Its address
      </label>
      <input
        id="timer-address"
        type="text"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        disabled={locked}
        className={inputClass}
      />
      <p className="text-xs text-faint-foreground">{TIMER_TYPES[type].address.inCard} The timer&apos;s setup is saved with its address, so changing the address starts a fresh setup.</p>
    </div>
  );
}

// The selected timer's settings (docs/design/timing-page.md, 18 and 19): its name and role, Replace
// timer and Remove timer, the address of a timer found by one, and the timer slot table. Changing the timer waits
// until race control is stopped (`locked` while it runs or is paused).
function TimerPanel({ timer, tabId, locked, running, measureMs, onSetup, onReplace, onRemove, onAddress }) {
  return (
    <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId} className="px-5 pt-[18px] pb-5">
      <div className="mb-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <h2 className="font-cond text-[22px] font-bold">{TIMER_TYPES[timer.type].name}</h2>
        <span className="text-sm text-muted-foreground">
          {timer.role}
          {timer.address && ` · ${timer.address}`}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {locked && <span className="text-[13px] text-faint-foreground">Stop race control first</span>}
          <Button tone="quiet" disabled={locked} onClick={onReplace}>
            Replace timer
          </Button>
          <Button tone="quiet" disabled={locked} onClick={onRemove}>
            Remove timer
          </Button>
        </span>
      </div>
      {TIMER_TYPES[timer.type].address && <AddressField key={timer.key} type={timer.type} address={timer.address ?? ""} locked={locked} onSave={onAddress} />}
      <TimerSetupPanel key={`${timer.key} ${running}`} timer={timer} measureMs={measureMs} running={running} onSetup={onSetup} />
    </div>
  );
}

// The pads check, the active event's, in a card of its own.
function BeforeEachRace() {
  return (
    <section aria-labelledby="before-each-race" className="mb-2 rounded-lg bg-card px-5 py-4">
      <h2 id="before-each-race" className="mb-2.5 font-cond text-xl font-bold">
        Before each race
      </h2>
      <PadsCheck />
    </section>
  );
}

// Race control's timers, as the server lists them: the strip, with the selected timer's settings
// below. The selected timer is named in the URL (`/timing?timer=<its key>`), so the timer pill's
// link opens its card; the first when none or another is named. Removing the last timer leaves
// nothing chosen, bringing back the two choices.
function RaceControlTimers({ settings, save, onReplace }) {
  const { list, error, setSetup } = useRaceControlTimers(settings.raceControlTimers);
  const race = useSharedRaceData();
  const [params, setParams] = useSearchParams();
  const health = race?.data?.normalized?.raceControl?.timer ?? null;
  const now = useServerNow(race?.serverNow ?? Date.now, Boolean(health) && health.level !== "live", 500);
  const state = sourceState(settings);
  const timers = list?.timers ?? [];
  const at = Math.max(0, timers.findIndex((timer) => timer.key === params.get("timer")));
  const timer = timers[at];

  if (error) return <p className="px-5 py-4 text-sm text-destructive">Could not read race control&apos;s timers: {error}. Reload the page to try again.</p>;
  if (!timer) return <p className="px-5 py-4 text-sm text-muted-foreground">Reading race control&apos;s timers…</p>;
  const remove = () => {
    const rest = settings.raceControlTimers.filter((_, idx) => idx !== at);
    save(rest.length ? { raceControlTimers: rest } : { source: "none", raceControlTimers: [] });
  };
  const setAddress = (address) => save({ raceControlTimers: settings.raceControlTimers.map((entry, idx) => (idx === at ? { ...entry, address } : entry)) });
  return (
    <>
      <TimerStrip
        timers={timers}
        at={at}
        onSelect={(idx) => setParams({ timer: timers[idx].key }, { replace: true })}
        statusAt={(idx) => statusOf(state, health?.key === timers[idx].key ? health : null, now)}
      />
      <TimerPanel
        timer={timer}
        tabId={`timer-tab-${at}`}
        locked={state !== "stopped"}
        running={state === "running"}
        measureMs={list.measureMs}
        onSetup={(setup) => setSetup(timer.key, setup)}
        onReplace={onReplace}
        onRemove={remove}
        onAddress={setAddress}
      />
    </>
  );
}

// The Timing page under race control (docs/design/timing-page.md, 15): the heading with its state
// and buttons, the strip of timers with the selected one's settings, and the pads check. Replace
// timer opens the timer picker (`onReplace`).
export default function RaceControlView({ settings, save, onReplace }) {
  return (
    <>
      <SourceHeading title="Race control" tag="Lapstream's own timing" settings={settings} save={save} />
      <section aria-label="Race control's timers" className="mb-2 overflow-hidden rounded-lg bg-card">
        <RaceControlTimers settings={settings} save={save} onReplace={onReplace} />
      </section>
      <BeforeEachRace />
    </>
  );
}
