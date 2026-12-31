import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Plus } from "lucide-react";
import { Button } from "../ui/button";
import { useSharedRaceData } from "../raceDataContext";
import useServerNow from "../../hooks/useServerNow";
import useRaceControlTimers from "../../hooks/useRaceControlTimers";
import useTimerProfiles from "../../hooks/useTimerProfiles";
import { useToast } from "../Toast";
import { api } from "@/lib/api";
import { movedAlong, placesOf, timersAt, timersWith } from "@/lib/coursePlaces";
import { driftText, heardText, timerLook } from "@/lib/timerHealth";
import { cn } from "@/lib/utils";
import { TIMER_TYPES } from "./timerTypes";
import { TimerArt, LineIcon } from "./TimingSteps";
import SourceBar, { SURFACE, sourceState } from "./SourceBar";
import NameAndAddress from "./NameAndAddress";
import TimerSetupPanel from "./TimerSetupPanel";
import PadsCheck from "./PadsCheck";
import CustomThresholds from "./CustomThresholds";
import ProfilePicker from "./ProfilePicker";

// The selected timer's settings, which its row's tab controls.
const PANEL_ID = "timer-settings";
const FLAG = "M5 21V4M5 4h12l-2 4 2 4H5";
const STOPPED = { dot: "bg-faint-foreground", text: "text-muted-foreground", greyed: false };

// A timer's status in the list (docs/design/timing-page.md, 16 and 19): stopped or paused from
// the source's `state`, or stopped by itself, as the pill's words come from hearing the timer; while
// running, its health from the race bar's feed (`health`, null until the feed has it) in the timer
// pill's words and colours at `now`, drawn greyed once not heard from, unless another timer has answered in its place, or its
// backgrounds need measuring again (`measureAgain`).
function statusOf({ state, stopped, isSplit, health, measureAgain, now }) {
  if (state === "stopped" || stopped) return { ...STOPPED, word: "Stopped" };
  if (state === "paused") return { ...STOPPED, word: "Paused" };
  if (!health) return { ...STOPPED, word: "Starting" };
  if (health.other && health.level === "live") return { dot: "bg-warn", text: "text-warn", greyed: false, word: "A different timer" };
  if (measureAgain && health.level === "live") return { dot: "bg-warn", text: "text-warn", greyed: false, word: "Measure again" };
  const look = timerLook(health, isSplit);
  return { dot: look.dot, text: look.text, greyed: health.level === "quiet", word: heardText(health, now) };
}

// One timer's row in the list, a tab (`tab` its props): its drawing, its role, with `point`, which of the track
// map's timing points it stands at, in words, if there is a map; its name, and its `status`
// (statusOf). The selected one takes the colour of the settings beside it, and so opens into them.
function TimerRow({ timer, point, status, selected, tab }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={PANEL_ID}
      tabIndex={selected ? 0 : -1}
      {...tab}
      className={cn("flex w-full items-center gap-3 border-l-3 py-2 pr-4 pl-[11px] text-left", selected ? "border-selected bg-card" : "border-transparent hover:bg-muted/50")}
    >
      <span className="h-[62px] w-[92px] flex-none">
        <TimerArt type={timer.type} greyed={status.greyed} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-1 text-[13px] leading-snug text-muted-foreground">
          {timer.role === "Start/finish line" && <LineIcon d={FLAG} size={14} />}
          {timer.role}
          {point && <span className="text-faint-foreground">· {point}</span>}
        </span>
        <span className="font-cond text-lg leading-snug font-bold break-words">{timer.name}</span>
        <span className={cn("flex items-center gap-1.5 text-[13px] leading-snug", status.text)}>
          <span className={cn("size-2 flex-none rounded-full", status.dot)} aria-hidden="true" />
          {status.word}
        </span>
      </span>
    </button>
  );
}

// What has to be stopped before the timers can be changed, `count` of them.
const whatToStop = (count) => (count > 1 ? "Stop all timers" : "Stop the timer");

// What starts a timer that isn't running, with `count` of them: only a split timer stopped by itself is
// stopped while race control runs.
function startsWith(state, count) {
  if (state === "running") return "Start this timer";
  return count > 1 ? "Start all timers" : "Start the timer";
}

// A timing point of the track map with no timer at it, `number` in course order, whose row adds one there
// (`onAdd`). Off, with `lockedBy` saying what to stop first, until the timers are stopped.
function EmptyPointRow({ number, lockedBy, onAdd }) {
  return (
    <button
      type="button"
      aria-label={`Add a timer at timing point ${number}`}
      disabled={lockedBy !== null}
      onClick={onAdd}
      className="group flex w-full items-center gap-3 py-2 pr-4 pl-4 text-left enabled:hover:bg-muted/50"
    >
      <span className="flex w-[92px] flex-none justify-center">
        <span className="flex size-8 items-center justify-center rounded-md bg-button group-disabled:bg-button-off group-disabled:text-faint-foreground">
          <Plus size={16} aria-hidden="true" />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-[13px] leading-snug text-faint-foreground">
        <span className="font-cond text-lg leading-snug font-bold text-muted-foreground">Point {number}</span>
        {lockedBy ? `${lockedBy} to add a timer here` : "Add a timer here"}
      </span>
    </button>
  );
}

// A split timer's timing point in words, on a course whose map is drawn (`mapped`).
const pointInWords = ({ timer, number }, mapped) => (!mapped || timer === 0 ? null : number === null ? "no timing point" : `Point ${number}`);

// The list down the left (docs/design/timing-page.md, 15 to 17): a row for each of the `places` on the course
// (coursePlaces.js), in lap order. The timers' behave as tabs, the up and down arrow keys moving from one to the
// next; a timing point with no timer adds one there; then Add timer (`onAdd(place)`, the place's index, or null
// for none in particular), off while `lockedBy` says what to stop. `at` is the selected timer's index,
// `onSelect(idx)` selects one, and `statusAt(idx)` gives each row's status. `mapped` is whether the track map is
// drawn, and `children` go at the foot.
function TimerList({ timers, places, mapped, at, onSelect, statusAt, lockedBy, onAdd, children }) {
  const tabs = useRef([]);
  const onKeyDown = (e, idx) => {
    const to = { ArrowDown: idx + 1, ArrowUp: idx - 1, Home: 0, End: timers.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + timers.length) % timers.length;
    onSelect(next);
    tabs.current[next]?.focus();
  };
  return (
    <div className="bg-field pt-3">
      <h2 className="px-4 font-cond text-base font-bold">Timers</h2>
      {places.length > 1 && <p className="px-4 text-[13px] text-faint-foreground">In the order the drones pass them.</p>}
      <div role="tablist" aria-label="Race control's timers" aria-orientation="vertical" className="mt-1.5">
        {places.map((place, placeIdx) => {
          const idx = place.timer;
          if (idx === null) return <EmptyPointRow key={`point ${place.timingPoint}`} number={place.number} lockedBy={lockedBy} onAdd={() => onAdd(placeIdx)} />;
          return (
            <TimerRow
              key={timers[idx].key}
              timer={timers[idx]}
              point={pointInWords(place, mapped)}
              status={statusAt(idx)}
              selected={idx === at}
              tab={{ id: `timer-tab-${idx}`, ref: (node) => (tabs.current[idx] = node), onClick: () => onSelect(idx), onKeyDown: (e) => onKeyDown(e, idx) }}
            />
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-4 pt-2.5 pb-4">
        <Button disabled={lockedBy !== null} onClick={() => onAdd(null)}>
          Add timer
        </Button>
        {lockedBy && <span className="text-[13px] text-faint-foreground">{lockedBy} to add another</span>}
      </div>
      {children}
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
    <Button tone={stopped ? "primary" : "danger"} disabled={busy} onClick={toggle}>
      {stopped ? "Start this timer" : "Stop this timer"}
    </Button>
  );
}

// Says which split timers have no timing point on the track map of event `eventId`, when it is drawn.
function PointsShort({ timers, places, mapped, eventId }) {
  const without = places.filter(({ timer, number }) => timer > 0 && number === null).map(({ timer }) => timers[timer].role);
  if (!mapped || !without.length) return null;
  const one = without.length === 1;
  return (
    <p className="border-t border-secondary px-4 py-3 text-[13px] text-warn">
      {new Intl.ListFormat("en-GB").format(without)} {one ? "has" : "have"} no timing point on the track map. {one ? "Its" : "Their"} sector times still count, but the dots on the map won&apos;t be corrected as pilots pass it.{" "}
      <Link to={`/track/${eventId}`} className="text-link underline-offset-2 hover:underline">
        Add one on the track map
      </Link>
    </p>
  );
}

// What can be done to a timer on the course: moved earlier or later, where `canMove` ({ earlier, later })
// says it can be, replaced or removed, each waiting until the timers are stopped (`lockedBy` says what to stop).
function PlaceButtons({ canMove, lockedBy, onMove, onReplace, onRemove }) {
  const locked = lockedBy !== null;
  const movable = canMove.earlier || canMove.later;
  return (
    <>
      {lockedBy && (
        <span className="text-[13px] text-faint-foreground">
          {lockedBy} to {movable ? "move, replace or remove" : "replace or remove"} it
        </span>
      )}
      {movable && (
        <>
          <Button disabled={locked || !canMove.earlier} onClick={() => onMove(-1)}>
            Move earlier
          </Button>
          <Button disabled={locked || !canMove.later} onClick={() => onMove(1)}>
            Move later
          </Button>
        </>
      )}
      <Button disabled={locked} onClick={onReplace}>
        Replace timer
      </Button>
      <Button tone="danger" disabled={locked} onClick={onRemove}>
        Remove timer
      </Button>
    </>
  );
}

// A timer's firmware and how its clock keeps time, for looking into a fault. Nothing until it has said.
function TimerFacts({ health }) {
  const facts = [health.firmware && `Firmware ${health.firmware}.`, driftText(health.clockDrift)].filter(Boolean);
  return facts.length ? <p className="-mt-2 mb-3.5 text-[13px] text-faint-foreground">{facts.join(" ")}</p> : null;
}

// Says that the timer answering isn't `timer`, and which it is, if it is one of yours (`other`, from the feed). Nothing is
// changed: which timer is meant is the user's to say.
function DifferentTimer({ timer, other }) {
  const called = other.name ?? `another ${TIMER_TYPES[timer.type].name}, with the ID ${other.reportedId}`;
  return (
    <p className="mb-3.5 max-w-[900px] rounded-md bg-warn/12 px-3 py-2.5 text-sm">
      <strong>This isn&apos;t {timer.name}.</strong> The timer at {timer.address} is {called}. Plug {timer.name} back in, or, to use {other.name ?? "the other one"} here, stop the timers and click Replace timer.
    </p>
  );
}

// Says that the gain isn't the one the backgrounds were measured at, which moves them.
function MeasureAgain() {
  return <p className="mb-3.5 max-w-[900px] rounded-md bg-warn/12 px-3 py-2.5 text-sm">The gain has changed, which changes the backgrounds. Switch off every drone and measure them again.</p>;
}

// The selected timer's settings (docs/design/timing-page.md, 18 and 19): its name and type, what can be done to it
// (`children`), what it says of itself while it runs (`health`, from the race bar's feed), the name and address of one of your timers, the address waiting until the timers are stopped
// (`locked`), and the timer slot table (`setup`, TimerSetupPanel's own props), which waits until it is `running`,
// its levels those of the profile `levelsFrom`.
function TimerPanel({ timer, health, tabId, locked, running, onNamed, levelsFrom, setup, children }) {
  return (
    <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId} className="min-w-0 px-5 pt-3.5 pb-5 lg:col-start-2 lg:row-span-2 lg:row-start-1">
      <div className="mb-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <h2 className="font-cond text-[22px] font-bold break-words">{timer.name}</h2>
        {timer.id !== null && <span className="text-sm text-muted-foreground">{TIMER_TYPES[timer.type].name}</span>}
        <span className="ml-auto flex flex-wrap items-center gap-2">{children}</span>
      </div>
      {running && health?.other && <DifferentTimer timer={timer} other={health.other} />}
      {running && timer.measureAgain && <MeasureAgain />}
      {running && health && <TimerFacts health={health} />}
      {timer.id !== null && <NameAndAddress key={timer.key} timer={timer} locked={locked} onChange={onNamed} />}
      <TimerSetupPanel key={`${timer.key} ${running} ${levelsFrom}`} timer={timer} running={running} {...setup} />
    </div>
  );
}

// What is the same for every timer, under them: the custom thresholds in the event's `profile`, and the active event's pads check.
function ForEveryTimer({ profile }) {
  return (
    <div className="bg-field lg:col-start-1 lg:row-start-2">
      <UnderTimers title="Custom thresholds">
        <CustomThresholds key={profile?.id} />
      </UnderTimers>
      <UnderTimers title="Before each race">
        <PadsCheck />
      </UnderTimers>
    </div>
  );
}

function UnderTimers({ title, children }) {
  return (
    <section aria-label={title} className="border-t border-secondary px-4 pt-3 pb-4">
      <h2 className="mb-1.5 font-cond text-base font-bold">{title}</h2>
      {children}
    </section>
  );
}

// The changes to which timers are where on the course: `places` (coursePlaces.js), and `chosen`, the settings'
// list of the timers in them. Each takes a timer's index, but `add` a place's, or null for the first timing
// point with no timer, or after them all.
function courseEdits({ places, chosen, save, onChooseTimer }) {
  const placeOf = (timer) => places.findIndex((place) => place.timer === timer);
  const choose = (place, to, replacing) => onChooseTimer({ place, replacing, timersWith: (entry) => timersWith(places, chosen, to, entry) });
  return {
    canMove: (timer) => ({ earlier: movedAlong(places, placeOf(timer), -1) !== null, later: movedAlong(places, placeOf(timer), 1) !== null }),
    move: (timer, step) => save({ raceControlTimers: timersAt(movedAlong(places, placeOf(timer), step), chosen) }),
    replace: (timer) => choose(timer, placeOf(timer), timer),
    // Removing the last leaves nothing chosen.
    remove(timer) {
      const rest = timersAt(places.map((place) => (place.timer === timer ? { ...place, timer: null } : place)), chosen);
      const { name } = chosen[timer];
      save(rest.length ? { raceControlTimers: rest } : { source: "none", raceControlTimers: [] }, name && `${name} is no longer at this event. It's still in your list of timers.`);
    },
    add(place) {
      const to = place ?? places.findIndex(({ timer }) => timer === null);
      if (to === -1) return choose(chosen.length, null, null);
      choose(places.slice(0, to).filter(({ timer }) => timer !== null).length, to, null);
    },
  };
}

// Each of race control's timers as the race bar's feed has it (`healthOf(timer)`, null until it does), and
// the server's time, which ticks while one isn't live.
function useTimerHealths() {
  const race = useSharedRaceData();
  const bar = race?.data?.normalized?.raceControl;
  const healths = bar ? [bar.timer, ...bar.splits] : [];
  const now = useServerNow(race?.serverNow ?? Date.now, healths.some((health) => !health.stopped && health.level !== "live"), 500);
  return { healthOf: ({ key }) => healths.find((health) => health.key === key) ?? null, now };
}

// What to stop before the timers can be changed, or null: and, saying nothing, for the moment
// between a change saved to them and the server listing them again.
function lockOn(settings, timers) {
  if (sourceState(settings) !== "stopped") return whatToStop(timers.length);
  return timers.length === settings.raceControlTimers.length ? null : "";
}

// Reads the settings again (`reload`) when the feed calls one of the `timers` something else, as one named on another
// page is, or one that has just said its own ID, which is said here when it becomes its name.
function useNamesFromFeed(timers, healthOf, reload) {
  const toast = useToast();
  const renamed = timers.some((timer) => healthOf(timer) && healthOf(timer).name !== timer.name);
  useEffect(() => {
    if (renamed) reload();
  }, [renamed, reload]);
  const before = useRef([]);
  useEffect(() => {
    timers.forEach(({ id, name, reportedId }) => {
      const was = before.current.find((timer) => timer.id === id);
      if (was?.willTakeId && name === reportedId) toast(`${was.name} has connected, and is now called ${name}, its own ID.`, "success");
    });
    before.current = timers;
  }, [timers, toast]);
}

// Nothing read yet, as one list, so that what depends on it doesn't change.
const NO_TIMERS = [];

// Race control's timers, as the server lists them: the list, and the selected timer's settings. The selected timer is named in the URL (`/timing?timer=<its key>`), so the timer pill's
// link opens its settings; the one at `place` when none or another is named. Removing the last timer leaves
// nothing chosen, bringing back the two choices. `profile` is the one the levels are saved in, and `onDirty(dirty)` says whether
// any typed isn't saved.
function RaceControlTimers({ settings, save, reload, startAt, onChooseTimer, profile, onDirty }) {
  const track = useSharedRaceData()?.data?.normalized?.event?.track;
  const { list, error, setSetup, setStopped } = useRaceControlTimers(settings.raceControlTimers, settings.raceControlProfile, track);
  const [place, setPlace] = useState(startAt);
  const [params, setParams] = useSearchParams();
  const { healthOf, now } = useTimerHealths();
  const state = sourceState(settings);
  const timers = list?.timers ?? NO_TIMERS;
  useNamesFromFeed(timers, healthOf, reload);
  const named = timers.findIndex((timer) => timer.key === params.get("timer"));
  const at = named === -1 ? Math.min(place, timers.length - 1) : named;
  const timer = timers[at];

  if (error) return <p className="bg-field px-4 py-3 text-sm text-destructive">Could not read race control&apos;s timers: {error}. Reload the page to try again.</p>;
  if (!timer) return <p className="bg-field px-4 py-3 text-sm text-muted-foreground">Reading race control&apos;s timers…</p>;
  const chosen = settings.raceControlTimers;
  const mapped = Boolean(list.timingPoints);
  const places = placesOf(timers, list.timingPoints);
  const lockedBy = lockOn(settings, timers);
  // The feed knows first when somebody else stops or starts one.
  const isStopped = (one) => healthOf(one)?.stopped ?? one.stopped;
  const select = (idx) => {
    setPlace(idx);
    setParams({ timer: timers[idx].key }, { replace: true });
  };
  const edits = courseEdits({ places, chosen, save, onChooseTimer });
  return (
    <>
      <TimerList
        timers={timers}
        places={places}
        mapped={mapped}
        at={at}
        onSelect={select}
        statusAt={(idx) => statusOf({ state, stopped: isStopped(timers[idx]), isSplit: idx > 0, health: healthOf(timers[idx]), measureAgain: timers[idx].measureAgain, now })}
        lockedBy={lockedBy}
        onAdd={edits.add}
      >
        <PointsShort timers={timers} places={places} mapped={mapped} eventId={settings.eventId} />
      </TimerList>
      <TimerPanel
        timer={timer}
        health={healthOf(timer)}
        tabId={`timer-tab-${at}`}
        locked={lockedBy !== null}
        running={state === "running" && !isStopped(timer)}
        onNamed={reload}
        levelsFrom={list.profile}
        setup={{
          profile,
          isSplit: at > 0,
          toStart: startsWith(state, timers.length),
          measureMs: list.measureMs,
          onSetup: (setup, measureAgain) => setSetup(timer.key, setup, measureAgain),
          onDirty,
        }}
      >
        <PlaceButtons
          canMove={edits.canMove(at)}
          lockedBy={lockedBy}
          onMove={(step) => {
            // It stays the one selected.
            select(at);
            edits.move(at, step);
          }}
          onReplace={() => edits.replace(at)}
          onRemove={() => edits.remove(at)}
        />
        {at > 0 && <StopTimerButton key={timer.key} timer={timer} stopped={isStopped(timer)} onStopped={setStopped} />}
      </TimerPanel>
    </>
  );
}

// Why the event's profile can't change now, or null: a race is on its timer slots, or something typed (`dirty`) would be lost.
function profileHeld(raceState, dirty) {
  if (raceState === "armed" || raceState === "racing") return "You can change the profile when the race is over.";
  return dirty ? "Save your changes below before you change the profile." : null;
}

// The Timing page under race control (docs/design/timing-page.md, 15), one surface: the bar with its state, the profile and
// its buttons, the timers down the left with the custom thresholds and the pads check under them, and the selected timer's settings. On a
// narrow screen they go one under another, those two last. The timer at `startAt` is selected first, and
// Replace timer and Add timer open the timer picker (`onChooseTimer`, with a choice as timing.jsx's ChoosingStep
// takes it).
export default function RaceControlView({ settings, save, reload, startAt, onChooseTimer }) {
  const profiles = useTimerProfiles(reload);
  const [dirty, setDirty] = useState(false);
  const raceState = useSharedRaceData()?.data?.normalized?.raceControl?.state;
  return (
    <div className={SURFACE}>
      <SourceBar title="Race control" settings={settings} save={save}>
        <ProfilePicker list={profiles} held={profileHeld(raceState, dirty)} />
      </SourceBar>
      <section aria-label="Race control's timers" className="grid lg:grid-cols-[320px_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <RaceControlTimers settings={settings} save={save} reload={reload} startAt={startAt} onChooseTimer={onChooseTimer} profile={profiles.current} onDirty={setDirty} />
        <ForEveryTimer profile={profiles.current} />
      </section>
    </div>
  );
}
