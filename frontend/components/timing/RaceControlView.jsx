import { Fragment, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "../ui/button";
import { inputClass } from "../ui/input";
import { useSharedRaceData } from "../raceDataContext";
import useServerNow from "../../hooks/useServerNow";
import useRaceControlTimers from "../../hooks/useRaceControlTimers";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { TIMER_LOOKS, heardText } from "@/lib/timerHealth";
import { cn } from "@/lib/utils";
import { TIMER_TYPES, timerName } from "./timerTypes";
import { TimerArt, LineIcon } from "./TimingSteps";
import SourceHeading, { sourceState } from "./SourceHeading";
import TimerSetupPanel from "./TimerSetupPanel";
import PadsCheck from "./PadsCheck";

// The selected timer's settings, which its card's tab controls.
const PANEL_ID = "timer-settings";
const FLAG = "M5 21V4M5 4h12l-2 4 2 4H5";
const STOPPED = { dot: "bg-faint-foreground", text: "text-muted-foreground", greyed: false };

// A timer's status on its card (docs/design/timing-page.md, 16 and 19): stopped or paused from
// the source's `state`, or stopped by itself, as the pill's words come from hearing the timer; while
// running, its health from the race bar's feed (`health`, null until the feed has it) in the timer
// pill's words and colours at `now`, drawn greyed once not heard from. A quiet split timer is amber:
// red is for laps being lost (docs/design/split-timing.md, 6).
function statusOf({ state, stopped, isSplit, health, now }) {
  if (state === "stopped" || stopped) return { ...STOPPED, word: "Stopped" };
  if (state === "paused") return { ...STOPPED, word: "Paused" };
  if (!health) return { ...STOPPED, word: "Starting" };
  const look = TIMER_LOOKS[isSplit && health.level === "quiet" ? "slow" : health.level];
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
        <span className="px-3.5 pt-1 font-cond text-xl font-bold">{timerName(timer)}</span>
        <span className="px-3.5 text-[13px] text-faint-foreground">{timer.address ?? TIMER_TYPES[timer.type].tag}</span>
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

// What has to be stopped before the timers can be changed, `count` of them.
const stopFirst = (count) => (count > 1 ? "Stop all timers first" : "Stop race control first");

// What starts a timer that isn't running, with `count` of them: only a split timer stopped by itself is
// stopped while race control runs.
function startsWith(state, count) {
  if (state === "running") return "Start this timer";
  return count > 1 ? "Start all timers" : "Start race control";
}

// The card that ends the strip, which adds a split timer (`onAdd`). Off, saying `lockedBy`, until the
// timers are stopped.
function AddTimerCard({ lockedBy, onAdd }) {
  return (
    <div className="flex w-[250px] flex-none flex-col gap-1.5">
      <div className="h-[18px]" />
      <button
        type="button"
        disabled={lockedBy !== null}
        onClick={onAdd}
        className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[10px] px-5 py-4 text-center ring-1 ring-secondary ring-inset enabled:hover:ring-2 enabled:hover:ring-primary disabled:text-faint-foreground disabled:ring-muted"
      >
        <LineIcon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8" size={34} />
        <span className="text-base font-semibold">Add timer</span>
        <span className="text-[13px] leading-snug text-faint-foreground">{lockedBy ?? "Add one part of the way round the lap to time each sector."}</span>
      </button>
    </div>
  );
}

// The strip (docs/design/timing-page.md, 15 to 17): a card for each timer, left to right in its
// place on the course, behaving as tabs though it doesn't look like them, the arrow keys moving
// from card to card; then the Add timer card (`lockedBy` and `onAdd`). `at` is the selected card's index,
// `onSelect(idx)` selects one, and `statusAt(idx)` gives each card's status.
function TimerStrip({ timers, at, onSelect, statusAt, lockedBy, onAdd }) {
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
    <div className="bg-field">
      {timers.length > 1 && <p className="px-5 pt-3 text-[13px] text-faint-foreground">The lap runs from left to right, then back to the start/finish line.</p>}
      <div className="flex items-stretch gap-4 overflow-x-auto overflow-y-hidden px-5 pt-4 pb-[24px]">
        <div role="tablist" aria-label="Race control's timers" className="flex items-stretch gap-2.5">
          {timers.map((timer, idx) => (
            <Fragment key={timer.key}>
              {idx > 0 && <ArrowRight size={20} aria-hidden="true" className="mt-6 flex-none self-center text-faint-foreground" />}
              <TimerCard
                timer={timer}
                status={statusAt(idx)}
                selected={idx === at}
                tab={{ id: `timer-tab-${idx}`, ref: (node) => (tabs.current[idx] = node), onClick: () => onSelect(idx), onKeyDown: (e) => onKeyDown(e, idx) }}
              />
            </Fragment>
          ))}
        </div>
        <AddTimerCard lockedBy={lockedBy} onAdd={onAdd} />
      </div>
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

// Stops a split timer by itself or starts it again, whatever the race is doing (docs/design/split-timing.md,
// 8). `onStopped(keys)` is given the split timers then stopped.
function StopTimerButton({ timer, stopped, onStopped }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    try {
      onStopped(await api.put("/api/race-control/timers/stopped", { key: timer.key, stopped: !stopped }));
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button disabled={busy} onClick={toggle}>
      {stopped ? "Start this timer" : "Stop this timer"}
    </Button>
  );
}

// What can be done to the timer at `at` of `count` on the course: moved earlier or later, replaced or
// removed, each waiting until the timers are stopped (`lockedBy` says so).
function PlaceButtons({ at, count, lockedBy, onMove, onReplace, onRemove }) {
  const locked = lockedBy !== null;
  return (
    <>
      {locked && <span className="text-[13px] text-faint-foreground">{lockedBy}</span>}
      {count > 1 && (
        <>
          <Button tone="quiet" disabled={locked || at === 0} onClick={() => onMove(at - 1)}>
            Move earlier
          </Button>
          <Button tone="quiet" disabled={locked || at === count - 1} onClick={() => onMove(at + 1)}>
            Move later
          </Button>
        </>
      )}
      <Button tone="quiet" disabled={locked} onClick={onReplace}>
        Replace timer
      </Button>
      <Button tone="quiet" disabled={locked} onClick={onRemove}>
        Remove timer
      </Button>
    </>
  );
}

// The selected timer's settings (docs/design/timing-page.md, 18 and 19): its name and role, what can be done to it
// (`children`), the address of a timer found by one, which waits until the timers are stopped
// (`locked`), and the timer slot table, which waits until it is `running`.
function TimerPanel({ timer, tabId, isSplit, locked, running, toStart, measureMs, onSetup, onAddress, children }) {
  return (
    <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId} className="px-5 pt-[18px] pb-5">
      <div className="mb-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <h2 className="font-cond text-[22px] font-bold">{timerName(timer)}</h2>
        <span className="text-sm text-muted-foreground">
          {timer.role}
          {timer.address && ` · ${timer.address}`}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">{children}</span>
      </div>
      {TIMER_TYPES[timer.type].address && <AddressField key={timer.key} type={timer.type} address={timer.address ?? ""} locked={locked} onSave={onAddress} />}
      <TimerSetupPanel key={`${timer.key} ${running}`} timer={timer} measureMs={measureMs} running={running} toStart={toStart} isSplit={isSplit} onSetup={onSetup} />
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
// link opens its card; the one at `place` when none or another is named. Removing the last timer leaves
// nothing chosen, bringing back the two choices.
function RaceControlTimers({ settings, save, startAt, onChooseTimer }) {
  const { list, error, setSetup, setStopped } = useRaceControlTimers(settings.raceControlTimers);
  const [place, setPlace] = useState(startAt);
  const race = useSharedRaceData();
  const [params, setParams] = useSearchParams();
  const bar = race?.data?.normalized?.raceControl;
  const healths = bar ? [bar.timer, ...bar.splits] : [];
  const now = useServerNow(race?.serverNow ?? Date.now, healths.some((health) => !health.stopped && health.level !== "live"), 500);
  const state = sourceState(settings);
  const timers = list?.timers ?? [];
  const named = timers.findIndex((timer) => timer.key === params.get("timer"));
  const at = named === -1 ? Math.min(place, timers.length - 1) : named;
  const timer = timers[at];

  if (error) return <p className="px-5 py-4 text-sm text-destructive">Could not read race control&apos;s timers: {error}. Reload the page to try again.</p>;
  if (!timer) return <p className="px-5 py-4 text-sm text-muted-foreground">Reading race control&apos;s timers…</p>;
  const chosen = settings.raceControlTimers;
  const lockedBy = state === "stopped" ? null : stopFirst(timers.length);
  const healthOf = ({ key }) => healths.find((health) => health.key === key) ?? null;
  // The feed knows first when somebody else stops or starts one.
  const isStopped = (one) => healthOf(one)?.stopped ?? one.stopped;
  const select = (idx) => {
    setPlace(idx);
    setParams({ timer: timers[idx].key }, { replace: true });
  };
  const remove = () => {
    const rest = chosen.filter((_, idx) => idx !== at);
    save(rest.length ? { raceControlTimers: rest } : { source: "none", raceControlTimers: [] });
  };
  // The timer moved stays the one selected.
  const move = (to) => {
    select(at);
    const others = chosen.filter((_, idx) => idx !== at);
    save({ raceControlTimers: [...others.slice(0, to), chosen[at], ...others.slice(to)] });
  };
  // Its key changes with its address, so it is kept selected by its place.
  const setAddress = (address) => {
    setPlace(at);
    setParams({}, { replace: true });
    save({ raceControlTimers: chosen.map((entry, idx) => (idx === at ? { ...entry, address } : entry)) });
  };
  return (
    <>
      <TimerStrip
        timers={timers}
        at={at}
        onSelect={select}
        statusAt={(idx) => statusOf({ state, stopped: isStopped(timers[idx]), isSplit: idx > 0, health: healthOf(timers[idx]), now })}
        lockedBy={lockedBy}
        onAdd={() => onChooseTimer(timers.length)}
      />
      <TimerPanel
        timer={timer}
        tabId={`timer-tab-${at}`}
        isSplit={at > 0}
        locked={lockedBy !== null}
        running={state === "running" && !isStopped(timer)}
        toStart={startsWith(state, timers.length)}
        measureMs={list.measureMs}
        onSetup={(setup) => setSetup(timer.key, setup)}
        onAddress={setAddress}
      >
        <PlaceButtons at={at} count={timers.length} lockedBy={lockedBy} onMove={move} onReplace={() => onChooseTimer(at)} onRemove={remove} />
        {at > 0 && <StopTimerButton key={timer.key} timer={timer} stopped={isStopped(timer)} onStopped={setStopped} />}
      </TimerPanel>
    </>
  );
}

// The Timing page under race control (docs/design/timing-page.md, 15): the heading with its state
// and buttons, the strip of timers with the selected one's settings, and the pads check. The card at
// `startAt` is selected first, and Replace timer and Add timer open the timer picker for a place on the
// course (`onChooseTimer(place)`).
export default function RaceControlView({ settings, save, startAt, onChooseTimer }) {
  return (
    <>
      <SourceHeading title="Race control" tag="Lapstream's own timing" settings={settings} save={save} />
      <section aria-label="Race control's timers" className="mb-2 overflow-hidden rounded-lg bg-card">
        <RaceControlTimers settings={settings} save={save} startAt={startAt} onChooseTimer={onChooseTimer} />
      </section>
      <BeforeEachRace />
    </>
  );
}
