import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ToastProvider } from "../../components/Toast";
import AdminLayout from "../../components/AdminLayout";
import { Card, CardContent } from "../../components/ui/card";
import { useSharedRaceData } from "../../components/raceDataContext";
import { HowTimed, TimerPicker, TimerAddress, ArrivalPicker, STEP_TITLES } from "../../components/timing/TimingSteps";
import EarlierTimers from "../../components/timing/EarlierTimers";
import { TIMER_TYPES } from "../../components/timing/timerTypes";
import { sourceState } from "../../components/timing/SourceHeading";
import RaceControlView from "../../components/timing/RaceControlView";
import OtherSystemView from "../../components/timing/OtherSystemView";
import useServerStatus from "../../hooks/useServerStatus";
import useSettings from "../../hooks/useSettings";

// The settings this page edits: the source, each source's own, and race control's timers, which are
// the active event's. It sends back which event they were read for, as the server refuses a save meant
// for another.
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
];

// The path the settings have chosen: nothing, race control, or another timing system. Race
// control with no timer, which only an old settings file can leave, is nothing chosen.
function chosenPath({ source, raceControlTimers }) {
  if (source === "none" || (source === "race-control" && !raceControlTimers.length)) return "none";
  return source === "race-control" ? "race-control" : "other";
}

// The steps of choosing (docs/design/timing-page.md, 5), views over the choice stored: only a
// step's last pick saves, and a breadcrumb or leaving the page changes nothing. Each pick waits
// for the save, staying on its step when the server refuses it. The breadcrumbs start at the
// page's view of what's chosen, when there is something. A timer found by its address has a
// step for it after the picker.
function ChoosingStep({ step, setStep, settings, save, send, chosen }) {
  const [picked, setPicked] = useState(null);
  const done = async (changes) => (await save(changes)) && setStep(null);
  const crumb = (to) => [STEP_TITLES[to], () => setStep(to)];
  const page = chosen === "none" ? [] : [["Timing", () => setStep(null)]];
  const pick = (type) => {
    if (!TIMER_TYPES[type].address) return done({ source: "race-control", raceControlTimers: [{ type }] });
    setPicked(type);
    setStep("address");
  };
  if (step === "timer") return <TimerPicker trail={[...page, crumb("choose")]} onPick={pick} />;
  if (step === "address") {
    const [had] = settings.raceControlTimers;
    return (
      <TimerAddress
        type={picked}
        trail={[...page, crumb("choose"), crumb("timer")]}
        address={had?.type === picked ? had.address : undefined}
        onDone={(address) => done({ source: "race-control", raceControlTimers: [{ type: picked, address }] })}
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
      <Link to="/events" className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-base font-medium text-primary-foreground hover:bg-primary-hover">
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
  return (
    <AdminLayout active="timing">
      <ActiveEventWatch onChange={reload} />
      {open && <ChoosingStep step={open} setStep={setStep} settings={settings} save={save} send={send} chosen={chosen} />}
      {!open && chosen === "race-control" && <RaceControlView key={eventId} settings={settings} save={save} onReplace={() => setStep("timer")} />}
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
