import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ToastProvider } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import { buttonClass } from "../../components/ui/button";
import { Card, CardContent } from "../../components/ui/card";
import { useSharedRaceData } from "../../components/raceDataContext";
import { HowTimed, TimerPicker, NewTimer, ArrivalPicker, stepTitle } from "../../components/timing/TimingSteps";
import EarlierTimers from "../../components/timing/EarlierTimers";
import YourTimers from "../../components/timing/YourTimers";
import { TIMER_TYPES } from "../../components/timing/timerTypes";
import { sourceState } from "../../components/timing/SourceBar";
import RaceControlView from "../../components/timing/RaceControlView";
import OtherSystemView from "../../components/timing/OtherSystemView";
import useServerStatus from "../../hooks/useServerStatus";
import useSettings from "../../hooks/useSettings";
import useYourTimers from "../../hooks/useYourTimers";

// The settings this page edits: the source, each source's own, and race control's timers, which are
// the active event's, and its profile, which only the profiles' own route changes. It sends back which event they
// were read for, as the server refuses a save meant for another.
const SOURCE_FIELDS = [
  "eventId",
  "sourceEnabled",
  "sourcePaused",
  "source",
  "raceFramePath",
  "raceFramePollMs",
  "raceFrameUrl",
  "raceFrameUrlPollMs",
  "replayPath",
  "replayPollMs",
  "mockUpdateMs",
  "mockSplitCount",
  "mockRaceLaps",
  "mockSeed",
  "raceControlTimers",
  "raceControlProfile",
];

// The path the settings have chosen: nothing, race control, or another timing system. Race
// control with no timer, which only an old settings file can leave, is nothing chosen.
function chosenPath({ source, raceControlTimers }) {
  if (source === "none" || (source === "race-control" && !raceControlTimers.length)) return "none";
  return source === "race-control" ? "race-control" : "other";
}

// The types of timer that can go at `place`: a virtual split timer has nobody to time unless the
// start/finish timer is virtual too, as its made-up pilots are the ones who fly past.
const typesAt = (place, timers) => Object.keys(TIMER_TYPES).filter((type) => type !== "virtual" || place === 0 || timers[0].type === "virtual");

// A virtual timer, with the first number no other of `timers` has but the one it is `replacing`.
function virtualTimer(replacing, timers) {
  const taken = timers.filter((timer, idx) => timer.type === "virtual" && idx !== replacing).map(({ number = 1 }) => number);
  let number = 1;
  while (taken.includes(number)) number += 1;
  return number === 1 ? { type: "virtual" } : { type: "virtual", number };
}

// The address a new timer of `type` starts with: none when one it isn't `replacing` has the type's usual address,
// and undefined for the usual one.
function addressToStart(replacing, type, timers) {
  const { starting } = TIMER_TYPES[type].address;
  return timers.some((timer, idx) => idx !== replacing && timer.type === type && timer.address === starting) ? "" : undefined;
}

// The steps of choosing (docs/design/timing-page.md, 5), views over the choice stored: only a
// step's last pick saves, and a breadcrumb or leaving the page changes nothing. Each pick waits
// for the save, staying on its step when the server refuses it. The breadcrumbs start at the
// page's view of what's chosen, when there is something. The timer chosen is `choice`'s: at `place`
// among the timers in course order, `replacing` the one at that index, or none, and `timersWith(entry)` is all
// the timers with it. A new one found by its address has a step for that after the picker.
function ChoosingStep({ step, setStep, choice, settings, save, send, chosen }) {
  const [picked, setPicked] = useState(null);
  const { yours, remove } = useYourTimers();
  const timers = settings.raceControlTimers;
  const { place, replacing = null, timersWith } = choice;
  const done = async (changes) => (await save(changes)) && setStep(null);
  const takePlace = (timer) => done({ source: "race-control", raceControlTimers: timersWith(timer) });
  const crumb = (to) => [stepTitle(to, place), () => setStep(to)];
  const page = chosen === "none" ? [] : [["Timing", () => setStep(null)]];
  const toTimer = place === 0 ? [...page, crumb("choose")] : page;
  const pick = (type) => {
    if (!TIMER_TYPES[type].address) return takePlace(virtualTimer(replacing, timers));
    setPicked(type);
    setStep("address");
  };
  if (step === "timer") {
    return (
      <TimerPicker place={place} types={typesAt(place, timers)} trail={toTimer} onPick={pick}>
        {yours?.timers.length > 0 && <YourTimers timers={yours.timers} course={timers} onPick={takePlace} onRemove={remove} />}
      </TimerPicker>
    );
  }
  if (step === "address") {
    if (!yours) return null;
    return (
      <NewTimer
        type={picked}
        {...yours.types[picked]}
        trail={[...toTimer, crumb("timer")]}
        address={addressToStart(replacing, picked, timers)}
        onDone={(added) => takePlace({ type: picked, ...added })}
      />
    );
  }
  if (step === "arrival") return <ArrivalPicker trail={[...page, crumb("choose")]} onPick={(source) => done({ source })} />;
  const takeTimers = async (eventId) => (await send("/api/race-control/timers/from-event", { eventId })) && setStep(null);
  return (
    <HowTimed trail={page} onPick={(path) => setStep(path === "race-control" ? "timer" : "arrival")}>
      <EarlierTimers onTake={takeTimers} />
    </HowTimed>
  );
}

// With no event active there is nothing to keep how the races are timed, so it leads to making one.
function NoEvent() {
  return (
    <section className="px-2 pt-6 pb-4">
      <h1 className="font-cond text-4xl leading-tight font-bold">Make an event first</h1>
      <p className="mt-2 mb-6 max-w-[900px] text-base leading-snug text-muted-foreground">
        No event is active. Each event keeps its own timers and how its races are timed, so make an event, or make one active, and then choose them here.
      </p>
      <Link to="/events" className={buttonClass({ tone: "primary", size: "lg", className: "h-11 px-5" })}>
        Go to the Events page
      </Link>
    </section>
  );
}

// Reads the settings again (`onChange`) when the feed shows another event made active, from another
// tab or by another person. Its own component, as the feed is shared by the layout around it.
function ActiveEventWatch({ onChange }) {
  const feedEventId = useSharedRaceData()?.data?.normalized?.event?.id;
  const seen = useRef(feedEventId);
  useEffect(() => {
    // Undefined until the feed is up: the settings were read with the page, so nothing has changed.
    if (seen.current !== undefined && seen.current !== feedEventId) onChange();
    seen.current = feedEventId;
  }, [feedEventId, onChange]);
  return null;
}

// The Timing page: how the races are timed. With nothing chosen, the two choices, race control or
// another timing system, and the steps after each; once chosen, its view, with its state and
// Start, Pause and Stop. While a source runs or is paused no step opens, as nothing it would change
// can, and one left open closes. Visited at the start of a race day and when a timer slot gives
// trouble; the timer pill links here.
function TimingPage() {
  const { settings, error, edit, save, send, reload } = useSettings(SOURCE_FIELDS);
  const status = useServerStatus();
  const [step, setStep] = useState(null);
  // The timer being chosen (ChoosingStep's `choice`), which is then the one selected: null for the
  // start/finish timer.
  const [picking, setPicking] = useState(null);
  const [, setParams] = useSearchParams();
  const started = settings !== null && sourceState(settings) !== "stopped";
  useEffect(() => {
    if (started) setStep(null);
  }, [started]);
  const eventId = settings?.eventId;
  useEffect(() => setStep(null), [eventId]);

  if (!settings) {
    return (
      <AdminLayout active="timing">
        <Card className="mb-2">
          <CardContent className="text-sm">
            {error ? <div className="text-destructive">Could not load the settings: {error}. Reload the page to try again.</div> : <div className="text-muted-foreground">Loading settings…</div>}
          </CardContent>
        </Card>
      </AdminLayout>
    );
  }
  if (eventId === null) {
    return (
      <AdminLayout active="timing">
        <ActiveEventWatch onChange={reload} />
        <NoEvent />
      </AdminLayout>
    );
  }
  const chosen = chosenPath(settings);
  const open = !started && (step ?? (chosen === "none" ? "choose" : null));
  const choice = picking ?? { place: 0, replacing: 0, timersWith: (entry) => [entry, ...settings.raceControlTimers.slice(1)] };
  const chooseTimer = (picked) => {
    setPicking(picked);
    setParams({}, { replace: true });
    setStep("timer");
  };
  return (
    <AdminLayout active="timing">
      <ActiveEventWatch onChange={reload} />
      {open && <ChoosingStep step={open} setStep={setStep} choice={choice} settings={settings} save={save} send={send} chosen={chosen} />}
      {!open && chosen === "race-control" && <RaceControlView key={eventId} settings={settings} save={save} reload={reload} startAt={choice.place} onChooseTimer={chooseTimer} />}
      {!open && chosen === "other" && <OtherSystemView settings={settings} edit={edit} save={save} status={status} onChange={() => setStep("arrival")} />}
    </AdminLayout>
  );
}

// Wrap the page in the toast provider to enable notifications.
export default function TimingPageWithToast() {
  return (
    <ToastProvider>
      <TimingPage />
    </ToastProvider>
  );
}
